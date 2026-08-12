import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { loadConfig } from '../config.js';

/**
 * Development-MVP admin authentication.
 *
 * The admin area is protected by a single shared password stored in the
 * ADMIN_PASSWORD environment variable. On a successful login we issue an
 * HMAC-signed, expiring cookie (HttpOnly, SameSite=Lax) — no password is ever
 * stored in the database. Login attempts are rate-limited per IP.
 *
 * IMPORTANT: this is intentionally simple for local benchmarking. Before any
 * public deployment, replace with a real authentication provider, per-user
 * accounts, and HTTPS-only cookies.
 */

export const COOKIE_NAME = 'webwaale_admin';
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function getCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export interface AdminSession {
  sign: (payload: string) => string;
  createSessionToken: () => string;
  sessionIsValid: (token: string | undefined) => boolean;
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
}

/** Builds the session primitives bound to a config's auth secret. */
export function createAdminSession(config: ReturnType<typeof loadConfig>): AdminSession {
  const sign = (payload: string): string =>
    crypto.createHmac('sha256', config.authSecret).update(payload).digest('hex');

  const createSessionToken = (): string => {
    // jti makes each issued token unique (defence-in-depth; the HMAC already
    // prevents forgery and the expiry bounds replay windows).
    const payload = JSON.stringify({
      sub: 'admin',
      jti: crypto.randomBytes(16).toString('base64url'),
      exp: Date.now() + SESSION_TTL_MS,
    });
    return `${Buffer.from(payload).toString('base64url')}.${sign(payload)}`;
  };

  const sessionIsValid = (token: string | undefined): boolean => {
    if (!token) return false;
    const dot = token.lastIndexOf('.');
    if (dot <= 0 || dot === token.length - 1) return false;
    const encoded = token.slice(0, dot);
    const provided = token.slice(dot + 1);
    let payload: string;
    try {
      payload = Buffer.from(encoded, 'base64url').toString('utf8');
    } catch {
      return false;
    }
    if (!safeEqual(sign(payload), provided)) return false;
    try {
      const parsed = JSON.parse(payload) as { exp?: unknown };
      return typeof parsed.exp === 'number' && parsed.exp > Date.now();
    } catch {
      return false;
    }
  };

  const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    if (!sessionIsValid(getCookie(req, COOKIE_NAME))) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    next();
  };

  return { sign, createSessionToken, sessionIsValid, requireAuth };
}
