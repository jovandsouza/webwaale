import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * Ordered migration list. Each entry runs inside a transaction and is
 * recorded in schema_migrations so a fresh checkout works with zero
 * manual setup and existing databases upgrade in place.
 */
interface Migration {
  version: number;
  name: string;
  up: (db: DatabaseSync) => void;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'create_enquiries',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS enquiries (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          name          TEXT    NOT NULL,
          business_name TEXT    NOT NULL,
          email         TEXT    NOT NULL,
          phone         TEXT    NOT NULL,
          business_type TEXT    NOT NULL,
          package       TEXT    NOT NULL,
          message       TEXT    NOT NULL DEFAULT '',
          status        TEXT    NOT NULL DEFAULT 'new'
            CHECK (status IN ('new', 'contacted', 'completed', 'archived')),
          created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries (status);
        CREATE INDEX IF NOT EXISTS idx_enquiries_created_at ON enquiries (created_at DESC);
      `);
    },
  },
  {
    version: 2,
    name: 'leads_crm_and_messages',
    up: (db) => {
      // SQLite cannot alter a CHECK constraint in place, so rebuild the table
      // with the full CRM shape and migrate existing rows.
      db.exec(`
        CREATE TABLE enquiries_new (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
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
          created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );

        INSERT INTO enquiries_new (id, name, business_name, email, phone, business_type,
                                   package, message, status, created_at)
        SELECT id, name, business_name, email, phone, business_type,
               package, message,
               CASE status
                 WHEN 'completed' THEN 'won'
                 ELSE status
               END,
               created_at
        FROM enquiries;

        DROP TABLE enquiries;
        ALTER TABLE enquiries_new RENAME TO enquiries;

        CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries (status);
        CREATE INDEX IF NOT EXISTS idx_enquiries_created_at ON enquiries (created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_enquiries_phone ON enquiries (phone);

        CREATE TABLE IF NOT EXISTS messages (
          id                 INTEGER PRIMARY KEY AUTOINCREMENT,
          lead_id            INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
          channel            TEXT    NOT NULL DEFAULT 'website'
            CHECK (channel IN ('website', 'email', 'whatsapp', 'manual')),
          direction          TEXT    NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
          content            TEXT    NOT NULL,
          status             TEXT    NOT NULL DEFAULT 'sent',
          external_message_id TEXT   NOT NULL DEFAULT '',
          created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS idx_messages_lead_id ON messages (lead_id, created_at);
      `);
    },
  },
  {
    version: 3,
    name: 'client_onboarding',
    up: (db) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS onboarding_forms (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          lead_id       INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
          -- SHA-256 hex of the raw secure token. The raw token itself is NEVER
          -- stored in plaintext.
          token_hash    TEXT    NOT NULL UNIQUE,
          -- First 8 characters of the raw token, kept so the admin can
          -- recognise/look up a form without exposing the full secret.
          token_prefix  TEXT    NOT NULL,
          -- AES-256-GCM ciphertext of the raw token, keyed by AUTH_SECRET.
          -- Lets the admin re-send the invite later without the raw token ever
          -- living in the database (raw tokens exist only in memory).
          token_cipher  TEXT    NOT NULL DEFAULT '',
          status        TEXT    NOT NULL DEFAULT 'not_sent'
            CHECK (status IN ('not_sent', 'sent', 'opened', 'in_progress',
                              'submitted', 'under_review', 'approved',
                              'in_development', 'complete', 'revoked')),
          -- Denormalised selected package so the admin list needs no JSON parse.
          package       TEXT    NOT NULL DEFAULT '',
          -- Full questionnaire answers as JSON. Autosaved drafts and final
          -- submissions both live here; status distinguishes them.
          answers_json  TEXT    NOT NULL DEFAULT '{}',
          expires_at    TEXT,
          revoked_at    TEXT,
          sent_at       TEXT,
          opened_at     TEXT,
          submitted_at  TEXT,
          created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
          updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS idx_onboarding_forms_lead_id ON onboarding_forms (lead_id);
        CREATE INDEX IF NOT EXISTS idx_onboarding_forms_status ON onboarding_forms (status);

        CREATE TABLE IF NOT EXISTS onboarding_assets (
          id            INTEGER PRIMARY KEY AUTOINCREMENT,
          form_id       INTEGER NOT NULL REFERENCES onboarding_forms(id) ON DELETE CASCADE,
          kind          TEXT    NOT NULL CHECK (kind IN ('logo', 'asset')),
          original_name TEXT    NOT NULL,
          -- Random storage name (never the client-supplied name) + safe ext.
          stored_name   TEXT    NOT NULL,
          mime          TEXT    NOT NULL,
          size          INTEGER NOT NULL,
          created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS idx_onboarding_assets_form_id ON onboarding_assets (form_id);
      `);
    },
  },
];

let db: DatabaseSync | null = null;

/** Opens (or re-opens) the database, runs pending migrations, and sets the singleton. */
export function initDb(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const connection = new DatabaseSync(dbPath);
  connection.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    connection.exec('PRAGMA journal_mode = WAL;');
  }
  runMigrations(connection);
  db = connection;
  return connection;
}

function runMigrations(connection: DatabaseSync): void {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  const applied = new Set(
    (connection.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map(
      (r) => r.version,
    ),
  );
  const record = connection.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)');
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    connection.exec('BEGIN');
    try {
      migration.up(connection);
      record.run(migration.version, migration.name);
      connection.exec('COMMIT');
    } catch (err) {
      connection.exec('ROLLBACK');
      throw err;
    }
  }
}

export function getDb(): DatabaseSync {
  if (!db) {
    throw new Error('Database has not been initialized. Call initDb() first.');
  }
  return db;
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}

export function isDbHealthy(): boolean {
  try {
    getDb().prepare('SELECT 1 AS ok').get();
    return true;
  } catch {
    return false;
  }
}
