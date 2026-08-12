import { Router } from 'express';
import { isDbHealthy } from '../db.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  const dbOk = isDbHealthy();
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? 'ok' : 'degraded',
    service: 'webwaale-api',
    database: dbOk ? 'connected' : 'unavailable',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});
