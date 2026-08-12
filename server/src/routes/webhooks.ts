import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import type { AppConfig } from '../config.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { handleInboundWhatsAppMessages, verifyWebhookSignature } from '../services/whatsappService.js';
import { processInboundEmail } from '../services/inboundEmailService.js';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

/** Timing-safe comparison for the email webhook signature. */
function timingSafeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/**
 * Webhook endpoints for future external integrations.
 *
 * WhatsApp Business API (PLANNED — disabled until configured):
 *  - GET  /api/webhooks/whatsapp — Meta URL verification handshake.
 *  - POST /api/webhooks/whatsapp — inbound customer messages.
 *
 * Until WHATSAPP_WEBHOOK_SECRET is set, POST returns 501 and rejects every
 * payload, so an unconfigured app can never be spoofed. The GET verification
 * endpoint is also disabled until WHATSAPP_VERIFY_TOKEN is configured.
 */
export function createWebhooksRouter(config: AppConfig): Router {
  const router = Router();

  router.get('/whatsapp', (req: RawBodyRequest, res: Response) => {
    if (!config.whatsappVerifyToken) {
      res.status(501).json({ error: 'WhatsApp integration is not configured.' });
      return;
    }
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    if (mode === 'subscribe' && token === config.whatsappVerifyToken && typeof challenge === 'string') {
      res.type('text/plain').send(challenge);
      return;
    }
    res.status(403).json({ error: 'Verification failed.' });
  });

  /**
   * POST /api/webhooks/email — inbound customer replies (PLANNED).
   *
   * Disabled (501) until EMAIL_WEBHOOK_SECRET is set. When enabled, the
   * request must carry a `X-WebWaale-Signature` header: an HMAC-SHA256 hex
   * digest of the raw body using the shared secret. Payload shape (provider
   * agnostic): { from, fromName?, subject?, body, externalMessageId? }.
   */
  router.post('/email', asyncHandler(async (req: RawBodyRequest, res: Response) => {
    if (!config.emailWebhookSecret) {
      res.status(501).json({
        error:
          'Inbound email is not configured. Set EMAIL_WEBHOOK_SECRET and connect an inbound email provider (Gmail IMAP, Resend, Postmark or Mailgun).',
      });
      return;
    }

    const signature = req.headers['x-webwaale-signature'];
    const rawBody = req.rawBody;
    if (
      !rawBody ||
      typeof signature !== 'string' ||
      !timingSafeEqual(signature, crypto.createHmac('sha256', config.emailWebhookSecret).update(rawBody).digest('hex'))
    ) {
      res.status(400).json({ error: 'Invalid signature.' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const from = typeof body.from === 'string' ? body.from : '';
    if (!from) {
      res.status(400).json({ error: 'Missing sender address.' });
      return;
    }

    try {
      const result = await processInboundEmail(config, {
        from,
        fromName: typeof body.fromName === 'string' ? body.fromName : undefined,
        subject: typeof body.subject === 'string' ? body.subject : '',
        body: typeof body.body === 'string' ? body.body : '',
        externalMessageId: typeof body.externalMessageId === 'string' ? body.externalMessageId : undefined,
      });
      res.status(200).json({
        received: true,
        leadId: result.lead.id,
        messageId: result.messageId,
        draftCreated: result.draftCreated,
        mode: config.automationMode,
      });
    } catch (err) {
      console.error('[webhooks] failed to process inbound email:', err instanceof Error ? err.message : err);
      res.status(400).json({ error: 'Failed to process the email.' });
    }
  }));

  router.post('/whatsapp', asyncHandler(async (req: RawBodyRequest, res: Response) => {
    if (!config.whatsappWebhookSecret) {
      res.status(501).json({
        error:
          'WhatsApp integration is not configured. Set WHATSAPP_WEBHOOK_SECRET and connect a Meta WhatsApp Business app.',
      });
      return;
    }

    const signature = req.headers['x-hub-signature-256'];
    const rawBody = req.rawBody;
    if (!rawBody || !verifyWebhookSignature(rawBody, typeof signature === 'string' ? signature : undefined, config.whatsappWebhookSecret)) {
      res.status(400).json({ error: 'Invalid signature.' });
      return;
    }

    try {
      const result = await handleInboundWhatsAppMessages(req.body);
      res.status(200).json({ received: result.received });
    } catch (err) {
      console.error('[webhooks] failed to process WhatsApp payload:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to process the message.' });
    }
  }));

  return router;
}
