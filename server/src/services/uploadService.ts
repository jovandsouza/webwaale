import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import type { AppConfig } from '../config.js';

/**
 * Secure client asset uploads.
 *
 * File extensions are NEVER trusted: the real type is detected from magic
 * bytes (signatures) in the file content. Anything that is not a known,
 * safe image/PDF type is rejected outright. Files are stored under a random
 * UUID name in a per-form directory — the client-supplied filename only
 * lives in the database for display, and is sanitized first.
 *
 * SVG is treated specially: it is valid input but is always served as a
 * download (never inline), and scripts/event handlers make it rejected.
 *
 * Storage is abstracted behind UploadStore: a local filesystem store for
 * development/tests, and Cloudflare R2 for production (where the host's
 * filesystem may be ephemeral, e.g. Render free tier). The database row
 * always holds the metadata; only the bytes live in the store.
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

/** Cloudflare R2 store (production — persistent, survives host restarts). */
function createR2Store(config: AppConfig): UploadStore {
  const { accountId, accessKeyId, secretAccessKey, bucket } = config.r2;
  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId, secretAccessKey },
  });
  const key = (formId: number, storedName: string): string => `${formId}/${storedName}`;
  return {
    async put(formId, storedName, buffer, contentType) {
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key(formId, storedName), Body: buffer, ContentType: contentType }),
      );
    },
    async get(formId, storedName) {
      const output = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key(formId, storedName) }));
      if (!output.Body) throw new Error('Object body is empty.');
      const chunks: Buffer[] = [];
      for await (const chunk of output.Body as AsyncIterable<Uint8Array>) {
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    },
    async delete(formId, storedName) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key(formId, storedName) }));
    },
  };
}

/** Picks the right store for the active config (R2 in production, disk otherwise). */
export function createUploadStore(config: AppConfig): UploadStore {
  return config.uploadsProvider === 'r2' && config.r2.accountId ? createR2Store(config) : createDiskStore(config.uploadsDir);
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
