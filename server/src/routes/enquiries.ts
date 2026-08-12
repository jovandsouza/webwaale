import { Router } from 'express';
import type { AppConfig } from '../config.js';
import { createEnquiry } from '../services/enquiryService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createEmailService } from '../services/emailService.js';
import { validateEnquiry } from '../validation/enquiryValidation.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

/**
 * POST /api/enquiries — public contact-form submission.
 *
 * Flow: rate limit → honeypot check → validate → persist → email notifications.
 * Only a minimal confirmation (id + timestamp) is returned — never the full
 * payload. Email is fire-and-forget: persistence already succeeded by the time
 * notifications run, and email failures never fail the request.
 */
export function createEnquiriesRouter(config: AppConfig): Router {
  const router = Router();
  const emailService = createEmailService(config);
  const rateLimiter = createRateLimiter(config.enquiryRateLimitMax, config.rateLimitWindowMs);

  router.post('/enquiries', rateLimiter, asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;

    // Honeypot: real humans never see or fill this hidden field. Bots that do
    // get a convincing success response so they don't retry — but nothing is
    // stored and no email is sent.
    if (typeof body.company_website === 'string' && body.company_website.trim().length > 0) {
      res.status(201).json({
        message: 'Thank you! Your enquiry has been received. We will get back to you within one business day.',
        enquiry: { id: 0, created_at: new Date().toISOString() },
      });
      return;
    }

    const { data, errors } = validateEnquiry(body);
    if (!data) {
      res.status(400).json({ error: 'Some fields need your attention.', fields: errors });
      return;
    }

    try {
      const enquiry = await createEnquiry(data);

      // Notifications run after persistence; never block or fail the response.
      void emailService.sendNewEnquiryNotification(enquiry);
      void emailService.sendCustomerConfirmation(enquiry);

      res.status(201).json({
        message: 'Thank you! Your enquiry has been received. We will get back to you within one business day.',
        enquiry: { id: enquiry.id, created_at: enquiry.created_at },
      });
    } catch (err) {
      console.error('[enquiries] failed to persist enquiry:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Something went wrong while saving your enquiry. Please try again.' });
    }
  }));

  return router;
}
