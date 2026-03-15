/**
 * Database utility scripts.
 */

import "../config/env";
import { Client } from "pg";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is required");
}

const ALL_TABLES = [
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
 * Clear all data from the database (keeps the schema intact).
 */
export async function clearDatabase(): Promise<{
  jobsDeleted: number;
  runsDeleted: number;
}> {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();

  try {
    // Disable triggers during clear to avoid FK constraint issues on ordering
    await client.query("SET session_replication_role = 'replica'");

    let jobsDeleted = 0;
    let runsDeleted = 0;

    for (const table of ALL_TABLES) {
      const result = await client.query(`DELETE FROM ${table}`);
      if (table === "jobs") jobsDeleted = result.rowCount ?? 0;
      if (table === "pipeline_runs") runsDeleted = result.rowCount ?? 0;
    }

    await client.query("SET session_replication_role = DEFAULT");

    console.log(
      `🗑️ Cleared database: ${jobsDeleted} jobs, ${runsDeleted} pipeline runs`,
    );
    return { jobsDeleted, runsDeleted };
  } finally {
    await client.end();
  }
}

/**
 * Drop all tables (will recreate on next migrate run).
 */
export async function dropDatabase(): Promise<void> {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();

  try {
    await client.query("SET session_replication_role = 'replica'");
    for (const table of ALL_TABLES) {
      await client.query(`DROP TABLE IF EXISTS ${table} CASCADE`);
    }
    await client.query("SET session_replication_role = DEFAULT");
    console.log("🗑️ All tables dropped");
  } finally {
    await client.end();
  }
}

// CLI execution
if (process.argv[1]?.includes("clear.ts")) {
  const arg = process.argv[2];

  if (arg === "--drop") {
    dropDatabase().catch((err) => {
      console.error("❌ Drop failed:", err);
      process.exit(1);
    });
  } else {
    clearDatabase().catch((err) => {
      console.error("❌ Clear failed:", err);
      process.exit(1);
    });
  }
}
