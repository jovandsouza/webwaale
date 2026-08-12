import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client, type InValue } from '@libsql/client';
import pg from 'pg';

/**
 * Database layer (async, dual-dialect).
 *
 * The SAME promise-based surface (get / all / run / exec) is backed by two
 * engines, chosen purely by the connection URL:
 *
 *  - SQLite via the libSQL client  — local `file:` URLs (development, tests).
 *  - PostgreSQL via node-postgres  — `postgres://` / `postgresql://` URLs
 *    (production, e.g. Supabase through DATABASE_URL).
 *
 * Service SQL is written in a portable subset (?, ?, ? placeholders, ISO-8601
 * UTC timestamps via the same strftime(...) expression). For PostgreSQL the
 * wrapper translates `?` → `$1..$n` and `strftime('%Y-%m-%dT%H:%M:%fZ','now')`
 * → `to_char(now() AT TIME ZONE 'UTC', ...)` so services never see the
 * difference. INSERTs use `RETURNING id` (supported by both engines) so
 * `RunResult.lastInsertRowid` works identically.
 *
 * Migrations are applied automatically and atomically on first boot for each
 * engine, so both a fresh local checkout and a brand-new Supabase database
 * initialize themselves. On Postgres, RLS policies come from the separate
 * `supabase/schema.sql` script (see README).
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

interface Migration {
  version: number;
  name: string;
  statements: string[];
}

// ---------------------------------------------------------------------------
// SQLite migrations (development + tests). Kept as the historical reference.
// ---------------------------------------------------------------------------

const MIGRATIONS_SQLITE: Migration[] = [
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

// ---------------------------------------------------------------------------
// PostgreSQL migrations (production — Supabase). Fresh databases only: the
// v1 table is created in its final CRM shape (v2's extra columns are already
// present, so its statements are just the messages table + indexes).
// ---------------------------------------------------------------------------

const UTC_NOW = `to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

const MIGRATIONS_PG: Migration[] = [
  {
    version: 1,
    name: 'create_enquiries',
    statements: [
      `CREATE TABLE IF NOT EXISTS enquiries (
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
        created_at    TEXT    NOT NULL DEFAULT (${UTC_NOW}),
        updated_at    TEXT    NOT NULL DEFAULT (${UTC_NOW})
      );`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_status ON enquiries (status);`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_created_at ON enquiries (created_at DESC);`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_phone ON enquiries (phone);`,
      `CREATE INDEX IF NOT EXISTS idx_enquiries_email ON enquiries (email);`,
    ],
  },
  {
    version: 2,
    name: 'leads_crm_and_messages',
    statements: [
      `CREATE TABLE IF NOT EXISTS messages (
        id                  SERIAL PRIMARY KEY,
        lead_id             INTEGER NOT NULL REFERENCES enquiries(id) ON DELETE CASCADE,
        channel             TEXT    NOT NULL DEFAULT 'website'
          CHECK (channel IN ('website', 'email', 'whatsapp', 'manual')),
        direction           TEXT    NOT NULL CHECK (direction IN ('incoming', 'outgoing')),
        content             TEXT    NOT NULL,
        status              TEXT    NOT NULL DEFAULT 'sent',
        external_message_id TEXT    NOT NULL DEFAULT '',
        created_at          TEXT    NOT NULL DEFAULT (${UTC_NOW})
      );`,
      `CREATE INDEX IF NOT EXISTS idx_messages_lead_id ON messages (lead_id, created_at);`,
    ],
  },
  {
    version: 3,
    name: 'client_onboarding',
    statements: [
      `CREATE TABLE IF NOT EXISTS onboarding_forms (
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
        created_at    TEXT    NOT NULL DEFAULT (${UTC_NOW}),
        updated_at    TEXT    NOT NULL DEFAULT (${UTC_NOW})
      );`,
      `CREATE INDEX IF NOT EXISTS idx_onboarding_forms_lead_id ON onboarding_forms (lead_id);`,
      `CREATE INDEX IF NOT EXISTS idx_onboarding_forms_status ON onboarding_forms (status);`,
      `CREATE TABLE IF NOT EXISTS onboarding_assets (
        id            SERIAL PRIMARY KEY,
        form_id       INTEGER NOT NULL REFERENCES onboarding_forms(id) ON DELETE CASCADE,
        kind          TEXT    NOT NULL CHECK (kind IN ('logo', 'asset')),
        original_name TEXT    NOT NULL,
        stored_name   TEXT    NOT NULL,
        mime          TEXT    NOT NULL,
        size          INTEGER NOT NULL,
        created_at    TEXT    NOT NULL DEFAULT (${UTC_NOW})
      );`,
      `CREATE INDEX IF NOT EXISTS idx_onboarding_assets_form_id ON onboarding_assets (form_id);`,
    ],
  },
];

// ---------------------------------------------------------------------------
// PostgreSQL SQL translation
// ---------------------------------------------------------------------------

/**
 * Converts the portable SQL used by services into PostgreSQL syntax:
 *  - `?` positional placeholders → `$1, $2, ...` (string literals are skipped)
 *  - the shared UTC timestamp expression → Postgres to_char(...)
 */
export function translatePgSql(sql: string): string {
  let translated = sql.replace(
    /strftime\('%Y-%m-%dT%H:%M:%fZ', 'now'\)/g,
    `to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
  );
  // Scan for `?` placeholders, skipping over single-quoted string literals.
  let out = '';
  let n = 0;
  let inString = false;
  for (let i = 0; i < translated.length; i += 1) {
    const ch = translated[i];
    if (inString) {
      out += ch;
      if (ch === "'") {
        // '' is an escaped quote inside the literal — keep both.
        if (translated[i + 1] === "'") {
          out += translated[i + 1];
          i += 1;
        } else {
          inString = false;
        }
      }
      continue;
    }
    if (ch === "'") {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '?') {
      n += 1;
      out += `$${n}`;
      continue;
    }
    out += ch;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Engine wiring
// ---------------------------------------------------------------------------

let db: Db | null = null;
let pgPool: pg.Pool | null = null;

/** Normalizes a configured db path/URL into a libSQL connection URL. */
function toConnectionUrl(dbUrl: string): string {
  if (dbUrl === ':memory:') return ':memory:';
  if (/^(file:|libsql:|https:|http:|wss:)/.test(dbUrl)) return dbUrl;
  // A plain filesystem path (local dev / tests) → file: URL.
  const abs = path.resolve(dbUrl).replace(/\\/g, '/');
  return `file:${abs}`;
}

function isPostgresUrl(dbUrl: string): boolean {
  return /^postgres(ql)?:\/\//.test(dbUrl);
}

function wrapSqlite(client: Client): Db {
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
      // INSERT ... RETURNING id does not populate lastInsertRowid on libSQL,
      // so fall back to the returned row's id.
      let lastInsertRowid = Number(result.lastInsertRowid ?? 0);
      if (!lastInsertRowid && result.rows && result.rows.length > 0) {
        const id = (result.rows[0] as Record<string, unknown>).id;
        if (typeof id === 'number') lastInsertRowid = id;
      }
      return { changes: Number(result.rowsAffected), lastInsertRowid };
    },
    async exec(sql: string): Promise<void> {
      await client.executeMultiple(sql);
    },
    async close(): Promise<void> {
      client.close();
    },
  };
}

function wrapPg(pool: pg.Pool): Db {
  return {
    async get<T>(sql: string, ...params: SQLInputValue[]): Promise<T | undefined> {
      const result = await pool.query(translatePgSql(sql), params);
      return result.rows[0] as T | undefined;
    },
    async all<T>(sql: string, ...params: SQLInputValue[]): Promise<T[]> {
      const result = await pool.query(translatePgSql(sql), params);
      return result.rows as T[];
    },
    async run(sql: string, ...params: SQLInputValue[]): Promise<RunResult> {
      const result = await pool.query(translatePgSql(sql), params);
      const row = result.rows?.[0] as Record<string, unknown> | undefined;
      return {
        changes: result.rowCount ?? 0,
        lastInsertRowid: row && typeof row.id === 'number' ? row.id : 0,
      };
    },
    async exec(sql: string): Promise<void> {
      // Split on statement boundaries; run sequentially in one implicit txn
      // each. Used only by tooling paths — migrations use explicit batches.
      for (const statement of sql.split(';')) {
        if (statement.trim()) await pool.query(statement);
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

async function runSqliteMigrations(client: Client): Promise<void> {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);
  const appliedRows = (await client.execute('SELECT version FROM schema_migrations')).rows;
  const applied = new Set(appliedRows.map((r) => Number(r.version)));

  for (const migration of MIGRATIONS_SQLITE) {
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

async function runPgMigrations(pool: pg.Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);
  const appliedRows = await pool.query('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.rows.map((r) => Number(r.version)));

  for (const migration of MIGRATIONS_PG) {
    if (applied.has(migration.version)) continue;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const sql of migration.statements) {
        await client.query(sql);
      }
      await client.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [
        migration.version,
        migration.name,
      ]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

function createPgPool(connectionString: string): pg.Pool {
  // node-postgres does not read sslmode from the URL; Supabase requires TLS.
  // Set DATABASE_SSL=false only for local Postgres without TLS.
  const sslDisabled = process.env.DATABASE_SSL === 'false';
  return new pg.Pool({
    connectionString,
    max: Number(process.env.PG_POOL_MAX ?? 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...(sslDisabled ? {} : { ssl: { rejectUnauthorized: false } }),
  });
}

/**
 * Opens (or re-opens) the database, runs pending migrations and sets the
 * singleton. `dbUrl` is a local path / file: URL (dev, tests) or a
 * postgres:// DATABASE_URL (production); `authToken` is only needed for
 * remote libsql URLs (legacy — unused by the current config).
 */
export async function initDb(dbUrl: string, authToken = ''): Promise<Db> {
  if (isPostgresUrl(dbUrl)) {
    const pool = createPgPool(dbUrl);
    try {
      // BIGINT columns (COUNT(*), etc.) arrive as strings — map them back to
      // numbers so the service layer sees the same shapes as SQLite.
      pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));
      await pool.query('SELECT 1');
      await runPgMigrations(pool);
    } catch (err) {
      await pool.end();
      throw err;
    }
    pgPool = pool;
    db = wrapPg(pool);
    return db;
  }

  const url = toConnectionUrl(dbUrl);
  if (url !== ':memory:' && !url.startsWith('libsql:') && !url.startsWith('file:')) {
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
    await runSqliteMigrations(client);
  } catch (err) {
    client.close();
    throw err;
  }
  db = wrapSqlite(client);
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
  if (pgPool) {
    pgPool = null;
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
