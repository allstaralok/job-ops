import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as backup from "./index";

// Mock the dataDir module
vi.mock("@server/config/dataDir", () => ({
  getDataDir: vi.fn(),
}));

import { getDataDir } from "@server/config/dataDir";

// Mock child_process.spawn so tests don't need a real pg instance
vi.mock("node:child_process", () => ({
  spawn: vi.fn(),
}));

import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";

/** Build a fake child process that pg_dump resolves/rejects with. */
function makeFakeChild(exitCode = 0, stderrMsg = "") {
  const child = new EventEmitter() as ReturnType<typeof spawn>;
  const stderrEmitter = new EventEmitter();
  (child as unknown as Record<string, unknown>).stderr = stderrEmitter;

  process.nextTick(() => {
    if (stderrMsg) stderrEmitter.emit("data", Buffer.from(stderrMsg));
    if (exitCode === 0) {
      // Write a placeholder SQL file so stat() works
      child.emit("close", 0);
    } else {
      child.emit("close", exitCode);
    }
  });

  return child;
}

describe("Backup Service", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "backup-test-"));
    vi.mocked(getDataDir).mockReturnValue(tempDir);
    process.env.DATABASE_URL = "postgres://test:test@localhost:5432/testdb";

    // Reset backup settings
    backup.setBackupSettings({ enabled: false, hour: 2, maxCount: 5 });
    backup.stopBackupScheduler();
  });

  afterEach(async () => {
    try {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
    vi.clearAllMocks();
    delete process.env.DATABASE_URL;
  });

  describe("createBackup", () => {
    it("should create an automatic backup with correct filename format", async () => {
      vi.mocked(spawn).mockImplementationOnce((_cmd, _args, _opts) => {
        const child = makeFakeChild(0);
        // Write dummy sql file so stat works
        const filePath = (_args as string[]).find((a) => a.endsWith(".sql"));
        if (filePath) {
          fs.writeFileSync(filePath, "-- pg_dump output");
        }
        return child as ReturnType<typeof spawn>;
      });

      const filename = await backup.createBackup("auto");

      expect(filename).toMatch(/^jobs_\d{4}_\d{2}_\d{2}\.sql$/);
      const backupPath = path.join(tempDir, filename);
      expect(fs.existsSync(backupPath)).toBe(true);
    });

    it("should create a manual backup with correct filename format", async () => {
      vi.mocked(spawn).mockImplementationOnce((_cmd, _args, _opts) => {
        const child = makeFakeChild(0);
        const filePath = (_args as string[]).find((a) => a.endsWith(".sql"));
        if (filePath) {
          fs.writeFileSync(filePath, "-- pg_dump output");
        }
        return child as ReturnType<typeof spawn>;
      });

      const filename = await backup.createBackup("manual");

      expect(filename).toMatch(
        /^jobs_manual_\d{4}_\d{2}_\d{2}_\d{2}_\d{2}_\d{2}\.sql$/,
      );
      const backupPath = path.join(tempDir, filename);
      expect(fs.existsSync(backupPath)).toBe(true);
    });

    it("should add a suffix when manual backup name collides", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(new Date("2026-01-15T12:30:45Z"));

        let callCount = 0;
        vi.mocked(spawn).mockImplementation((_cmd, _args, _opts) => {
          const child = makeFakeChild(0);
          const filePath = (_args as string[]).find((a) => a.endsWith(".sql"));
          if (filePath && callCount === 0) {
            fs.writeFileSync(filePath, "-- pg_dump output");
          } else if (filePath) {
            fs.writeFileSync(filePath, "-- pg_dump output");
          }
          callCount++;
          return child as ReturnType<typeof spawn>;
        });

        const first = await backup.createBackup("manual");
        const second = await backup.createBackup("manual");

        expect(first).toBe("jobs_manual_2026_01_15_12_30_45.sql");
        expect(second).toBe("jobs_manual_2026_01_15_12_30_45_1.sql");
        expect(fs.existsSync(path.join(tempDir, second))).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });

    it("should throw error if pg_dump fails", async () => {
      // Reserve the file first so pg_dump can fail and cleanup is tested
      vi.mocked(spawn).mockImplementationOnce((_cmd, _args, _opts) => {
        const child = makeFakeChild(1, "connection refused");
        return child as ReturnType<typeof spawn>;
      });

      await expect(backup.createBackup("auto")).rejects.toThrow(
        "pg_dump exited with code 1",
      );
    });

    it("should throw if DATABASE_URL is not set", async () => {
      delete process.env.DATABASE_URL;
      await expect(backup.createBackup("auto")).rejects.toThrow("DATABASE_URL");
    });
  });

  describe("listBackups", () => {
    it("should return empty array when no backups exist", async () => {
      const backups = await backup.listBackups();
      expect(backups).toEqual([]);
    });

    it("should list all backups with metadata", async () => {
      await fs.promises.writeFile(
        path.join(tempDir, "jobs_2026_01_15.sql"),
        "-- dump",
      );
      await fs.promises.writeFile(
        path.join(tempDir, "jobs_manual_2026_01_15_10_00_00.sql"),
        "-- dump",
      );

      const backups = await backup.listBackups();

      expect(backups).toHaveLength(2);
      expect(backups[0]).toHaveProperty("filename");
      expect(backups[0]).toHaveProperty("type");
      expect(backups[0]).toHaveProperty("size");
      expect(backups[0]).toHaveProperty("createdAt");
    });

    it("should sort backups by date (newest first)", async () => {
      await fs.promises.writeFile(
        path.join(tempDir, "jobs_2026_01_01.sql"),
        "old",
      );
      await fs.promises.writeFile(
        path.join(tempDir, "jobs_2026_01_15.sql"),
        "new",
      );

      const backups = await backup.listBackups();

      expect(backups[0].filename).toBe("jobs_2026_01_15.sql");
      expect(backups[1].filename).toBe("jobs_2026_01_01.sql");
    });

    it("should ignore non-backup files", async () => {
      await fs.promises.writeFile(
        path.join(tempDir, "jobs_2026_01_01.sql"),
        "-- dump",
      );
      await fs.promises.writeFile(path.join(tempDir, "random.txt"), "text");
      await fs.promises.writeFile(path.join(tempDir, "jobs.db"), "db");

      const backups = await backup.listBackups();

      expect(backups).toHaveLength(1);
      expect(backups[0].filename).toMatch(/^jobs_\d{4}_\d{2}_\d{2}\.sql$/);
    });

    it("should include suffixed manual backups", async () => {
      const filename = "jobs_manual_2026_01_01_12_00_00_2.sql";
      await fs.promises.writeFile(path.join(tempDir, filename), "manual");

      const backups = await backup.listBackups();

      expect(backups).toHaveLength(1);
      expect(backups[0].filename).toBe(filename);
      expect(backups[0].type).toBe("manual");
      expect(backups[0].createdAt).toBe("2026-01-01T12:00:00.000Z");
    });
  });

  describe("deleteBackup", () => {
    it("should delete a backup file", async () => {
      const filename = "jobs_2026_01_01.sql";
      const backupPath = path.join(tempDir, filename);
      await fs.promises.writeFile(backupPath, "-- dump");

      expect(fs.existsSync(backupPath)).toBe(true);

      await backup.deleteBackup(filename);

      expect(fs.existsSync(backupPath)).toBe(false);
    });

    it("should throw error for invalid filename", async () => {
      await expect(backup.deleteBackup("../../../etc/passwd")).rejects.toThrow(
        "Invalid backup filename",
      );
      await expect(backup.deleteBackup("random.txt")).rejects.toThrow(
        "Invalid backup filename",
      );
    });

    it("should throw error if backup does not exist", async () => {
      await expect(backup.deleteBackup("jobs_2026_01_01.sql")).rejects.toThrow(
        "Backup not found",
      );
    });

    it("should delete a suffixed manual backup", async () => {
      const filename = "jobs_manual_2026_01_01_12_00_00_1.sql";
      await fs.promises.writeFile(path.join(tempDir, filename), "manual");

      await backup.deleteBackup(filename);

      expect(fs.existsSync(path.join(tempDir, filename))).toBe(false);
    });
  });

  describe("cleanupOldBackups", () => {
    it("should delete oldest automatic backups when exceeding max count", async () => {
      for (let i = 1; i <= 7; i++) {
        const filename = `jobs_2026_01_${String(i).padStart(2, "0")}.sql`;
        await fs.promises.writeFile(path.join(tempDir, filename), "data");
      }

      backup.setBackupSettings({ maxCount: 5 });
      await backup.cleanupOldBackups();

      const remaining = await backup.listBackups();
      expect(remaining).toHaveLength(5);
      const filenames = remaining.map((b) => b.filename);
      expect(filenames).toContain("jobs_2026_01_03.sql");
      expect(filenames).toContain("jobs_2026_01_07.sql");
      expect(filenames).not.toContain("jobs_2026_01_01.sql");
      expect(filenames).not.toContain("jobs_2026_01_02.sql");
    });

    it("should not delete manual backups", async () => {
      for (let i = 1; i <= 7; i++) {
        const filename = `jobs_2026_01_${String(i).padStart(2, "0")}.sql`;
        await fs.promises.writeFile(path.join(tempDir, filename), "data");
      }
      await fs.promises.writeFile(
        path.join(tempDir, "jobs_manual_2026_01_01_12_00_00.sql"),
        "manual",
      );
      await fs.promises.writeFile(
        path.join(tempDir, "jobs_manual_2026_01_02_12_00_00.sql"),
        "manual",
      );

      backup.setBackupSettings({ maxCount: 5 });
      await backup.cleanupOldBackups();

      const remaining = await backup.listBackups();
      const autoBackups = remaining.filter((b) => b.type === "auto");
      const manualBackups = remaining.filter((b) => b.type === "manual");

      expect(autoBackups).toHaveLength(5);
      expect(manualBackups).toHaveLength(2);
    });

    it("should not delete if count is within limit", async () => {
      for (let i = 1; i <= 3; i++) {
        const filename = `jobs_2026_01_${String(i).padStart(2, "0")}.sql`;
        await fs.promises.writeFile(path.join(tempDir, filename), "data");
      }

      backup.setBackupSettings({ maxCount: 5 });
      await backup.cleanupOldBackups();

      const remaining = await backup.listBackups();
      expect(remaining).toHaveLength(3);
    });
  });

  describe("setBackupSettings", () => {
    it("should update settings", () => {
      backup.setBackupSettings({ enabled: true, hour: 4, maxCount: 3 });

      const settings = backup.getBackupSettings();
      expect(settings.enabled).toBe(true);
      expect(settings.hour).toBe(4);
      expect(settings.maxCount).toBe(3);
    });

    it("should merge partial settings", () => {
      backup.setBackupSettings({ hour: 6 });

      const settings = backup.getBackupSettings();
      expect(settings.enabled).toBe(false); // unchanged
      expect(settings.hour).toBe(6); // updated
      expect(settings.maxCount).toBe(5); // unchanged
    });
  });

  describe("scheduler integration", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("should start scheduler when enabled", () => {
      const now = new Date("2026-01-15T10:00:00Z");
      vi.setSystemTime(now);

      expect(backup.isBackupSchedulerRunning()).toBe(false);

      backup.setBackupSettings({ enabled: true, hour: 14 });

      expect(backup.isBackupSchedulerRunning()).toBe(true);
      expect(backup.getNextBackupTime()).not.toBeNull();
    });

    it("should stop scheduler when disabled", () => {
      backup.setBackupSettings({ enabled: true, hour: 14 });
      expect(backup.isBackupSchedulerRunning()).toBe(true);

      backup.setBackupSettings({ enabled: false });
      expect(backup.isBackupSchedulerRunning()).toBe(false);
      expect(backup.getNextBackupTime()).toBeNull();
    });

    it("should restart scheduler when hour changes", () => {
      const now = new Date("2026-01-15T10:00:00Z");
      vi.setSystemTime(now);

      backup.setBackupSettings({ enabled: true, hour: 14 });
      const firstRun = backup.getNextBackupTime();

      backup.setBackupSettings({ hour: 16 });
      const secondRun = backup.getNextBackupTime();

      expect(secondRun).not.toBe(firstRun);
      expect(secondRun).not.toBeNull();
      expect(firstRun).not.toBeNull();
      if (secondRun && firstRun) {
        expect(new Date(secondRun).getTime()).toBeGreaterThan(
          new Date(firstRun).getTime(),
        );
      }
    });
  });
});
