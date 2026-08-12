import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Absolute path of the server/ directory (the parent of src/). */
const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Loads the root `.env` file (project root, then server dir, then cwd) using
 * Node's built-in loader. Safe no-op when no .env exists. Called from entry
 * points (index.ts, testEmail.ts) — never from library modules, so tests
 * keep using their explicit env.
 */
export function loadEnvFile(): void {
  const candidates = [
    path.resolve(serverRoot, '..', '.env'),
    path.join(serverRoot, '.env'),
    path.resolve(process.cwd(), '.env'),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      process.loadEnvFile(candidate);
    } catch {
      /* malformed .env — environment variables still work */
    }
    return;
  }
}

export interface EmailConfig {
  /** 'smtp' sends real mail via nodemailer; 'log' (default) only logs to console + data/email.log. */
  provider: 'smtp' | 'log';
  from: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPassword?: string;
}

export interface AppConfig {
  env: string;
  port: number;
  /**
   * Absolute path to the local SQLite database file (used by local dev and
   * tests only). Never used in production.
   */
  dbPath: string;
  /**
   * Connection URL for the database driver: a local `file:` URL in dev/tests,
   * or the production `DATABASE_URL` (Supabase PostgreSQL). This is what
   * initDb uses; it picks the engine by scheme.
   */
  dbUrl: string;
  /** PostgreSQL connection string (Supabase). Empty in dev/tests. */
  databaseUrl: string;
  /** Allowed browser origins for CORS. Always includes PUBLIC_URL. */
  clientOrigins: string[];
  /** Admin password (env only — never stored). */
  adminPassword: string;
  /** Secret used to sign the admin session cookie. */
  authSecret: string;
  /** Absolute path to a built client dist/ folder, or null to skip static serving. */
  clientDist: string | null;
  /**
   * Central WebWaale business/admin inbox. All important notifications
   * (new leads, admin alerts, future follow-ups) are addressed to this.
   */
  adminEmail: string;
  email: EmailConfig;
  /** Max POST /api/enquiries requests per IP per window before 429. */
  enquiryRateLimitMax: number;
  /** Max POST /api/admin/login attempts per IP per window before 429. */
  loginRateLimitMax: number;
  rateLimitWindowMs: number;
  whatsappWebhookSecret: string;
  whatsappVerifyToken: string;
  publicUrl: string;
  automationMode: 'draft' | 'approval' | 'automated';
  emailWebhookSecret: string;
  onboardingTokenTtlDays: number;
  onboardingNotifyEmail: string;
  /**
   * Where client-uploaded assets are stored: 'supabase' (private Supabase
   * Storage bucket — production) or 'disk' (local filesystem — dev/tests).
   */
  uploadsProvider: 'supabase' | 'disk';
  /** Supabase credentials + private storage bucket (server-side only). */
  supabase: {
    url: string;
    /** Public/publishable anon key — safe for the browser, unused server-side. */
    anonKey: string;
    /**
     * Service-role key — bypasses RLS. NEVER exposed to the browser; the
     * server uses it only for private Storage operations (uploads/downloads
     * are still authorized by the app's own token/session checks first).
     */
    serviceRoleKey: string;
    /** Private bucket name for onboarding assets. */
    storageBucket: string;
  };
  /** Absolute path where disk-backed uploads are stored (dev/tests). */
  uploadsDir: string;
  maxUploadBytes: number;
  maxAssetsPerForm: number;
  onboardingRateLimitMax: number;
}

const DEV_ADMIN_PASSWORD = 'webwaale-dev';
const DEV_AUTH_SECRET = 'dev-secret-change-me';

/**
 * Fail-fast guard: in production the known development defaults and any
 * storage that would not survive a host restart are never acceptable. Refuse
 * to start rather than run with a publicly-known credential or an ephemeral
 * database. Tests run with NODE_ENV=test, so this only affects deployments.
 */
function assertProductionSecrets(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV !== 'production') return;
  const problems: string[] = [];
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD === DEV_ADMIN_PASSWORD) {
    problems.push('ADMIN_PASSWORD must be set to a strong, non-default value in production');
  }
  if (!env.AUTH_SECRET || env.AUTH_SECRET === DEV_AUTH_SECRET) {
    problems.push('AUTH_SECRET must be set to a long random value in production');
  }
  // Production must use a hosted PostgreSQL database (Supabase) — never the
  // local SQLite file, which would be lost on ephemeral hosts (Render free).
  if (!env.DATABASE_URL || !/^postgres(ql)?:\/\//.test(env.DATABASE_URL)) {
    problems.push(
      'DATABASE_URL must be set to a Supabase PostgreSQL connection string in production (local SQLite is not allowed)',
    );
  }
  // Production must use Supabase Storage for client uploads — never the local
  // disk, which is ephemeral on Render free.
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    problems.push(
      'SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in production so customer uploads go to Supabase Storage, not the local disk',
    );
  }
  if (problems.length > 0) {
    throw new Error(`Refusing to start WebWaale in production mode:\n- ${problems.join('\n- ')}`);
  }
}

/** Parses a positive integer env var with a fallback default. */
function intEnv(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const value = Number(env[key]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  assertProductionSecrets(env);

  const port = Number(env.PORT ?? 4000);

  const emailProvider = (env.EMAIL_PROVIDER ?? 'log').toLowerCase();
  const smtpPort = Number(env.SMTP_PORT ?? 587);

  const dbPath = env.DB_PATH
    ? path.isAbsolute(env.DB_PATH)
      ? env.DB_PATH
      : path.resolve(serverRoot, env.DB_PATH)
    : path.join(serverRoot, 'data', 'webwaale.db');

  const databaseUrl = env.DATABASE_URL ?? '';
  const supabaseUrl = env.SUPABASE_URL ?? '';
  const supabaseServiceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY ?? '';
  const storageBucket = env.SUPABASE_STORAGE_BUCKET ?? 'webwaale-assets';

  // CORS: the app serves its own client (same-origin), so CORS only matters
  // when the client is hosted separately. Never '*'; always include the
  // production public URL plus any explicitly configured CLIENT_ORIGIN list.
  const origins = new Set<string>();
  if (env.CLIENT_ORIGIN) {
    for (const origin of env.CLIENT_ORIGIN.split(',')) {
      const trimmed = origin.trim();
      if (trimmed) origins.add(trimmed);
    }
  }
  const publicUrl = (env.PUBLIC_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
  origins.add(publicUrl);

  return {
    env: env.NODE_ENV ?? 'development',
    port: Number.isInteger(port) && port > 0 ? port : 4000,
    dbPath,
    // Production → DATABASE_URL (PostgreSQL); dev/tests → local file (SQLite).
    dbUrl: databaseUrl || dbPath,
    databaseUrl,
    clientOrigins: [...origins],
    adminPassword: env.ADMIN_PASSWORD ?? 'webwaale-dev',
    authSecret: env.AUTH_SECRET ?? 'dev-secret-change-me',
    clientDist: env.CLIENT_DIST
      ? path.resolve(env.CLIENT_DIST)
      : path.resolve(serverRoot, '..', 'client', 'dist'),
    adminEmail: env.ADMIN_EMAIL ?? 'dsouzajovan7@gmail.com',
    email: {
      provider: emailProvider === 'smtp' ? 'smtp' : 'log',
      from: env.EMAIL_FROM ?? env.ADMIN_EMAIL ?? 'WebWaale <no-reply@webwaale.in>',
      smtpHost: env.SMTP_HOST,
      smtpPort: Number.isInteger(smtpPort) && smtpPort > 0 ? smtpPort : 587,
      smtpSecure: env.SMTP_SECURE === 'true',
      smtpUser: env.SMTP_USER,
      smtpPassword: env.SMTP_PASSWORD,
    },
    enquiryRateLimitMax: Number(env.ENQUIRY_RATE_LIMIT_MAX ?? 10),
    loginRateLimitMax: Number(env.LOGIN_RATE_LIMIT_MAX ?? 5),
    rateLimitWindowMs: 10 * 60 * 1000,
    whatsappWebhookSecret: env.WHATSAPP_WEBHOOK_SECRET ?? '',
    whatsappVerifyToken: env.WHATSAPP_VERIFY_TOKEN ?? '',
    publicUrl,
    automationMode:
      env.AUTOMATION_MODE === 'approval' || env.AUTOMATION_MODE === 'automated' ? env.AUTOMATION_MODE : 'draft',
    emailWebhookSecret: env.EMAIL_WEBHOOK_SECRET ?? '',
    onboardingTokenTtlDays: intEnv(env, 'ONBOARDING_TOKEN_TTL_DAYS', 30),
    onboardingNotifyEmail: env.ONBOARDING_NOTIFY_EMAIL ?? 'jovandsouza5@gmail.com',
    uploadsProvider: supabaseUrl && supabaseServiceRoleKey ? 'supabase' : 'disk',
    supabase: {
      url: supabaseUrl,
      anonKey: env.SUPABASE_ANON_KEY ?? '',
      serviceRoleKey: supabaseServiceRoleKey,
      storageBucket,
    },
    uploadsDir: env.UPLOADS_DIR
      ? path.resolve(env.UPLOADS_DIR)
      : path.join(serverRoot, 'data', 'uploads'),
    maxUploadBytes: intEnv(env, 'MAX_UPLOAD_BYTES', 5 * 1024 * 1024),
    maxAssetsPerForm: intEnv(env, 'MAX_ASSETS_PER_FORM', 12),
    onboardingRateLimitMax: intEnv(env, 'ONBOARDING_RATE_LIMIT_MAX', 40),
  };
}
