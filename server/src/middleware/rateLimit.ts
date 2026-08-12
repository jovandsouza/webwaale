import type { NextFunction, Request, Response } from 'express';

interface Bucket {
  count: number;
  resetAt: number;
}

// Each limiter instance owns its own bucket map so independently-configured
// limiter instances (e.g. different apps in tests) never interfere.
const registries: Map<string, Bucket>[] = [];

/** Clears all rate-limit state. Exposed for tests. */
export function resetRateLimitBuckets(): void {
  for (const buckets of registries) buckets.clear();
}

/** Periodically drop expired buckets so the maps cannot grow unbounded. */
const CLEANUP_MS = 15 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const buckets of registries) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }
}, CLEANUP_MS).unref();

/**
 * Fixed-window rate limiter keyed by client IP. Kept deliberately simple for
 * a single-process MVP (in-memory, no external store). Returns 429 with a
 * JSON body when the limit is exceeded.
 */
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, Bucket>();
  registries.push(buckets);

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip ?? 'unknown';
    const now = Date.now();
    const bucket = buckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      res
        .status(429)
        .json({ error: 'Too many requests. Please wait a few minutes and try again.' });
      return;
    }
    next();
  };
}
