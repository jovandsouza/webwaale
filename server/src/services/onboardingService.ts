import crypto from 'node:crypto';
import { getDb, type SQLInputValue } from '../db.js';
import {
  ONBOARDING_PACKAGES,
  ONBOARDING_STATUSES,
  type OnboardingAnswers,
  type OnboardingStatus,
  type AssetKind,
  sanitizeOnboardingAnswers,
} from '../validation/onboardingValidation.js';
import type { EnquiryRow } from './enquiryService.js';

/**
 * Client onboarding data layer + secure link tokens.
 *
 * Token security model:
 *  - A form's link is a 256-bit random token (base64url), e.g.
 *    `https://webwaale.in/onboarding/AbCdEfGhIjKlMnOpQrStUvWxYz...`
 *  - The database stores only:
 *      * SHA-256 hash (for exact token lookups), and
 *      * an AES-256-GCM ciphertext of the token, keyed by AUTH_SECRET, so the
 *        invite can be re-sent later. The raw token never lives in the DB.
 *  - The raw token is returned to the admin when the form is created and
 *    exists only in memory otherwise.
 *  - Tokens are not guessable, support expiry and can be revoked.
 *  - Every request authenticated only by the token is scoped to that single
 *    form (no IDOR surface: the token IS the authorization).
 */

export interface OnboardingFormRow {
  id: number;
  lead_id: number;
  token_hash: string;
  token_prefix: string;
  token_cipher: string;
  status: OnboardingStatus | 'revoked';
  package: string;
  answers_json: string;
  expires_at: string | null;
  revoked_at: string | null;
  sent_at: string | null;
  opened_at: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OnboardingAssetRow {
  id: number;
  form_id: number;
  kind: AssetKind;
  original_name: string;
  stored_name: string;
  mime: string;
  size: number;
  created_at: string;
}

export interface OnboardingFormView {
  id: number;
  lead_id: number;
  token_prefix: string;
  status: OnboardingFormRow['status'];
  package: string;
  expires_at: string | null;
  revoked_at: string | null;
  sent_at: string | null;
  opened_at: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
  answers: OnboardingAnswers;
}

const FORM_COLUMNS =
  'id, lead_id, token_hash, token_prefix, token_cipher, status, package, answers_json, expires_at, revoked_at, sent_at, opened_at, submitted_at, created_at, updated_at';

/** 256-bit random token in URL-safe base64. ~43 chars. */
export function generateToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function tokenKey(authSecret: string): Buffer {
  return crypto.createHash('sha256').update(authSecret).digest();
}

/**
 * Encrypts a token so it can be stored safely and recovered later. Returns
 * "iv:tag:ciphertext" (base64url). AES-256-GCM gives authenticated encryption
 * so a tampered ciphertext fails to decrypt.
 */
export function encryptToken(token: string, authSecret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', tokenKey(authSecret), iv);
  const enc = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}:${tag.toString('base64url')}:${enc.toString('base64url')}`;
}

/** Decrypts a stored token ciphertext. Returns null on any failure. */
export function decryptToken(cipherText: string, authSecret: string): string | null {
  try {
    const [ivB64, tagB64, dataB64] = cipherText.split(':');
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      tokenKey(authSecret),
      Buffer.from(ivB64, 'base64url'),
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const plain = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

function parseAnswers(json: string): OnboardingAnswers {
  try {
    const parsed = sanitizeOnboardingAnswers(JSON.parse(json));
    return parsed ?? (sanitizeOnboardingAnswers({}) as OnboardingAnswers);
  } catch {
    return sanitizeOnboardingAnswers({}) as OnboardingAnswers;
  }
}

function rowToView(row: OnboardingFormRow): OnboardingFormView {
  const { token_hash: _tokenHash, token_cipher: _tokenCipher, answers_json, ...rest } = row;
  void _tokenHash;
  void _tokenCipher;
  return { ...rest, answers: parseAnswers(answers_json) };
}

export interface CreateOnboardingFormOptions {
  package?: string;
  /** TTL in days. 0 disables expiry. */
  ttlDays?: number;
}

export interface CreatedOnboardingForm {
  form: OnboardingFormRow;
  /** The raw token — the ONLY plaintext copy. Show it to the admin once. */
  token: string;
  /** Full public link built from the configured publicUrl. */
  link: string;
}

/**
 * Creates an onboarding form for a lead and returns the only plaintext copy
 * of the raw token + the full public link. Throws (code 'FORM_EXISTS') when
 * the lead already has a form.
 */
export async function createOnboardingForm(
  leadId: number,
  options: CreateOnboardingFormOptions,
  publicUrl: string,
  authSecret: string,
): Promise<CreatedOnboardingForm> {
  const db = getDb();
  const existing = await getFormByLeadId(leadId);
  if (existing) {
    const err = new Error('This lead already has an onboarding form.') as Error & { code?: string };
    err.code = 'FORM_EXISTS';
    throw err;
  }
  const token = generateToken();
  const tokenHash = hashToken(token);
  const pkg = options.package && (ONBOARDING_PACKAGES as readonly string[]).includes(options.package)
    ? options.package
    : '';
  const ttlDays = typeof options.ttlDays === 'number' && Number.isFinite(options.ttlDays) ? options.ttlDays : 0;
  const expiresAt =
    ttlDays > 0 ? new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString() : null;

  const result = await db.run(
    `INSERT INTO onboarding_forms (lead_id, token_hash, token_prefix, token_cipher, status, package, answers_json, expires_at)
     VALUES (?, ?, ?, ?, 'not_sent', ?, '{}', ?) RETURNING id`,
    leadId,
    tokenHash,
    token.slice(0, 8),
    encryptToken(token, authSecret),
    pkg,
    expiresAt,
  );
  const form = await getFormById(Number(result.lastInsertRowid));
  if (!form) throw new Error('Failed to read back the created onboarding form.');
  return { form, token, link: `${publicUrl.replace(/\/+$/, '')}/onboarding/${token}` };
}

export async function getFormById(id: number): Promise<OnboardingFormRow | null> {
  const row = await getDb().get<OnboardingFormRow>(`SELECT ${FORM_COLUMNS} FROM onboarding_forms WHERE id = ?`, id);
  return row ?? null;
}

export async function getFormByToken(token: string): Promise<OnboardingFormRow | null> {
  const row = await getDb().get<OnboardingFormRow>(
    `SELECT ${FORM_COLUMNS} FROM onboarding_forms WHERE token_hash = ?`,
    hashToken(token),
  );
  return row ?? null;
}

export async function getFormByLeadId(leadId: number): Promise<OnboardingFormView | null> {
  const row = await getDb().get<OnboardingFormRow>(
    `SELECT ${FORM_COLUMNS} FROM onboarding_forms WHERE lead_id = ? ORDER BY id DESC LIMIT 1`,
    leadId,
  );
  return row ? rowToView(row) : null;
}

export interface ListFormsOptions {
  leadIds?: number[];
  status?: OnboardingStatus | 'all';
}

/** Lists forms (without the answers blob) for admin tables. */
export async function listForms(options: ListFormsOptions = {}): Promise<OnboardingFormView[]> {
  const db = getDb();
  const where: string[] = [];
  const params: SQLInputValue[] = [];
  if (options.leadIds && options.leadIds.length > 0) {
    where.push(`lead_id IN (${options.leadIds.map(() => '?').join(', ')})`);
    params.push(...options.leadIds);
  }
  if (options.status && options.status !== 'all') {
    where.push('status = ?');
    params.push(options.status);
  }
  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = await db.all<OnboardingFormRow>(
    `SELECT ${FORM_COLUMNS} FROM onboarding_forms ${whereSql} ORDER BY created_at DESC, id DESC`,
    ...params,
  );
  return rows.map(rowToView);
}

/** True when the token is still usable (not revoked and not expired). */
export function tokenIsValid(form: OnboardingFormRow, now = Date.now()): boolean {
  if (form.revoked_at) return false;
  if (form.expires_at) {
    const expires = new Date(form.expires_at).getTime();
    if (Number.isFinite(expires) && expires <= now) return false;
  }
  return true;
}

/** Recovers the raw token (for re-sending the invite / copying the link). */
export function recoverToken(form: OnboardingFormRow, authSecret: string): string | null {
  return decryptToken(form.token_cipher, authSecret);
}

export interface OnboardingSubmission {
  form: OnboardingFormView;
  lead: EnquiryRow | null;
  assets: OnboardingAssetRow[];
}

/** Full view used by the admin: form, linked lead, assets, parsed answers. */
export async function getSubmission(formId: number): Promise<OnboardingSubmission | null> {
  const form = await getFormById(formId);
  if (!form) return null;
  const lead = await getDb().get<EnquiryRow>('SELECT * FROM enquiries WHERE id = ?', form.lead_id);
  const assets = await getDb().all<OnboardingAssetRow>(
    'SELECT * FROM onboarding_assets WHERE form_id = ? ORDER BY id ASC',
    formId,
  );
  return { form: rowToView(form), lead: lead ?? null, assets };
}

export interface OnboardingFormUpdate {
  status?: OnboardingStatus;
  package?: string;
  expiresAt?: string | null;
}

export async function updateForm(formId: number, update: OnboardingFormUpdate): Promise<OnboardingFormRow | null> {
  const db = getDb();
  const sets: string[] = [];
  const params: SQLInputValue[] = [];
  if (update.status !== undefined && (ONBOARDING_STATUSES as readonly string[]).includes(update.status)) {
    sets.push('status = ?');
    params.push(update.status);
    if (update.status === 'submitted') {
      sets.push("submitted_at = COALESCE(submitted_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))");
    }
    if (update.status === 'sent') {
      sets.push("sent_at = COALESCE(sent_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))");
    }
  }
  if (update.package !== undefined) {
    const pkg = update.package && (ONBOARDING_PACKAGES as readonly string[]).includes(update.package) ? update.package : '';
    sets.push('package = ?');
    params.push(pkg);
  }
  if (update.expiresAt !== undefined) {
    sets.push('expires_at = ?');
    params.push(update.expiresAt);
  }
  if (sets.length === 0) return getFormById(formId);
  sets.push("updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')");
  const result = await db.run(`UPDATE onboarding_forms SET ${sets.join(', ')} WHERE id = ?`, ...params, formId);
  if (result.changes === 0) return null;
  return getFormById(formId);
}

export async function revokeForm(formId: number): Promise<OnboardingFormRow | null> {
  const db = getDb();
  const result = await db.run(
    `UPDATE onboarding_forms
     SET status = 'revoked', revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
    formId,
  );
  if (result.changes === 0) return null;
  return getFormById(formId);
}

/**
 * Persists autosaved/submitted answers. Returns the fresh parsed answers, or
 * null when the payload could not be sanitized.
 */
export async function saveAnswers(
  formId: number,
  input: unknown,
  { markInProgress }: { markInProgress: boolean },
): Promise<OnboardingAnswers | null> {
  const sanitized = sanitizeOnboardingAnswers(input);
  if (!sanitized) return null;
  const db = getDb();
  const form = await getFormById(formId);
  if (!form) return null;

  const pkg = sanitized.package || form.package;
  const status =
    markInProgress && (form.status === 'not_sent' || form.status === 'sent' || form.status === 'opened')
      ? 'in_progress'
      : form.status;
  await db.run(
    `UPDATE onboarding_forms
     SET answers_json = ?, package = ?, status = ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
    JSON.stringify(sanitized),
    pkg,
    status,
    formId,
  );
  return sanitized;
}

export async function markOpened(formId: number): Promise<void> {
  await getDb().run(
    `UPDATE onboarding_forms
     SET opened_at = COALESCE(opened_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
         status = CASE WHEN status IN ('not_sent', 'sent') THEN 'opened' ELSE status END,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
    formId,
  );
}

/**
 * Marks a form submitted. Returns true only when this call actually flipped
 * the status — guards the double-submit race so the notification fires once.
 */
export async function markSubmitted(formId: number): Promise<boolean> {
  const result = await getDb().run(
    `UPDATE onboarding_forms
     SET status = 'submitted', submitted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ? AND status != 'submitted'`,
    formId,
  );
  return result.changes > 0;
}

// --- Assets ----------------------------------------------------------------

export async function listAssets(formId: number): Promise<OnboardingAssetRow[]> {
  return getDb().all<OnboardingAssetRow>(
    'SELECT * FROM onboarding_assets WHERE form_id = ? ORDER BY id ASC',
    formId,
  );
}

export async function countAssets(formId: number): Promise<number> {
  const row = await getDb().get<{ c: number }>(
    'SELECT COUNT(*) AS c FROM onboarding_assets WHERE form_id = ?',
    formId,
  );
  return row?.c ?? 0;
}

export interface NewAsset {
  kind: AssetKind;
  originalName: string;
  storedName: string;
  mime: string;
  size: number;
}

export async function addAsset(formId: number, asset: NewAsset): Promise<OnboardingAssetRow> {
  const db = getDb();
  const result = await db.run(
    `INSERT INTO onboarding_assets (form_id, kind, original_name, stored_name, mime, size)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    formId,
    asset.kind,
    asset.originalName,
    asset.storedName,
    asset.mime,
    asset.size,
  );
  const row = await db.get<OnboardingAssetRow>('SELECT * FROM onboarding_assets WHERE id = ?', Number(result.lastInsertRowid));
  if (!row) throw new Error('Failed to read back the created asset.');
  return row;
}

/**
 * Removes an asset row (scoped to the form). The caller is responsible for
 * deleting the stored bytes via the UploadStore. Returns the deleted row.
 */
export async function deleteAsset(formId: number, assetId: number): Promise<OnboardingAssetRow | null> {
  const db = getDb();
  const row = await db.get<OnboardingAssetRow>(
    'SELECT * FROM onboarding_assets WHERE id = ? AND form_id = ?',
    assetId,
    formId,
  );
  if (!row) return null;
  await db.run('DELETE FROM onboarding_assets WHERE id = ?', assetId);
  return row;
}
