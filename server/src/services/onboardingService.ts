import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SQLInputValue } from 'node:sqlite';
import { getDb } from '../db.js';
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
export function createOnboardingForm(
  leadId: number,
  options: CreateOnboardingFormOptions,
  publicUrl: string,
  authSecret: string,
): CreatedOnboardingForm {
  const db = getDb();
  const existing = getFormByLeadId(leadId);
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

  const result = db
    .prepare(
      `INSERT INTO onboarding_forms (lead_id, token_hash, token_prefix, token_cipher, status, package, answers_json, expires_at)
       VALUES (?, ?, ?, ?, 'not_sent', ?, '{}', ?)`,
    )
    .run(
      leadId,
      tokenHash,
      token.slice(0, 8),
      encryptToken(token, authSecret),
      pkg,
      expiresAt,
    );
  const form = getFormById(Number(result.lastInsertRowid));
  if (!form) throw new Error('Failed to read back the created onboarding form.');
  return { form, token, link: `${publicUrl.replace(/\/+$/, '')}/onboarding/${token}` };
}

export function getFormById(id: number): OnboardingFormRow | null {
  const row = getDb().prepare(`SELECT ${FORM_COLUMNS} FROM onboarding_forms WHERE id = ?`).get(id);
  return (row as unknown as OnboardingFormRow | undefined) ?? null;
}

export function getFormByToken(token: string): OnboardingFormRow | null {
  const row = getDb()
    .prepare(`SELECT ${FORM_COLUMNS} FROM onboarding_forms WHERE token_hash = ?`)
    .get(hashToken(token));
  return (row as unknown as OnboardingFormRow | undefined) ?? null;
}

export function getFormByLeadId(leadId: number): OnboardingFormView | null {
  const row = getDb()
    .prepare(`SELECT ${FORM_COLUMNS} FROM onboarding_forms WHERE lead_id = ? ORDER BY id DESC LIMIT 1`)
    .get(leadId);
  return row ? rowToView(row as unknown as OnboardingFormRow) : null;
}

export interface ListFormsOptions {
  leadIds?: number[];
  status?: OnboardingStatus | 'all';
}

/** Lists forms (without the answers blob) for admin tables. */
export function listForms(options: ListFormsOptions = {}): OnboardingFormView[] {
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
  const rows = db
    .prepare(
      `SELECT ${FORM_COLUMNS} FROM onboarding_forms ${whereSql} ORDER BY created_at DESC, id DESC`,
    )
    .all(...params) as unknown as OnboardingFormRow[];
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
export function getSubmission(formId: number): OnboardingSubmission | null {
  const form = getFormById(formId);
  if (!form) return null;
  const lead = getDb()
    .prepare('SELECT * FROM enquiries WHERE id = ?')
    .get(form.lead_id) as EnquiryRow | undefined;
  const assets = getDb()
    .prepare('SELECT * FROM onboarding_assets WHERE form_id = ? ORDER BY id ASC')
    .all(formId) as unknown as OnboardingAssetRow[];
  return { form: rowToView(form), lead: lead ?? null, assets };
}

export interface OnboardingFormUpdate {
  status?: OnboardingStatus;
  package?: string;
  expiresAt?: string | null;
}

export function updateForm(formId: number, update: OnboardingFormUpdate): OnboardingFormRow | null {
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
  const result = db.prepare(`UPDATE onboarding_forms SET ${sets.join(', ')} WHERE id = ?`).run(...params, formId);
  if (Number(result.changes) === 0) return null;
  return getFormById(formId);
}

export function revokeForm(formId: number): OnboardingFormRow | null {
  const db = getDb();
  const result = db
    .prepare(
      `UPDATE onboarding_forms
       SET status = 'revoked', revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    )
    .run(formId);
  if (Number(result.changes) === 0) return null;
  return getFormById(formId);
}

/**
 * Persists autosaved/submitted answers. Returns the fresh parsed answers, or
 * null when the payload could not be sanitized.
 */
export function saveAnswers(
  formId: number,
  input: unknown,
  { markInProgress }: { markInProgress: boolean },
): OnboardingAnswers | null {
  const sanitized = sanitizeOnboardingAnswers(input);
  if (!sanitized) return null;
  const db = getDb();
  const form = getFormById(formId);
  if (!form) return null;

  const pkg = sanitized.package || form.package;
  const status =
    markInProgress && (form.status === 'not_sent' || form.status === 'sent' || form.status === 'opened')
      ? 'in_progress'
      : form.status;
  db.prepare(
    `UPDATE onboarding_forms
     SET answers_json = ?, package = ?, status = ?,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?`,
  ).run(JSON.stringify(sanitized), pkg, status, formId);
  return sanitized;
}

export function markOpened(formId: number): void {
  getDb()
    .prepare(
      `UPDATE onboarding_forms
       SET opened_at = COALESCE(opened_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
           status = CASE WHEN status IN ('not_sent', 'sent') THEN 'opened' ELSE status END,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    )
    .run(formId);
}

/**
 * Marks a form submitted. Returns true only when this call actually flipped
 * the status — guards the double-submit race so the notification fires once.
 */
export function markSubmitted(formId: number): boolean {
  const result = getDb()
    .prepare(
      `UPDATE onboarding_forms
       SET status = 'submitted', submitted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ? AND status != 'submitted'`,
    )
    .run(formId);
  return Number(result.changes) > 0;
}

// --- Assets ----------------------------------------------------------------

export function listAssets(formId: number): OnboardingAssetRow[] {
  return getDb()
    .prepare('SELECT * FROM onboarding_assets WHERE form_id = ? ORDER BY id ASC')
    .all(formId) as unknown as OnboardingAssetRow[];
}

export function countAssets(formId: number): number {
  return (getDb().prepare('SELECT COUNT(*) AS c FROM onboarding_assets WHERE form_id = ?').get(formId) as { c: number }).c;
}

export interface NewAsset {
  kind: AssetKind;
  originalName: string;
  storedName: string;
  mime: string;
  size: number;
}

export function addAsset(formId: number, asset: NewAsset): OnboardingAssetRow {
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO onboarding_assets (form_id, kind, original_name, stored_name, mime, size)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(formId, asset.kind, asset.originalName, asset.storedName, asset.mime, asset.size);
  const row = db
    .prepare('SELECT * FROM onboarding_assets WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as unknown as OnboardingAssetRow;
  return row;
}

/** Deletes an asset row + its file from disk. Returns the deleted row. */
export function deleteAsset(formId: number, assetId: number, uploadsDir: string): OnboardingAssetRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM onboarding_assets WHERE id = ? AND form_id = ?')
    .get(assetId, formId) as OnboardingAssetRow | undefined;
  if (!row) return null;
  db.prepare('DELETE FROM onboarding_assets WHERE id = ?').run(assetId);
  const filePath = path.join(uploadsDir, String(formId), row.stored_name);
  fs.rm(filePath, { force: true }, () => {
    /* best-effort cleanup */
  });
  return row;
}
