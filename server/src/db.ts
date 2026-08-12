import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client, type InValue } from '@libsql/client';

/**
 * Database layer (async).
 *
 * Uses the libSQL client so the SAME code runs against:
 *  - a local SQLite file in development/tests  (url: file:...)
 *  - a hosted Turso database in production      (url: libsql://...)
 *
 * The public surface is a small promise-based wrapper (get / all / run /
 * exec) over the raw client, so services only ever await. SQL is SQLite
 * dialect — identical on local files and Turso.
 *
 * Migrations are applied automatically and atomically (each migration +
 * its bookkeeping row runs in a single batch transaction).
 */

export type SQLInputValue = InValue;

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface Db {
  get<T>(sql: string, ...params: SQLInputValue[]): Promise<T | undefined>;
  all<T>(sql: string, ...params: SQLInputValue[]): Promise<T[]>;
  run(sql: string, ...params: SQLInputValue[]): Promise<RunResult>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

/**
 * Ordered migration list. Each entry runs as one atomic batch and is
 * recorded in schema_migrations so a fresh checkout initializes itself and
 * existing databases upgrade in place.
 */
interface Migration {
  version: number;
  name: string;
  /** Individual SQL statements (the batch executes them in one transaction). */
  statements: string[];
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'create_enquiries',
    statements: [
      `CREATE TABLE IF NOT EXISTS enquiries (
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
      );`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries (status);`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_created_at ON enquiries (created_at DESC);`,
    ],
  },
  {
    version: 2,
    name: 'leads_crm_and_messages',
    statements: [
      // SQLite cannot alter a CHECK constraint in place, so rebuild the table
      // with the full CRM shape and migrate existing rows.
      `CREATE TABLE enquiries_new (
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
      );`,
      `INSERT INTO enquiries_new (id, name, business_name, email, phone, business_type,
                                  package, message, status, created_at)
       SELECT id, name, business_name, email, phone, business_type,
              package, message,
              CASE status
                WHEN 'completed' THEN 'won'
                ELSE status
              END,
              created_at
       FROM enquiries;`,
      `DROP TABLE enquiries;`,
      `ALTER TABLE enquiries_new RENAME TO enquiries;`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries (status);`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_created_at ON enquiries (created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_phone ON enquiries (phone);`,
      `CREATE TABLE IF NOT EXISTS messages (
        id                 INTEGER PRIMARY KEY AUTOINCREMENT,
        lead_id            INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
        channel            TEXT    NOT NULL DEFAULT 'website'
          CHECK (channel IN ('website', 'email', 'whatsapp', 'manual')),
        direction          TEXT    NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
        content            TEXT    NOT NULL,
        status             TEXT    NOT NULL DEFAULT 'sent',
        external_message_id TEXT   NOT NULL DEFAULT '',
        created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE INDEX IF NOT EXISTS idx_messages_lead_id ON messages (lead_id, created_at);`,
    ],
  },
  {
    version: 3,
    name: 'client_onboarding',
    statements: [
      `CREATE TABLE IF NOT EXISTS onboarding_forms (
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
      );`,
      `CREATE INDEX IF NOT EXISTS idx_onboarding_forms_lead_id ON onboarding_forms (lead_id);`,
      `CREATE INDEX IF NOT EXISTS idx_onboarding_forms_status ON onboarding_forms (status);`,
      `CREATE TABLE IF NOT EXISTS onboarding_assets (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        form_id       INTEGER NOT NULL REFERENCES onboarding_forms(id) ON DELETE CASCADE,
        kind          TEXT    NOT NULL CHECK (kind IN ('logo', 'asset')),
        original_name TEXT    NOT NULL,
        -- Random storage name (never the client-supplied name) + safe ext.
        stored_name   TEXT    NOT NULL,
        mime          TEXT    NOT NULL,
        size          INTEGER NOT NULL,
        created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );`,
      `CREATE INDEX IF NOT EXISTS idx_onboarding_assets_form_id ON onboarding_assets (form_id);`,
    ],
  },
];

let db: Db | null = null;

/** Normalizes a configured db path/URL into a libSQL connection URL. */
function toConnectionUrl(dbUrl: string): string {
  if (dbUrl === ':memory:') return ':memory:';
  if (/^(file:|libsql:|https:|http:|wss:)/.test(dbUrl)) return dbUrl;
  // A plain filesystem path (local dev / tests) → file: URL.
  const abs = path.resolve(dbUrl).replace(/\\/g, '/');
  return `file:${abs}`;
}

async function runMigrations(client: Client): Promise<void> {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  const appliedRows = (await client.execute('SELECT version FROM schema_migrations')).rows;
  const applied = new Set(appliedRows.map((r) => Number(r.version)));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    // One atomic batch: the migration's statements + its bookkeeping row.
    await client.batch([
      ...migration.statements.map((sql) => ({ sql })),
      {
        sql: 'INSERT INTO schema_migrations (version, name) VALUES (?, ?)',
        args: [migration.version, migration.name],
      },
    ]);
  }
}

function wrapClient(client: Client): Db {
  return {
    async get<T>(sql: string, ...params: SQLInputValue[]): Promise<T | undefined> {
      const result = await client.execute({ sql, args: params });
      return result.rows[0] as T | undefined;
    },
    async all<T>(sql: string, ...params: SQLInputValue[]): Promise<T[]> {
      const result = await client.execute({ sql, args: params });
      return result.rows as T[];
    },
    async run(sql: string, ...params: SQLInputValue[]): Promise<RunResult> {
      const result = await client.execute({ sql, args: params });
      return { changes: Number(result.rowsAffected), lastInsertRowid: Number(result.lastInsertRowid) };
    },
    async exec(sql: string): Promise<void> {
      await client.executeMultiple(sql);
    },
    async close(): Promise<void> {
      client.close();
    },
  };
}

/**
 * Opens (or re-opens) the database, runs pending migrations and sets the
 * singleton. `dbUrl` is either a local path / file: URL (dev, tests) or a
 * libsql:// Turso URL (production); `authToken` is only needed for remote.
 */
export async function initDb(dbUrl: string, authToken = ''): Promise<Db> {
  const url = toConnectionUrl(dbUrl);
  if (!url.startsWith('libsql:') && dbUrl !== ':memory:' && !dbUrl.startsWith('file:')) {
    fs.mkdirSync(path.dirname(dbUrl), { recursive: true });
  }
  const client = createClient({ url, authToken: authToken || undefined });
  try {
    await client.execute('PRAGMA foreign_keys = ON;');
    if (url.startsWith('file:')) {
      try {
        await client.execute('PRAGMA journal_mode = WAL;');
      } catch {
        /* WAL unavailable on this build — WAL is optional */
      }
    }
    await runMigrations(client);
  } catch (err) {
    client.close();
    throw err;
  }
  db = wrapClient(client);
  return db;
}

export function getDb(): Db {
  if (!db) {
    throw new Error('Database has not been initialized. Call initDb() first.');
  }
  return db;
}

export async function closeDb(): Promise<void> {
  if (db) {
    await db.close();
    db = null;
  }
}

export async function isDbHealthy(): Promise<boolean> {
  try {
    await getDb().get<{ ok: number }>('SELECT 1 AS ok');
    return true;
  } catch {
    return false;
  }
}
