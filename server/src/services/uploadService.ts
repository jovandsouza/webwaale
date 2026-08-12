import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../config.js';

/**
 * Secure client asset uploads.
 *
 * File extensions are NEVER trusted: the real type is detected from magic
 * bytes (signatures) in the file content. Anything that is not a known,
 * safe image/PDF type is rejected outright. Files are stored under a random
 * UUID name in a per-form namespace — the client-supplied filename only
 * lives in the database for display, and is sanitized first.
 *
 * SVG is treated specially: it is valid input but is always served as a
 * download (never inline), and scripts/event handlers make it rejected.
 *
 * Storage is abstracted behind UploadStore:
 *  - a local filesystem store for development/tests, and
 *  - Supabase Storage (a PRIVATE bucket) for production, where the host's
 *    filesystem may be ephemeral (e.g. Render free tier).
 *
 * SECURITY MODEL: the Supabase client here is created with the service-role
 * key, which bypasses Storage RLS. It lives ONLY in the server process and
 * is NEVER sent to the browser. Every read/write still goes through the
 * application's own authorization first (the onboarding secure token for
 * public routes, the admin session for admin routes), so a customer can only
 * ever reach their own form's objects. The bucket itself is private — no
 * public policies exist, and file downloads are proxied through the API
 * (or, where convenient, short-lived signed URLs).
 */

export type DetectedUpload =
  | { kind: 'png' | 'jpeg' | 'webp' | 'gif' | 'pdf'; mime: string; ext: string; inline: true }
  | { kind: 'svg'; mime: string; ext: string; inline: false };

export class UploadError extends Error {}

const MAX_SNIPPET = 4096;

function hasBuffer(buffer: Buffer, needle: Buffer, start: number): boolean {
  if (start + needle.length > buffer.length) return false;
  return buffer.subarray(start, start + needle.length).equals(needle);
}

/** Detects the real file type from magic bytes. Throws UploadError when unknown. */
export function detectUpload(buffer: Buffer): DetectedUpload {
  if (buffer.length < 12) throw new UploadError('File is too small to be a valid image or PDF.');

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (hasBuffer(buffer, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 0)) {
    return { kind: 'png', mime: 'image/png', ext: 'png', inline: true };
  }
  // JPEG: FF D8 FF
  if (hasBuffer(buffer, Buffer.from([0xff, 0xd8, 0xff]), 0)) {
    return { kind: 'jpeg', mime: 'image/jpeg', ext: 'jpg', inline: true };
  }
  // GIF: "GIF87a" / "GIF89a"
  if (hasBuffer(buffer, Buffer.from('GIF8'), 0)) {
    return { kind: 'gif', mime: 'image/gif', ext: 'gif', inline: true };
  }
  // WEBP: "RIFF" + size + "WEBP"
  if (hasBuffer(buffer, Buffer.from('RIFF'), 0) && hasBuffer(buffer, Buffer.from('WEBP'), 8)) {
    return { kind: 'webp', mime: 'image/webp', ext: 'webp', inline: true };
  }
  // PDF: %PDF-
  if (hasBuffer(buffer, Buffer.from('%PDF-'), 0)) {
    return { kind: 'pdf', mime: 'application/pdf', ext: 'pdf', inline: true };
  }
  // SVG: text starting with optional BOM/whitespace then "<" (case-insensitive).
  const head = buffer.subarray(0, MAX_SNIPPET).toString('utf8');
  const trimmed = head.replace(/^\uFEFF?\s*/, '').toLowerCase();
  if (trimmed.startsWith('<') && trimmed.includes('<svg')) {
    if (looksLikeExecutableSvg(trimmed)) {
      throw new UploadError('This SVG contains scripts or external resources and cannot be accepted.');
    }
    return { kind: 'svg', mime: 'image/svg+xml', ext: 'svg', inline: false };
  }

  throw new UploadError('Unsupported file type. Please upload a PNG, JPG, WEBP, GIF, PDF or a safe SVG.');
}

/**
 * Rejects SVGs that could execute or exfiltrate data when opened:
 * scripts, event handler attributes, foreignObject, external refs and
 * doctype/entity abuse (XXE).
 */
function looksLikeExecutableSvg(content: string): boolean {
  const banned = [
    '<script',
    'onload=',
    'onerror=',
    'onclick=',
    'onmouse',
    'onfocus',
    'onblur',
    'onchange',
    'onkey',
    'onpointer',
    'ontouch',
    'foreignobject',
    'xlink:href',
    'href="http',
    "href='http",
    'href="//',
    "href='//",
    '<!doctype',
    '<!entity',
    '<?xml-stylesheet',
    'javascript:',
    'data:text/html',
  ];
  return banned.some((needle) => content.includes(needle));
}

/** Sanitizes the original client filename into a safe display string. */
export function sanitizeOriginalName(raw: string): string {
  // Take only the basename (Windows + POSIX separators), strip control
  // characters, and cap the length. No path component survives.
  const basename = raw.split(/[\\/]/).pop() ?? 'file';
  const cleaned = basename.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 150);
  return cleaned || 'file';
}

export interface StoredUpload {
  storedName: string;
  originalName: string;
  mime: string;
  size: number;
  inline: boolean;
}

// --- Storage abstraction ---------------------------------------------------

export interface UploadStore {
  put(formId: number, storedName: string, buffer: Buffer, contentType: string): Promise<void>;
  get(formId: number, storedName: string): Promise<Buffer>;
  delete(formId: number, storedName: string): Promise<void>;
  /** Optional short-lived signed URL (Supabase Storage only). */
  signedUrl?(formId: number, storedName: string, expiresInSeconds?: number): Promise<string>;
}

/** Local filesystem store (development + tests). */
function createDiskStore(uploadsDir: string): UploadStore {
  const filePath = (formId: number, storedName: string): string =>
    path.join(uploadsDir, String(formId), path.basename(storedName));
  return {
    async put(formId, storedName, buffer) {
      const dir = path.join(uploadsDir, String(formId));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(filePath(formId, storedName), buffer, { flag: 'wx' });
    },
    async get(formId, storedName) {
      return fs.readFileSync(filePath(formId, storedName));
    },
    async delete(formId, storedName) {
      await fs.promises.rm(filePath(formId, storedName), { force: true });
    },
  };
}

/**
 * Object key layout inside the private bucket:
 *   onboarding/<formId>/<randomUuid>.<safeExt>
 *
 * `<formId>` is the app-level namespace (each onboarding form = one
 * customer). Storage access is never direct from the browser — the app
 * authorizes every request by the onboarding token (customer) or admin
 * session before touching this store, so one customer can never reach
 * another customer's objects even though the keys are sequential.
 */
function objectKey(formId: number, storedName: string): string {
  return `onboarding/${formId}/${storedName}`;
}

/** Supabase Storage store (production — persistent, survives host restarts). */
function createSupabaseStore(config: AppConfig): UploadStore {
  const { url, serviceRoleKey, storageBucket } = config.supabase;
  const client: SupabaseClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Memoized: ensure the bucket exists once per process (idempotent). The
  // bucket is created private with the same MIME/size limits as the app. RLS
  // still comes from supabase/schema.sql — this only prevents missing-bucket
  // upload failures if that script was not run yet.
  let bucketReady: Promise<void> | null = null;
  const ensureBucket = (): Promise<void> => {
    if (!bucketReady) {
      bucketReady = (async () => {
        const { data: existing } = await client.storage.getBucket(storageBucket);
        if (existing) return;
        const { error } = await client.storage.createBucket(storageBucket, {
          public: false,
          fileSizeLimit: 5 * 1024 * 1024,
          allowedMimeTypes: [
            'image/png',
            'image/jpeg',
            'image/webp',
            'image/gif',
            'image/svg+xml',
            'application/pdf',
          ],
        });
        if (error) {
          bucketReady = null; // allow retry on next upload
          throw new Error('Storage bucket setup failed: ' + error.message);
        }
      })();
    }
    return bucketReady;
  };

  return {
    async put(formId, storedName, buffer, contentType) {
      await ensureBucket();
      const { error } = await client.storage
        .from(storageBucket)
        .upload(objectKey(formId, storedName), buffer, {
          contentType,
          cacheControl: 'private, max-age=300',
          upsert: false,
        });
      if (error) throw new Error(`Storage upload failed: ${error.message}`);
    },
    async get(formId, storedName) {
      const { data, error } = await client.storage
        .from(storageBucket)
        .download(objectKey(formId, storedName));
      if (error || !data) throw new Error(`Storage object missing: ${error?.message ?? 'not found'}`);
      return Buffer.from(await data.arrayBuffer());
    },
    async delete(formId, storedName) {
      const { error } = await client.storage
        .from(storageBucket)
        .remove([objectKey(formId, storedName)]);
      if (error) throw new Error(`Storage delete failed: ${error.message}`);
    },
    async signedUrl(formId, storedName, expiresInSeconds = 900) {
      const { data, error } = await client.storage
        .from(storageBucket)
        .createSignedUrl(objectKey(formId, storedName), expiresInSeconds);
      if (error || !data) throw new Error(`Signed URL failed: ${error?.message ?? 'no data'}`);
      return data.signedUrl;
    },
  };
}

/** Picks the right store for the active config (Supabase in production, disk otherwise). */
export function createUploadStore(config: AppConfig): UploadStore {
  return config.uploadsProvider === 'supabase' && config.supabase.url && config.supabase.serviceRoleKey
    ? createSupabaseStore(config)
    : createDiskStore(config.uploadsDir);
}

/**
 * Validates content and writes it into the store under a random name inside
 * the form's namespace. Returns metadata for the database row.
 */
export async function storeUpload(
  store: UploadStore,
  formId: number,
  buffer: Buffer,
  originalName: string,
): Promise<StoredUpload> {
  const detected = detectUpload(buffer);
  const storedName = `${crypto.randomUUID()}.${detected.ext}`;
  await store.put(formId, storedName, buffer, detected.mime);
  return {
    storedName,
    originalName: sanitizeOriginalName(originalName),
    mime: detected.mime,
    size: buffer.length,
    inline: detected.inline,
  };
}

export interface ServeAssetInfo {
  inline: boolean;
  mime: string;
}

/** Determines how a stored asset should be served (inline vs download). */
export function servingPolicy(storedName: string, mime: string): ServeAssetInfo {
  const ext = path.extname(storedName).toLowerCase();
  const inline = !['.svg', '.pdf'].includes(ext) && (mime.startsWith('image/') || mime === 'application/pdf');
  return { inline, mime };
}
