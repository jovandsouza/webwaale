import type { NextFunction, Request, Response } from 'express';

/** 404 for unknown API routes — always JSON, never HTML. */
export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({ error: 'Not found.' });
}

/**
 * Central error handler. Converts body-parser failures (malformed JSON,
 * oversized payloads) into clean JSON and hides internal details from clients.
 * Must be registered last, with all four parameters for Express 4.
 */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const status = (err as { status?: number } | null)?.status;
  const type = (err as { type?: string } | null)?.type;

  if (type === 'entity.too.large') {
    res.status(413).json({ error: 'Request body is too large.' });
    return;
  }
  if (err instanceof SyntaxError && status === 400) {
    res.status(400).json({ error: 'Request body is not valid JSON.' });
    return;
  }

  const detail = err instanceof Error ? err.stack ?? err.message : String(err);
  console.error('[server] unhandled error:', detail);
  res.status(500).json({ error: 'An unexpected error occurred. Please try again later.' });
}
