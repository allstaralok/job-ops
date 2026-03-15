/**
 * Test helpers for database integration tests.
 *
 * Integration tests require a running PostgreSQL instance.
 * Set TEST_DATABASE_URL in your .env file, e.g.:
 *   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/jobops_test
 */

import { Client } from "pg";

const TRUNCATE_ORDER = [
  "tracer_click_events",
  "tracer_links",
  "post_application_messages",
  "post_application_sync_runs",
  "post_application_integrations",
  "job_chat_runs",
  "job_chat_messages",
  "job_chat_threads",
  "stage_events",
  "tasks",
  "interviews",
  "pipeline_runs",
  "settings",
  "jobs",
];

/**
 * Get the test database URL, failing fast if not configured.
 */
export function getTestDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || "";
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL (or DATABASE_URL) must be set to run integration tests. " +
        "Example: TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/jobops_test",
    );
  }
  return url;
}

/**
 * Set up the test database: point DATABASE_URL at the test DB,
 * run migrations if needed, and truncate all tables.
 *
 * Call in beforeEach. Returns the URL that was set.
 */
export async function setupTestDb(): Promise<string> {
  const url = getTestDatabaseUrl();
  process.env.DATABASE_URL = url;

  // Run migrations (idempotent – CREATE TABLE IF NOT EXISTS etc.)
  // We import dynamically so vi.resetModules() cycles work correctly.
  await import("./migrate");

  // Truncate all tables to start each test clean
  await truncateAllTables(url);

  return url;
}

/**
 * Truncate all tables. Call in afterEach if you want a clean slate
 * without closing the pool (useful when the pool is shared).
 */
export async function truncateAllTables(databaseUrl: string): Promise<void> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("SET session_replication_role = 'replica'");
    for (const table of TRUNCATE_ORDER) {
      // Use IF EXISTS so tests don't fail before migrations run for the first time
      await client.query(
        `TRUNCATE TABLE IF EXISTS ${table} RESTART IDENTITY CASCADE`,
      );
    }
    await client.query("SET session_replication_role = DEFAULT");
  } finally {
    await client.end();
  }
}
