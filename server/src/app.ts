import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { loadConfig } from './config.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';
import { createAdminRouter } from './routes/admin.js';
import { createAdminOnboardingRouter } from './routes/adminOnboarding.js';
import { createEnquiriesRouter } from './routes/enquiries.js';
import { createOnboardingRouter } from './routes/onboarding.js';
import { healthRouter } from './routes/health.js';
import { createWebhooksRouter } from './routes/webhooks.js';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

/**
 * Builds the Express application. Kept separate from the server entry point
 * so tests can exercise the full stack with supertest.
 */
export function createApp(config = loadConfig()) {
  const app = express();
  app.disable('x-powered-by');

  // Basic hardening headers (MVP-grade; a reverse proxy/HTTPS handles the rest).
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    // No private onboarding/admin data in caches; client assets and uploaded
    // files set their own, more permissive cache headers.
    if (_req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  });

  app.use(cors({ origin: config.clientOrigins, credentials: true }));

  // The onboarding router mounts BEFORE the global JSON parser because it
  // needs a larger body limit for full questionnaire submissions (its own
  // 300kb parser); everything else keeps the tighter 50kb default.
  app.use('/api/onboarding', createOnboardingRouter(config));

  app.use(
    express.json({
      limit: '50kb',
      // Keep the raw body so webhook signature verification (WhatsApp) can
      // hash the exact bytes Meta sent.
      verify: (req, _res, buf) => {
        (req as unknown as RawBodyRequest).rawBody = buf;
      },
    }),
  );

  // Render health checks can hit either path; register /health before the
  // SPA fallback so it always returns JSON, never index.html.
  app.get('/health', healthRouter);
  app.use('/api', healthRouter);
  app.use('/api', createEnquiriesRouter(config));
  app.use('/api/webhooks', createWebhooksRouter(config));
  app.use('/api/admin', createAdminRouter(config));
  app.use('/api/admin/onboarding', createAdminOnboardingRouter(config));
  app.use('/api', notFoundHandler);

  // Production convenience: if the client has been built, serve it from this
  // single process with an SPA fallback. Unknown API routes are already 404'd
  // above, so this only matches non-/api paths.
  const dist = config.clientDist;
  if (dist && fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(dist, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        service: 'webwaale-api',
        message: 'API is running. The client is served separately in development (npm run dev).',
      });
    });
  }

  app.use(errorHandler);
  return app;
}
