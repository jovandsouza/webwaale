import { Router } from 'express';
import { loadConfig } from '../config.js';
import {
  addMessage,
  exportEnquiriesCsv,
  getEnquiryById,
  getStatusCounts,
  listEnquiries,
  listMessages,
  updateEnquiry,
} from '../services/enquiryService.js';
import { getFormByLeadId, listForms } from '../services/onboardingService.js';
import { createDraftMessage } from '../services/aiService.js';
import { createEmailService } from '../services/emailService.js';
import { ENQUIRY_STATUSES, type EnquiryStatus } from '../validation/enquiryValidation.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { COOKIE_NAME, SESSION_TTL_MS, createAdminSession, getCookie, safeEqual } from '../middleware/adminAuth.js';

export function createAdminRouter(config: ReturnType<typeof loadConfig>): Router {
  const router = Router();
  const loginRateLimiter = createRateLimiter(config.loginRateLimitMax, config.rateLimitWindowMs);
  const emailService = createEmailService(config);
  const session = createAdminSession(config);
  const { createSessionToken, requireAuth } = session;

  const parseId = (raw: string): number => {
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : NaN;
  };

  // --- Public admin endpoints -------------------------------------------------

  router.post('/login', loginRateLimiter, (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length === 0 || password.length > 256 || !safeEqual(password, config.adminPassword)) {
      res.status(401).json({ error: 'Invalid password.' });
      return;
    }
    const token = createSessionToken();
    // Secure flag only on HTTPS (production); local http dev keeps working.
    const secure = config.env === 'production' ? '; Secure' : '';
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Lax${secure}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    );
    res.json({ ok: true, message: 'Signed in.' });
  });

  router.post('/logout', (_req, res) => {
    res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    if (!session.sessionIsValid(getCookie(req, COOKIE_NAME))) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    res.json({ authenticated: true });
  });

  // --- Authenticated admin endpoints -----------------------------------------

  router.use(requireAuth);

  router.get('/stats', asyncHandler(async (_req, res) => {
    res.json(await getStatusCounts());
  }));

  router.get('/enquiries', asyncHandler(async (req, res) => {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : 'all';
    const status = (ENQUIRY_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as EnquiryStatus)
      : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize) || 10));
    const { items, total } = await listEnquiries({ status, search, limit: pageSize, offset: (page - 1) * pageSize });

    // Attach each lead's onboarding status so the admin table can show it
    // without a second round-trip. One query for the whole page.
    const onboardingByLead = new Map<number, { id: number; status: string; token_prefix: string }>();
    if (items.length > 0) {
      const forms = await listForms({ leadIds: items.map((e) => e.id) });
      for (const form of forms) {
        onboardingByLead.set(form.lead_id, { id: form.id, status: form.status, token_prefix: form.token_prefix });
      }
    }
    const enriched = items.map((e) => ({
      ...e,
      onboarding: onboardingByLead.get(e.id) ?? null,
    }));

    res.json({ items: enriched, total, page, pageSize, counts: await getStatusCounts() });
  }));

  // CSV export must be registered before /enquiries/:id.
  router.get('/enquiries/export.csv', asyncHandler(async (_req, res) => {
    const csv = await exportEnquiriesCsv();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="webwaale-leads-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    res.send(csv);
  }));

  router.get('/enquiries/:id', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (Number.isNaN(id)) {
      res.status(400).json({ error: 'Invalid enquiry id.' });
      return;
    }
    const enquiry = await getEnquiryById(id);
    if (!enquiry) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    res.json({ enquiry, onboarding: await getFormByLeadId(id) });
  }));

  // Status change (kept for compatibility) + notes, via the same handler.
  router.patch('/enquiries/:id/status', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (Number.isNaN(id)) {
      res.status(400).json({ error: 'Invalid enquiry id.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = typeof body.status === 'string' ? body.status : '';
    if (!(ENQUIRY_STATUSES as readonly string[]).includes(status)) {
      res.status(400).json({ error: 'Invalid status.', allowed: ENQUIRY_STATUSES });
      return;
    }
    const updated = await updateEnquiry(id, { status: status as EnquiryStatus });
    if (!updated) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    res.json({ enquiry: updated });
  }));

  // General update: status and/or notes.
  router.patch('/enquiries/:id', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (Number.isNaN(id)) {
      res.status(400).json({ error: 'Invalid enquiry id.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = typeof body.status === 'string' ? body.status : undefined;
    if (status !== undefined && !(ENQUIRY_STATUSES as readonly string[]).includes(status)) {
      res.status(400).json({ error: 'Invalid status.', allowed: ENQUIRY_STATUSES });
      return;
    }
    const notes = typeof body.notes === 'string' ? body.notes : undefined;
    if (notes !== undefined && notes.length > 5000) {
      res.status(400).json({ error: 'Notes must be 5000 characters or fewer.' });
      return;
    }
    const updated = await updateEnquiry(id, { status: status as EnquiryStatus | undefined, notes });
    if (!updated) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    res.json({ enquiry: updated });
  }));

  // Conversation log (website / email / whatsapp / manual).
  router.get('/enquiries/:id/messages', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (Number.isNaN(id) || !(await getEnquiryById(id))) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    res.json({ messages: await listMessages(id) });
  }));

  // Manually log an outbound message (e.g. "called customer on 12:30").
  router.post('/enquiries/:id/messages', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    if (Number.isNaN(id) || !(await getEnquiryById(id))) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const channel = body.channel === 'whatsapp' ? 'whatsapp' : 'email';
    if (content.length < 1 || content.length > 10000) {
      res.status(400).json({ error: 'Message content must be between 1 and 10000 characters.' });
      return;
    }
    const message = await addMessage(id, { channel, direction: 'outgoing', content, status: 'sent' });
    res.status(201).json({ message: 'Message logged.', messageRow: message });
  }));

  // AI-assisted draft reply (rule-based; never sent automatically).
  router.post('/enquiries/:id/draft-reply', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const lead = Number.isNaN(id) ? null : await getEnquiryById(id);
    if (!lead) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const mode = body.mode === 'automated' || body.mode === 'approval' ? body.mode : 'draft';
    const draft = await createDraftMessage(lead, mode);
    res.status(201).json({ message: 'Draft created for review. Nothing was sent.', mode, draft });
  }));

  /**
   * POST /api/admin/enquiries/:id/send-reply — human-approved reply (Approval
   * mode). The admin reviews an AI draft (or writes their own text) and
   * explicitly submits it; only this explicit human action sends anything.
   * The reply is emailed to the lead and stored in the conversation log.
   * In log-mode (no SMTP) the reply is recorded as 'pending' and reported
   * honestly as NOT delivered.
   */
  router.post('/enquiries/:id/send-reply', asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const lead = Number.isNaN(id) ? null : await getEnquiryById(id);
    if (!lead) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = typeof body.content === 'string' ? body.content.trim() : '';
    if (text.length < 1 || text.length > 10000) {
      res.status(400).json({ error: 'Reply content must be between 1 and 10000 characters.' });
      return;
    }
    if (!lead.email) {
      res.status(400).json({ error: 'This lead has no email address to reply to.' });
      return;
    }

    const result = await emailService.sendReply(lead, text);

    const stored = await addMessage(lead.id, {
      channel: 'email',
      direction: 'outgoing',
      content: text,
      status: result.delivered ? 'sent' : 'pending',
      external_message_id: result.messageId ?? '',
    });

    res.status(result.delivered ? 200 : 202).json({
      delivered: result.delivered,
      mode: result.mode,
      message: result.delivered
        ? 'Reply sent to the customer.'
        : 'Reply accepted, but email is not configured to send (log mode). It is stored as pending — no email was delivered.',
      messageRow: stored,
      result,
    });
  }));

  return router;
}
