import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "../db/test-helpers";

const originalEnv = { ...process.env };

describe.sequential("tracer-links repository", () => {
  beforeEach(async () => {
    vi.resetModules();
    process.env = { ...originalEnv, NODE_ENV: "test" };

    await setupTestDb();
    const dbModule = await import("../db");

    await dbModule.db.insert(dbModule.schema.jobs).values({
      id: "job-tracer-1",
      source: "manual",
      title: "Backend Engineer",
      employer: "Acme",
      jobUrl: "https://example.com/jobs/1",
    });
  });

  afterEach(async () => {
    process.env = { ...originalEnv };
    vi.clearAllMocks();
  });

  it("reuses token for same job + source path + destination hash", async () => {
    const repo = await import("./tracer-links");

    const first = await repo.getOrCreateTracerLink({
      jobId: "job-tracer-1",
      sourcePath: "basics.url.href",
      sourceLabel: "Portfolio",
      destinationUrl: "https://example.com/portfolio",
      destinationUrlHash: "hash-a",
      slugPrefix: "sarfaraz-amazon",
    });

    const second = await repo.getOrCreateTracerLink({
      jobId: "job-tracer-1",
      sourcePath: "basics.url.href",
      sourceLabel: "Portfolio",
      destinationUrl: "https://example.com/portfolio",
      destinationUrlHash: "hash-a",
      slugPrefix: "sarfaraz-amazon",
    });

    expect(second.id).toBe(first.id);
    expect(second.token).toBe(first.token);
    expect(first.token).toMatch(/^sarfaraz-amazon-[a-z]{2}$/);
  });

  it("creates a new token when destination changes for same source path", async () => {
    const repo = await import("./tracer-links");

    const first = await repo.getOrCreateTracerLink({
      jobId: "job-tracer-1",
      sourcePath: "basics.url.href",
      sourceLabel: "Portfolio",
      destinationUrl: "https://example.com/portfolio-v1",
      destinationUrlHash: "hash-v1",
      slugPrefix: "sarfaraz-amazon",
    });

    const second = await repo.getOrCreateTracerLink({
      jobId: "job-tracer-1",
      sourcePath: "basics.url.href",
      sourceLabel: "Portfolio",
      destinationUrl: "https://example.com/portfolio-v2",
      destinationUrlHash: "hash-v2",
      slugPrefix: "sarfaraz-amazon",
    });

    expect(second.id).not.toBe(first.id);
    expect(second.token).not.toBe(first.token);
  });
});
