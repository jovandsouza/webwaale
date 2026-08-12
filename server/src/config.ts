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
   * tests; kept for logging/backup tooling).
   */
  dbPath: string;
  /**
   * Connection URL for the database driver: a local `file:` URL in dev/tests,
   * or a hosted `libsql://` Turso URL in production. This is what initDb uses.
   */
  dbUrl: string;
  /** Turso auth token — required only when dbUrl is a remote libsql:// URL. */
  tursoAuthToken: string;
  /** Allowed browser origins for CORS. */
  clientOrigins: string[];
  /** Dev-only admin password. Never commit a real one. */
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
  /**
   * Shared secret used to verify Meta WhatsApp webhook signatures.
   * Empty string = WhatsApp integration not configured (webhook returns 501).
   */
  whatsappWebhookSecret: string;
  /** Token Meta sends back during webhook URL verification (hub.verify_token). */
  whatsappVerifyToken: string;
  /** Public site URL, used in email links and future absolute URLs. */
  publicUrl: string;
  /**
   * AI reply automation mode: 'draft' (default), 'approval' or 'automated'.
   * Only 'draft' is safe to run unattended — see aiService.ts. Inbound
   * messages automatically get a draft in draft/approval modes; sending a
   * reply always requires an explicit human action on this MVP.
   */
  automationMode: 'draft' | 'approval' | 'automated';
  /** Shared secret that signs inbound email webhooks (empty = disabled). */
  emailWebhookSecret: string;
  // --- Client onboarding system ------------------------------------------
  /**
   * How long a private onboarding link stays valid after creation, in days.
   * After this the token is refused (the admin can create a fresh form or
   * extend the expiry). 0 disables expiry entirely.
   */
  onboardingTokenTtlDays: number;
  /**
   * Where completed onboarding requirements are notified. Defaults to the
   * dedicated onboarding inbox required by the business workflow.
   */
  onboardingNotifyEmail: string;
  /**
   * Where client-uploaded assets are stored: 'disk' (local filesystem — dev/
   * tests) or 'r2' (Cloudflare R2 object storage — production on ephemeral
   * hosts like Render free).
   */
  uploadsProvider: 'disk' | 'r2';
  /** Cloudflare R2 credentials (only used when uploadsProvider is 'r2'). */
  r2: {
    accountId: string;
    accessKeyId: string;
    secretAccessKey: string;
    bucket: string;
  };
  /** Absolute path where disk-backed uploads are stored (dev/tests). */
  uploadsDir: string;
  /** Max size of a single uploaded asset, in bytes. */
  maxUploadBytes: number;
  /** Max number of assets a single onboarding form may hold (logo + others). */
  maxAssetsPerForm: number;
  /** Max onboarding autosave/upload requests per IP per window before 429. */
  onboardingRateLimitMax: number;
}

const DEV_ADMIN_PASSWORD = 'webwaale-dev';
const DEV_AUTH_SECRET = 'dev-secret-change-me';

/**
 * Fail-fast guard: in production the known development defaults for the admin
 * password and session secret are never acceptable. Refuse to start rather
 * than run with a publicly-known credential. Tests run with NODE_ENV=test and
 * explicit values, so this only affects real deployments.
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

  const r2AccountId = env.R2_ACCOUNT_ID ?? '';
  const r2AccessKeyId = env.R2_ACCESS_KEY_ID ?? '';
  const r2SecretAccessKey = env.R2_SECRET_ACCESS_KEY ?? '';
  const r2Bucket = env.R2_BUCKET ?? '';

  return {
    env: env.NODE_ENV ?? 'development',
    port: Number.isInteger(port) && port > 0 ? port : 4000,
    dbPath,
    dbUrl: env.TURSO_URL ?? dbPath,
    tursoAuthToken: env.TURSO_AUTH_TOKEN ?? '',
    clientOrigins: (env.CLIENT_ORIGIN ?? 'http://localhost:5173')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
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
    publicUrl: (env.PUBLIC_URL ?? 'http://localhost:4000').replace(/\/+$/, ''),
    automationMode:
      env.AUTOMATION_MODE === 'approval' || env.AUTOMATION_MODE === 'automated' ? env.AUTOMATION_MODE : 'draft',
    emailWebhookSecret: env.EMAIL_WEBHOOK_SECRET ?? '',
    onboardingTokenTtlDays: intEnv(env, 'ONBOARDING_TOKEN_TTL_DAYS', 30),
    onboardingNotifyEmail: env.ONBOARDING_NOTIFY_EMAIL ?? 'jovandsouza5@gmail.com',
    uploadsProvider:
      r2AccountId && r2AccessKeyId && r2SecretAccessKey && r2Bucket ? 'r2' : 'disk',
    r2: {
      accountId: r2AccountId,
      accessKeyId: r2AccessKeyId,
      secretAccessKey: r2SecretAccessKey,
      bucket: r2Bucket,
    },
    uploadsDir: env.UPLOADS_DIR
      ? path.resolve(env.UPLOADS_DIR)
      : path.join(serverRoot, 'data', 'uploads'),
    maxUploadBytes: intEnv(env, 'MAX_UPLOAD_BYTES', 5 * 1024 * 1024),
    maxAssetsPerForm: intEnv(env, 'MAX_ASSETS_PER_FORM', 12),
    onboardingRateLimitMax: intEnv(env, 'ONBOARDING_RATE_LIMIT_MAX', 40),
  };
}
