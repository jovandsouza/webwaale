import { Router } from 'express';
import { isDbHealthy } from '../db.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

export const healthRouter = Router();

healthRouter.get('/health', asyncHandler(async (_req, res) => {
  const dbOk = await isDbHealthy();
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? 'ok' : 'degraded',
    service: 'webwaale-api',
    database: dbOk ? 'connected' : 'unavailable',
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
}));
