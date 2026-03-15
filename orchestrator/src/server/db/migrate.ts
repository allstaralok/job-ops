/**
 * Database migration script - creates tables if they don't exist.
 * Targets an external PostgreSQL database via DATABASE_URL.
 */

import "../config/env";
import { Client } from "pg";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is required");
}

const client = new Client({ connectionString: DATABASE_URL });

const migrations = [
  `CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL DEFAULT 'gradcracker',
    source_job_id TEXT,
    job_url_direct TEXT,
    date_posted TEXT,
    job_type TEXT,
    salary_source TEXT,
    salary_interval TEXT,
    salary_min_amount DOUBLE PRECISION,
    salary_max_amount DOUBLE PRECISION,
    salary_currency TEXT,
    is_remote BOOLEAN,
    job_level TEXT,
    job_function TEXT,
    listing_type TEXT,
    emails TEXT,
    company_industry TEXT,
    company_logo TEXT,
    company_url_direct TEXT,
    company_addresses TEXT,
    company_num_employees TEXT,
    company_revenue TEXT,
    company_description TEXT,
    skills TEXT,
    experience_range TEXT,
    company_rating DOUBLE PRECISION,
    company_reviews_count INTEGER,
    vacancy_count INTEGER,
    work_from_home_type TEXT,
    title TEXT NOT NULL,
    employer TEXT NOT NULL,
    employer_url TEXT,
    job_url TEXT NOT NULL UNIQUE,
    application_link TEXT,
    disciplines TEXT,
    deadline TEXT,
    salary TEXT,
    location TEXT,
    degree_required TEXT,
    starting TEXT,
    job_description TEXT,
    status TEXT NOT NULL DEFAULT 'discovered' CHECK(status IN ('discovered', 'processing', 'ready', 'applied', 'in_progress', 'skipped', 'expired')),
    outcome TEXT,
    closed_at INTEGER,
    suitability_score DOUBLE PRECISION,
    suitability_reason TEXT,
    tailored_summary TEXT,
    tailored_headline TEXT,
    tailored_skills TEXT,
    selected_project_ids TEXT,
    pdf_path TEXT,
    tracer_links_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    sponsor_match_score DOUBLE PRECISION,
    sponsor_match_names TEXT,
    discovered_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    processed_at TEXT,
    applied_at TEXT,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text
  )`,

  `CREATE TABLE IF NOT EXISTS pipeline_runs (
    id TEXT PRIMARY KEY,
    started_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    completed_at TEXT,
    status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'failed', 'cancelled')),
    jobs_discovered INTEGER NOT NULL DEFAULT 0,
    jobs_processed INTEGER NOT NULL DEFAULT 0,
    error_message TEXT
  )`,

  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text
  )`,

  `CREATE TABLE IF NOT EXISTS job_chat_threads (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL,
    title TEXT,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    last_message_at TEXT,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS job_chat_messages (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('system', 'user', 'assistant', 'tool')),
    content TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'partial' CHECK(status IN ('complete', 'partial', 'cancelled', 'failed')),
    tokens_in INTEGER,
    tokens_out INTEGER,
    version INTEGER NOT NULL DEFAULT 1,
    replaces_message_id TEXT,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    FOREIGN KEY (thread_id) REFERENCES job_chat_threads(id) ON DELETE CASCADE,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS job_chat_runs (
    id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    job_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'cancelled', 'failed')),
    model TEXT,
    provider TEXT,
    error_code TEXT,
    error_message TEXT,
    started_at INTEGER NOT NULL,
    completed_at INTEGER,
    request_id TEXT,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    FOREIGN KEY (thread_id) REFERENCES job_chat_threads(id) ON DELETE CASCADE,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS stage_events (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    group_id TEXT,
    from_stage TEXT,
    to_stage TEXT NOT NULL,
    occurred_at INTEGER NOT NULL,
    metadata JSONB,
    outcome TEXT,
    FOREIGN KEY (application_id) REFERENCES jobs(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    due_date INTEGER,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    notes TEXT,
    FOREIGN KEY (application_id) REFERENCES jobs(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS interviews (
    id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL,
    scheduled_at INTEGER NOT NULL,
    duration_mins INTEGER,
    type TEXT NOT NULL,
    outcome TEXT,
    FOREIGN KEY (application_id) REFERENCES jobs(id) ON DELETE CASCADE
  )`,

  `CREATE TABLE IF NOT EXISTS post_application_integrations (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK(provider IN ('gmail', 'imap')),
    account_key TEXT NOT NULL DEFAULT 'default',
    display_name TEXT,
    status TEXT NOT NULL DEFAULT 'disconnected' CHECK(status IN ('disconnected', 'connected', 'error')),
    credentials JSONB,
    last_connected_at INTEGER,
    last_synced_at INTEGER,
    last_error TEXT,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    UNIQUE(provider, account_key)
  )`,

  `CREATE TABLE IF NOT EXISTS post_application_sync_runs (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK(provider IN ('gmail', 'imap')),
    account_key TEXT NOT NULL DEFAULT 'default',
    integration_id TEXT,
    status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running', 'completed', 'failed', 'cancelled')),
    started_at INTEGER NOT NULL,
    completed_at INTEGER,
    messages_discovered INTEGER NOT NULL DEFAULT 0,
    messages_relevant INTEGER NOT NULL DEFAULT 0,
    messages_classified INTEGER NOT NULL DEFAULT 0,
    messages_matched INTEGER NOT NULL DEFAULT 0,
    messages_approved INTEGER NOT NULL DEFAULT 0,
    messages_denied INTEGER NOT NULL DEFAULT 0,
    messages_errored INTEGER NOT NULL DEFAULT 0,
    error_code TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    FOREIGN KEY (integration_id) REFERENCES post_application_integrations(id) ON DELETE SET NULL
  )`,

  `CREATE TABLE IF NOT EXISTS post_application_messages (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL CHECK(provider IN ('gmail', 'imap')),
    account_key TEXT NOT NULL DEFAULT 'default',
    integration_id TEXT,
    sync_run_id TEXT,
    external_message_id TEXT NOT NULL,
    external_thread_id TEXT,
    from_address TEXT NOT NULL DEFAULT '',
    from_domain TEXT,
    sender_name TEXT,
    subject TEXT NOT NULL DEFAULT '',
    received_at INTEGER NOT NULL,
    snippet TEXT NOT NULL DEFAULT '',
    classification_label TEXT,
    classification_confidence DOUBLE PRECISION,
    classification_payload JSONB,
    relevance_llm_score DOUBLE PRECISION,
    relevance_decision TEXT NOT NULL DEFAULT 'needs_llm' CHECK(relevance_decision IN ('relevant', 'not_relevant', 'needs_llm')),
    match_confidence INTEGER,
    message_type TEXT NOT NULL DEFAULT 'other' CHECK(message_type IN ('interview', 'rejection', 'offer', 'update', 'other')),
    stage_event_payload JSONB,
    processing_status TEXT NOT NULL DEFAULT 'pending_user' CHECK(processing_status IN ('auto_linked', 'pending_user', 'manual_linked', 'ignored')),
    matched_job_id TEXT,
    decided_at INTEGER,
    decided_by TEXT,
    error_code TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    FOREIGN KEY (integration_id) REFERENCES post_application_integrations(id) ON DELETE SET NULL,
    FOREIGN KEY (sync_run_id) REFERENCES post_application_sync_runs(id) ON DELETE SET NULL,
    FOREIGN KEY (matched_job_id) REFERENCES jobs(id) ON DELETE SET NULL,
    UNIQUE(provider, account_key, external_message_id)
  )`,

  `CREATE TABLE IF NOT EXISTS tracer_links (
    id TEXT PRIMARY KEY,
    token TEXT NOT NULL UNIQUE,
    job_id TEXT NOT NULL,
    source_path TEXT NOT NULL,
    source_label TEXT NOT NULL,
    destination_url TEXT NOT NULL,
    destination_url_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    updated_at TEXT NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::text,
    FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
    UNIQUE(job_id, source_path, destination_url_hash)
  )`,

  `CREATE TABLE IF NOT EXISTS tracer_click_events (
    id TEXT PRIMARY KEY,
    tracer_link_id TEXT NOT NULL,
    clicked_at INTEGER NOT NULL,
    request_id TEXT,
    is_likely_bot BOOLEAN NOT NULL DEFAULT FALSE,
    device_type TEXT NOT NULL DEFAULT 'unknown',
    ua_family TEXT NOT NULL DEFAULT 'unknown',
    os_family TEXT NOT NULL DEFAULT 'unknown',
    referrer_host TEXT,
    ip_hash TEXT,
    unique_fingerprint_hash TEXT,
    FOREIGN KEY (tracer_link_id) REFERENCES tracer_links(id) ON DELETE CASCADE
  )`,

  // Settings data migrations (safe to run on fresh schema too)
  `INSERT INTO settings(key, value, created_at, updated_at)
   SELECT 'pipelineWebhookUrl', value, created_at, updated_at FROM settings WHERE key = 'webhookUrl'
   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
  `DELETE FROM settings WHERE key = 'webhookUrl'`,
  `DELETE FROM settings
   WHERE key IN (
     'jobspyHoursOld',
     'jobspySites',
     'jobspyLinkedinFetchDescription',
     'jobspyIsRemote',
     'openrouterApiKey'
   )`,

  // Alter table migrations for existing databases
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'gradcracker'`,
  `UPDATE jobs SET source = 'gradcracker' WHERE source IS NULL OR source = ''`,

  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS source_job_id TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS job_url_direct TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS date_posted TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS job_type TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_source TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_interval TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_min_amount DOUBLE PRECISION`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_max_amount DOUBLE PRECISION`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_currency TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS is_remote BOOLEAN`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS job_level TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS job_function TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS listing_type TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS emails TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_industry TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_logo TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_url_direct TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_addresses TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_num_employees TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_revenue TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_description TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS skills TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS experience_range TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_rating DOUBLE PRECISION`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS company_reviews_count INTEGER`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS vacancy_count INTEGER`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS work_from_home_type TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS selected_project_ids TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS tailored_headline TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS tailored_skills TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS tracer_links_enabled BOOLEAN NOT NULL DEFAULT FALSE`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS sponsor_match_score DOUBLE PRECISION`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS sponsor_match_names TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS outcome TEXT`,
  `ALTER TABLE jobs ADD COLUMN IF NOT EXISTS closed_at INTEGER`,
  `ALTER TABLE stage_events ADD COLUMN IF NOT EXISTS outcome TEXT`,
  `ALTER TABLE stage_events ADD COLUMN IF NOT EXISTS title TEXT NOT NULL DEFAULT ''`,
  `ALTER TABLE stage_events ADD COLUMN IF NOT EXISTS group_id TEXT`,

  // Smart-router columns
  `ALTER TABLE post_application_messages ADD COLUMN IF NOT EXISTS match_confidence INTEGER`,
  `ALTER TABLE post_application_messages ADD COLUMN IF NOT EXISTS message_type TEXT NOT NULL DEFAULT 'other' CHECK(message_type IN ('interview', 'rejection', 'offer', 'update', 'other'))`,
  `ALTER TABLE post_application_messages ADD COLUMN IF NOT EXISTS stage_event_payload JSONB`,
  `ALTER TABLE post_application_messages ADD COLUMN IF NOT EXISTS processing_status TEXT NOT NULL DEFAULT 'pending_user' CHECK(processing_status IN ('auto_linked', 'pending_user', 'manual_linked', 'ignored'))`,
  `UPDATE post_application_messages
   SET match_confidence = ROUND(COALESCE(relevance_llm_score, 0))::INTEGER
   WHERE match_confidence IS NULL`,
  `UPDATE post_application_messages
   SET message_type = CASE
      WHEN lower(COALESCE(classification_label, '')) LIKE '%interview%' THEN 'interview'
      WHEN lower(COALESCE(classification_label, '')) LIKE '%offer%' THEN 'offer'
      WHEN lower(COALESCE(classification_label, '')) LIKE '%reject%' THEN 'rejection'
      WHEN lower(COALESCE(classification_label, '')) IN ('false positive', 'did not apply - inbound request') THEN 'other'
      ELSE 'update'
   END
   WHERE message_type = 'other' AND classification_label IS NOT NULL`,
  `UPDATE post_application_messages
   SET processing_status = CASE
      WHEN review_status = 'approved' THEN 'manual_linked'
      WHEN review_status IN ('pending_review', 'no_reliable_match') THEN 'pending_user'
      ELSE 'ignored'
   END
   WHERE processing_status = 'pending_user' AND review_status IS NOT NULL`,
  `DROP TABLE IF EXISTS post_application_message_candidates`,
  `DROP TABLE IF EXISTS post_application_message_links`,

  // Indexes
  `CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status)`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_discovered_at ON jobs(discovered_at)`,
  `CREATE INDEX IF NOT EXISTS idx_jobs_status_discovered_at ON jobs(status, discovered_at)`,
  `CREATE INDEX IF NOT EXISTS idx_pipeline_runs_started_at ON pipeline_runs(started_at)`,
  `CREATE INDEX IF NOT EXISTS idx_stage_events_application_id ON stage_events(application_id)`,
  `CREATE INDEX IF NOT EXISTS idx_stage_events_occurred_at ON stage_events(occurred_at)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_application_id ON tasks(application_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_interviews_application_id ON interviews(application_id)`,
  `CREATE INDEX IF NOT EXISTS idx_post_app_sync_runs_provider_account_started_at ON post_application_sync_runs(provider, account_key, started_at)`,
  `CREATE INDEX IF NOT EXISTS idx_post_app_messages_provider_account_processing_status ON post_application_messages(provider, account_key, processing_status)`,
  `CREATE INDEX IF NOT EXISTS idx_job_chat_threads_job_updated ON job_chat_threads(job_id, updated_at)`,
  `CREATE INDEX IF NOT EXISTS idx_job_chat_messages_thread_created ON job_chat_messages(thread_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_job_chat_runs_thread_status ON job_chat_runs(thread_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_tracer_links_token ON tracer_links(token)`,
  `CREATE INDEX IF NOT EXISTS idx_tracer_links_job_id ON tracer_links(job_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tracer_click_events_tracer_link_id ON tracer_click_events(tracer_link_id)`,
  `CREATE INDEX IF NOT EXISTS idx_tracer_click_events_clicked_at ON tracer_click_events(clicked_at)`,
  `CREATE INDEX IF NOT EXISTS idx_tracer_click_events_is_likely_bot ON tracer_click_events(is_likely_bot)`,
  `CREATE INDEX IF NOT EXISTS idx_tracer_click_events_unique_fingerprint_hash ON tracer_click_events(unique_fingerprint_hash)`,

  // Ensure only one running run per thread; backfill any duplicates first.
  `WITH ranked AS (
      SELECT
        id,
        ROW_NUMBER() OVER (PARTITION BY thread_id ORDER BY started_at DESC, id DESC) AS rank_in_thread
      FROM job_chat_runs
      WHERE status = 'running'
    )
    UPDATE job_chat_runs
    SET
      status = 'failed',
      error_code = COALESCE(error_code, 'CONFLICT'),
      error_message = COALESCE(error_message, 'Recovered duplicate running run during migration'),
      completed_at = COALESCE(completed_at, EXTRACT(epoch FROM now())::INTEGER),
      updated_at = (now() AT TIME ZONE 'UTC')::text
    WHERE id IN (SELECT id FROM ranked WHERE rank_in_thread > 1)`,

  // Partial unique index: only one running run per thread
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_job_chat_runs_thread_running_unique
   ON job_chat_runs(thread_id)
   WHERE status = 'running'`,

  // Backfill: Create "Applied" events for legacy jobs that have applied_at set but no event entry
  `INSERT INTO stage_events (id, application_id, title, from_stage, to_stage, occurred_at, metadata)
   SELECT
     'backfill-applied-' || id,
     id,
     'Applied',
     NULL,
     'applied',
     EXTRACT(epoch FROM applied_at::timestamptz)::INTEGER,
     '{"eventLabel":"Applied","actor":"system"}'::jsonb
   FROM jobs
   WHERE applied_at IS NOT NULL
     AND id NOT IN (SELECT application_id FROM stage_events WHERE to_stage = 'applied')
   ON CONFLICT (id) DO NOTHING`,

  // Backfill: Create "Closed" events for legacy jobs already closed via outcome.
  `INSERT INTO stage_events (id, application_id, title, from_stage, to_stage, occurred_at, metadata, outcome)
   SELECT
     'backfill-closed-' || jobs.id,
     jobs.id,
     'Closed',
     (
       SELECT se.to_stage
       FROM stage_events se
       WHERE se.application_id = jobs.id
       ORDER BY se.occurred_at DESC, se.id DESC
       LIMIT 1
     ),
     'closed',
     COALESCE(
       jobs.closed_at,
       EXTRACT(epoch FROM jobs.applied_at::timestamptz)::INTEGER,
       EXTRACT(epoch FROM jobs.updated_at::timestamptz)::INTEGER,
       EXTRACT(epoch FROM jobs.discovered_at::timestamptz)::INTEGER,
       EXTRACT(epoch FROM now())::INTEGER
     ),
     '{"eventLabel":"Closed","actor":"system"}'::jsonb,
     jobs.outcome
   FROM jobs
   WHERE jobs.outcome IS NOT NULL
     AND jobs.id NOT IN (SELECT application_id FROM stage_events WHERE to_stage = 'closed')
   ON CONFLICT (id) DO NOTHING`,

  // Backfill: Sync legacy workflow status from latest stage event.
  `UPDATE jobs
   SET
     status = 'in_progress',
     updated_at = (now() AT TIME ZONE 'UTC')::text
   WHERE status = 'applied'
     AND COALESCE((
       SELECT se.to_stage
       FROM stage_events se
       WHERE se.application_id = jobs.id
       ORDER BY se.occurred_at DESC, se.id DESC
       LIMIT 1
     ), 'applied') IN (
       'recruiter_screen',
       'assessment',
       'hiring_manager_screen',
       'technical_interview',
       'onsite',
       'offer',
       'closed'
     )`,

  // Backfill: Mark closed applications from latest stage event.
  `UPDATE jobs
   SET
     status = 'in_progress',
     closed_at = (
       SELECT se.occurred_at
       FROM stage_events se
       WHERE se.application_id = jobs.id
       ORDER BY se.occurred_at DESC, se.id DESC
       LIMIT 1
     ),
     outcome = COALESCE((
       SELECT se.outcome
       FROM stage_events se
       WHERE se.application_id = jobs.id
       ORDER BY se.occurred_at DESC, se.id DESC
       LIMIT 1
     ), outcome),
     updated_at = (now() AT TIME ZONE 'UTC')::text
   WHERE status IN ('applied', 'in_progress')
     AND COALESCE((
       SELECT se.to_stage
       FROM stage_events se
       WHERE se.application_id = jobs.id
       ORDER BY se.occurred_at DESC, se.id DESC
       LIMIT 1
     ), 'applied') = 'closed'`,
];

async function runMigrations(): Promise<void> {
  await client.connect();

  console.log("🔧 Running database migrations...");

  for (const migration of migrations) {
    try {
      await client.query(migration);
      console.log("✅ Migration applied");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      // PostgreSQL error code 42701 = duplicate_column; safe to skip for ALTER TABLE ADD COLUMN
      const isDuplicateColumn =
        (error as NodeJS.ErrnoException & { code?: string }).code === "42701";
      if (isDuplicateColumn) {
        console.log("↩️ Migration skipped (column already exists)");
        continue;
      }

      // Legacy backfill queries that reference review_status column may fail on fresh schema
      const isLegacyBackfillOnFreshSchema =
        migration.toLowerCase().includes("update post_application_messages") &&
        message.toLowerCase().includes("review_status");
      if (isLegacyBackfillOnFreshSchema) {
        console.log("↩️ Migration skipped (legacy backfill not applicable)");
        continue;
      }

      // Optional performance-only migration
      const isOptionalOptimizationMigration = migration.includes(
        "idx_jobs_status_discovered_at",
      );
      if (isOptionalOptimizationMigration) {
        console.warn("⚠️ Optional migration skipped:", message);
        continue;
      }

      // PostgreSQL: 42P01 = undefined_table (DROP TABLE IF EXISTS is safe but may warn on nonexistent)
      const isDropNonExistent =
        migration.toLowerCase().startsWith("drop table if exists") &&
        (error as NodeJS.ErrnoException & { code?: string }).code === "42P01";
      if (isDropNonExistent) {
        console.log("↩️ Migration skipped (table does not exist)");
        continue;
      }

      console.error("❌ Migration failed:", error);
      await client.end();
      process.exit(1);
    }
  }

  await client.end();
  console.log("🎉 Database migrations complete!");
}

runMigrations().catch((err) => {
  console.error("❌ Migration error:", err);
  process.exit(1);
});
