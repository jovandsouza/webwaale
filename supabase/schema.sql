-- ============================================================================
-- WebWaale — Supabase schema, RLS and Storage
-- ============================================================================
-- Run this whole file in the Supabase SQL Editor (Dashboard → SQL Editor).
-- It is idempotent: safe to run more than once.
--
-- SECURITY MODEL
--   The WebWaale backend connects with the DATABASE_URL role (the postgres
--   superuser), which bypasses RLS. RLS is enabled and denies anon/authenticated
--   on EVERY application table so that:
--     * the publishable anon key can never read customer data, and
--     * any accidental direct-client database access returns nothing.
--   All real authorization happens server-side (onboarding secure tokens,
--   admin sessions) — RLS is the last line of defence, not the first.
--
-- The application auto-runs its own migrations on first boot too, but they
-- only create tables; this file is the single source of truth for RLS and
-- Storage policies.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABLES (match the application schema exactly)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS schema_migrations (
  version    INTEGER PRIMARY KEY,
  name       TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Leads / enquiries (the CRM core)
CREATE TABLE IF NOT EXISTS enquiries (
  id            SERIAL PRIMARY KEY,
  name          TEXT    NOT NULL,
  business_name TEXT    NOT NULL,
  email         TEXT    NOT NULL,
  phone         TEXT    NOT NULL,
  business_type TEXT    NOT NULL,
  package       TEXT    NOT NULL,
  message       TEXT    NOT NULL DEFAULT '',
  source        TEXT    NOT NULL DEFAULT 'website',
  notes         TEXT    NOT NULL DEFAULT '',
  utm           TEXT    NOT NULL DEFAULT '',
  status        TEXT    NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'contacted', 'qualified', 'proposal_sent', 'won', 'lost', 'archived')),
  created_at    TEXT    NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at    TEXT    NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- Conversation log (website / email / whatsapp / manual)
CREATE TABLE IF NOT EXISTS messages (
  id                  SERIAL PRIMARY KEY,
  lead_id             INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  channel             TEXT    NOT NULL DEFAULT 'website'
    CHECK (channel IN ('website', 'email', 'whatsapp', 'manual')),
  direction           TEXT    NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
  content             TEXT    NOT NULL,
  status              TEXT    NOT NULL DEFAULT 'sent',
  external_message_id TEXT    NOT NULL DEFAULT '',
  created_at          TEXT    NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- Client onboarding forms (one per lead)
CREATE TABLE IF NOT EXISTS onboarding_forms (
  id            SERIAL PRIMARY KEY,
  lead_id       INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
  token_hash    TEXT    NOT NULL UNIQUE,
  token_prefix  TEXT    NOT NULL,
  token_cipher  TEXT    NOT NULL DEFAULT '',
  status        TEXT    NOT NULL DEFAULT 'not_sent'
    CHECK (status IN ('not_sent', 'sent', 'opened', 'in_progress',
                      'submitted', 'under_review', 'approved',
                      'in_development', 'complete', 'revoked')),
  package       TEXT    NOT NULL DEFAULT '',
  answers_json  TEXT    NOT NULL DEFAULT '{}',
  expires_at    TEXT,
  revoked_at    TEXT,
  sent_at       TEXT,
  opened_at     TEXT,
  submitted_at  TEXT,
  created_at    TEXT    NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')),
  updated_at    TEXT    NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- Metadata for customer-uploaded assets (bytes live in the private Storage
-- bucket 'webwaale-assets' under onboarding/<form_id>/<stored_name>)
CREATE TABLE IF NOT EXISTS onboarding_assets (
  id            SERIAL PRIMARY KEY,
  form_id       INTEGER NOT NULL REFERENCES onboarding_forms(id) ON DELETE CASCADE,
  kind          TEXT    NOT NULL CHECK (kind IN ('logo', 'asset')),
  original_name TEXT    NOT NULL,
  stored_name   TEXT    NOT NULL,
  mime          TEXT    NOT NULL,
  size          INTEGER NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
);

-- ----------------------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_enquiries_status       ON enquiries (status);
CREATE INDEX IF NOT EXISTS idx_enquiries_created_at   ON enquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_enquiries_phone        ON enquiries (phone);
CREATE INDEX IF NOT EXISTS idx_enquiries_email        ON enquiries (email);
CREATE INDEX IF NOT EXISTS idx_messages_lead_id       ON messages (lead_id, created_at);
CREATE INDEX IF NOT EXISTS idx_onboarding_forms_lead_id ON onboarding_forms (lead_id);
CREATE INDEX IF NOT EXISTS idx_onboarding_forms_status  ON onboarding_forms (status);
CREATE INDEX IF NOT EXISTS idx_onboarding_assets_form_id ON onboarding_assets (form_id);

-- ----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY
-- ----------------------------------------------------------------------------
-- RLS is enabled on every table containing protected data. No policy grants
-- anon/authenticated anything, so those roles are denied by default. The
-- backend (postgres role) bypasses RLS and enforces its own authorization
-- (tokens / admin sessions) before every query.

ALTER TABLE schema_migrations  ENABLE ROW LEVEL SECURITY;
ALTER TABLE enquiries          ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages           ENABLE ROW LEVEL SECURITY;
ALTER TABLE onboarding_forms   ENABLE ROW LEVEL SECURITY;
ALTER TABLE onboarding_assets  ENABLE ROW LEVEL SECURITY;

-- Explicit deny policies (document intent; default deny already applies).
DROP POLICY IF EXISTS "deny_all_schema_migrations" ON schema_migrations;
CREATE POLICY "deny_all_schema_migrations" ON schema_migrations
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_all_enquiries" ON enquiries;
CREATE POLICY "deny_all_enquiries" ON enquiries
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_all_messages" ON messages;
CREATE POLICY "deny_all_messages" ON messages
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_all_onboarding_forms" ON onboarding_forms;
CREATE POLICY "deny_all_onboarding_forms" ON onboarding_forms
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny_all_onboarding_assets" ON onboarding_assets;
CREATE POLICY "deny_all_onboarding_assets" ON onboarding_assets
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- ----------------------------------------------------------------------------
-- 4. STORAGE — private bucket for customer uploads
-- ----------------------------------------------------------------------------
-- Bucket 'webwaale-assets' is PRIVATE (public = false): no object is ever
-- reachable by URL without authorization. The backend uploads/downloads using
-- the service-role key after its own token/session authorization checks.
-- Object paths: onboarding/<form_id>/<random-uuid>.<safe-ext>

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'webwaale-assets',
  'webwaale-assets',
  false,
  5242880, -- 5 MB, matching MAX_UPLOAD_BYTES
  ARRAY['image/png','image/jpeg','image/webp','image/gif','image/svg+xml','application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/png','image/jpeg','image/webp','image/gif','image/svg+xml','application/pdf'];

-- Explicitly deny anon/authenticated direct access to objects in this bucket.
-- (The bucket is private and RLS is on by default — these policies make the
-- intent explicit and survive any future config drift.)
-- IMPORTANT: for SELECT, only USING is evaluated — it must be FALSE to deny.
-- `WITH CHECK (false)` alone only blocks writes; `USING (bucket_id = ...)`
-- would actually GRANT anon/authenticated read access to every object.
DROP POLICY IF EXISTS "deny anon webwaale-assets" ON storage.objects;
CREATE POLICY "deny anon webwaale-assets" ON storage.objects
  FOR ALL TO anon
  USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "deny authenticated webwaale-assets" ON storage.objects;
CREATE POLICY "deny authenticated webwaale-assets" ON storage.objects
  FOR ALL TO authenticated
  USING (false) WITH CHECK (false);
