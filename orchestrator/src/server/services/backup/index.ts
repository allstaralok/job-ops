/**
 * Database Backup Service
 *
 * Manages automatic and manual backups of the PostgreSQL database.
 * Uses pg_dump to create SQL dump files stored in the data directory.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getDataDir } from "@server/config/dataDir";
import { createScheduler } from "@server/utils/scheduler";
import type { BackupInfo } from "@shared/types";

const AUTO_BACKUP_PREFIX = "jobs_";
const MANUAL_BACKUP_PREFIX = "jobs_manual_";
const AUTO_BACKUP_PATTERN = /^jobs_\d{4}_\d{2}_\d{2}\.sql$/;
const MANUAL_BACKUP_PATTERN =
  /^jobs_manual_\d{4}_\d{2}_\d{2}_\d{2}_\d{2}_\d{2}(?:_\d+)?\.sql$/;

const AUTO_BACKUP_REGEX = /^jobs_(\d{4})_(\d{2})_(\d{2})\.sql$/;
const MANUAL_BACKUP_REGEX =
  /^jobs_manual_(\d{4})_(\d{2})_(\d{2})_(\d{2})_(\d{2})_(\d{2})(?:_\d+)?\.sql$/;

interface BackupSettings {
  enabled: boolean;
  hour: number;
  maxCount: number;
}

// Current settings (updated by setBackupSettings)
let currentSettings: BackupSettings = {
  enabled: false,
  hour: 2,
  maxCount: 5,
};

// Create scheduler for automatic backups
const scheduler = createScheduler("backup", async () => {
  await createBackup("auto");
  await cleanupOldBackups();
});

/**
 * Get the data directory path
 */
function getBackupDir(): string {
  return getDataDir();
}

/**
 * Generate filename for a backup
 */
function generateBackupFilename(type: "auto" | "manual"): string {
  const now = new Date();
  if (type === "auto") {
    const year = now.getUTCFullYear();
    const month = String(now.getUTCMonth() + 1).padStart(2, "0");
    const day = String(now.getUTCDate()).padStart(2, "0");
    return `${AUTO_BACKUP_PREFIX}${year}_${month}_${day}.sql`;
  } else {
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    const seconds = String(now.getSeconds()).padStart(2, "0");
    return `${MANUAL_BACKUP_PREFIX}${year}_${month}_${day}_${hours}_${minutes}_${seconds}.sql`;
  }
}

/**
 * Parse backup filename to extract creation date
 */
function parseBackupDate(filename: string): Date | null {
  const autoMatch = filename.match(AUTO_BACKUP_REGEX);
  if (autoMatch) {
    const [, year, month, day] = autoMatch;
    return buildUtcDate(year, month, day, "0", "0", "0");
  }

  const manualMatch = filename.match(MANUAL_BACKUP_REGEX);
  if (manualMatch) {
    const [, year, month, day, hours, minutes, seconds] = manualMatch;
    return buildUtcDate(year, month, day, hours, minutes, seconds);
  }

  return null;
}

function buildUtcDate(
  yearRaw: string,
  monthRaw: string,
  dayRaw: string,
  hourRaw: string,
  minuteRaw: string,
  secondRaw: string,
): Date | null {
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  const second = Number(secondRaw);

  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day ||
    date.getUTCHours() !== hour ||
    date.getUTCMinutes() !== minute ||
    date.getUTCSeconds() !== second
  ) {
    return null;
  }

  return date;
}

/**
 * Determine backup type from filename
 */
function getBackupType(filename: string): "auto" | "manual" | null {
  if (AUTO_BACKUP_PATTERN.test(filename)) return "auto";
  if (MANUAL_BACKUP_PATTERN.test(filename)) return "manual";
  return null;
}

/**
 * Run pg_dump and write output to backupPath.
 */
function runPgDump(databaseUrl: string, backupPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "pg_dump",
      ["--no-password", "--format=plain", "-f", backupPath, databaseUrl],
      {
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`pg_dump exited with code ${code}: ${stderr.trim()}`));
      }
    });

    child.on("error", (err) => {
      reject(new Error(`Failed to spawn pg_dump: ${err.message}`));
    });
  });
}

/**
 * Create a backup of the database
 */
export async function createBackup(type: "auto" | "manual"): Promise<string> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable is required for backup");
  }

  const backupDir = getBackupDir();
  const baseFilename = generateBackupFilename(type);
  let filename = baseFilename;
  let backupPath = path.join(backupDir, filename);

  // Ensure backup directory exists
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const tryReserve = async (candidatePath: string): Promise<boolean> => {
    if (fs.existsSync(candidatePath)) return false;
    try {
      const handle = await fs.promises.open(candidatePath, "wx");
      await handle.close();
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
      throw error;
    }
  };

  if (type === "auto") {
    const reserved = await tryReserve(backupPath);
    if (!reserved) {
      console.log(
        `ℹ️ [backup] Auto backup already exists for today: ${filename}`,
      );
      return filename;
    }
  } else {
    const baseName = baseFilename.replace(/\.sql$/, "");
    let sequence = 0;
    let reserved = false;

    while (!reserved && sequence <= 100) {
      const candidate =
        sequence === 0 ? baseFilename : `${baseName}_${sequence}.sql`;
      const candidatePath = path.join(backupDir, candidate);
      reserved = await tryReserve(candidatePath);
      if (reserved) {
        filename = candidate;
        backupPath = candidatePath;
      } else {
        sequence += 1;
      }
    }

    if (!reserved) {
      throw new Error("Failed to create unique manual backup filename");
    }
  }

  try {
    await runPgDump(databaseUrl, backupPath);
  } catch (error) {
    await fs.promises.unlink(backupPath).catch(() => undefined);
    throw error;
  }

  const stat = await fs.promises.stat(backupPath);
  console.log(
    `✅ [backup] Created ${type} backup: ${filename} (${stat.size} bytes)`,
  );

  return filename;
}

/**
 * List all backups with metadata
 */
export async function listBackups(): Promise<BackupInfo[]> {
  const backupDir = getBackupDir();

  if (!fs.existsSync(backupDir)) {
    return [];
  }

  const files = await fs.promises.readdir(backupDir);
  const backupFiles = files.filter((file) => {
    return AUTO_BACKUP_PATTERN.test(file) || MANUAL_BACKUP_PATTERN.test(file);
  });

  const backups: BackupInfo[] = [];
  for (const filename of backupFiles) {
    const filePath = path.join(backupDir, filename);
    const type = getBackupType(filename);
    const createdAt = parseBackupDate(filename);

    if (type && createdAt) {
      const stats = await fs.promises.stat(filePath);
      backups.push({
        filename,
        type,
        size: stats.size,
        createdAt: createdAt.toISOString(),
      });
    }
  }

  backups.sort((a, b) => {
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });

  return backups;
}

/**
 * Delete a specific backup
 */
export async function deleteBackup(filename: string): Promise<void> {
  if (
    !AUTO_BACKUP_PATTERN.test(filename) &&
    !MANUAL_BACKUP_PATTERN.test(filename)
  ) {
    throw new Error("Invalid backup filename");
  }

  const backupDir = getBackupDir();
  const filePath = path.join(backupDir, filename);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Backup not found: ${filename}`);
  }

  await fs.promises.unlink(filePath);
  console.log(`🗑️ [backup] Deleted backup: ${filename}`);
}

/**
 * Clean up old automatic backups
 */
export async function cleanupOldBackups(): Promise<void> {
  const backups = await listBackups();

  const autoBackups = backups.filter((b) => b.type === "auto");

  autoBackups.sort((a, b) => {
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });

  const maxCount = currentSettings.maxCount;
  if (autoBackups.length > maxCount) {
    const toDelete = autoBackups.slice(0, autoBackups.length - maxCount);

    for (const backup of toDelete) {
      try {
        await deleteBackup(backup.filename);
      } catch (error) {
        console.error(
          `❌ [backup] Failed to delete old backup ${backup.filename}:`,
          error,
        );
      }
    }

    console.log(
      `🧹 [backup] Cleaned up ${toDelete.length} old automatic backups (max: ${maxCount})`,
    );
  }
}

/**
 * Update backup settings and restart scheduler if needed
 */
export function setBackupSettings(settings: Partial<BackupSettings>): void {
  const oldEnabled = currentSettings.enabled;
  const oldHour = currentSettings.hour;

  currentSettings = { ...currentSettings, ...settings };

  console.log(`⚙️ [backup] Settings updated:`, currentSettings);

  if (currentSettings.enabled) {
    if (!oldEnabled || oldHour !== currentSettings.hour) {
      scheduler.start(currentSettings.hour);
    }
  } else if (oldEnabled && !currentSettings.enabled) {
    scheduler.stop();
  }
}

/**
 * Get current backup settings
 */
export function getBackupSettings(): BackupSettings {
  return { ...currentSettings };
}

/**
 * Get the next scheduled backup time
 */
export function getNextBackupTime(): string | null {
  return scheduler.getNextRun();
}

/**
 * Check if automatic backup scheduler is running
 */
export function isBackupSchedulerRunning(): boolean {
  return scheduler.isRunning();
}

/**
 * Start the backup scheduler manually (used on server startup)
 */
export function startBackupScheduler(): void {
  if (currentSettings.enabled) {
    scheduler.start(currentSettings.hour);
  }
}

/**
 * Stop the backup scheduler
 */
export function stopBackupScheduler(): void {
  scheduler.stop();
}
