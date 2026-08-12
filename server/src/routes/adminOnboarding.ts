import { Router, type Request, type Response } from 'express';
import { loadConfig } from '../config.js';
import { getEnquiryById } from '../services/enquiryService.js';
import {
  createOnboardingForm,
  deleteAsset,
  getFormById,
  getSubmission,
  listForms,
  recoverToken,
  revokeForm,
  updateForm,
  listAssets,
  getFormByLeadId,
} from '../services/onboardingService.js';
import { createUploadStore, servingPolicy } from '../services/uploadService.js';
import { createEmailService } from '../services/emailService.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { createAdminSession } from '../middleware/adminAuth.js';
import { ONBOARDING_PACKAGES, ONBOARDING_STATUSES, type OnboardingStatus } from '../validation/onboardingValidation.js';

/**
 * Admin routes for the client onboarding system — all behind the existing
 * admin session. The raw secure token is only ever returned when a form is
 * created (the one time it's needed); every later operation uses the stored
 * encrypted copy or the form id.
 */
export function createAdminOnboardingRouter(config: ReturnType<typeof loadConfig>): Router {
  const router = Router();
  const emailService = createEmailService(config);
  const store = createUploadStore(config);
  const session = createAdminSession(config);

  router.use(session.requireAuth);

  const parseId = (raw: string): number => {
    const id = Number(raw);
    return Number.isInteger(id) && id > 0 ? id : NaN;
  };

  const formSummary = async (id: number) => {
    const submission = await getSubmission(id);
    if (!submission) return null;
    return {
      form: {
        id: submission.form.id,
        lead_id: submission.form.lead_id,
        token_prefix: submission.form.token_prefix,
        status: submission.form.status,
        package: submission.form.package,
        expires_at: submission.form.expires_at,
        revoked_at: submission.form.revoked_at,
        sent_at: submission.form.sent_at,
        opened_at: submission.form.opened_at,
        submitted_at: submission.form.submitted_at,
        created_at: submission.form.created_at,
        updated_at: submission.form.updated_at,
      },
      lead: submission.lead,
      // The internal stored filename is not needed by the UI — keep it out
      // of the admin API surface.
      assets: submission.assets.map(({ stored_name: _storedName, ...asset }) => asset),
      answers: submission.form.answers,
    };
  };

  // Create a form for a lead → returns the ONLY plaintext copy of the link.
  router.post('/forms', asyncHandler(async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const leadId = parseId(String(body.leadId ?? ''));
    const lead = Number.isNaN(leadId) ? null : await getEnquiryById(leadId);
    if (!lead) {
      res.status(400).json({ error: 'Please provide a valid lead.' });
      return;
    }
    // A lead can only ever have one onboarding form — report duplicates before
    // validating anything else so the admin is always told the real reason.
    if (await getFormByLeadId(leadId)) {
      res.status(409).json({ error: 'This lead already has an onboarding form.' });
      return;
    }
    // The lead's package is already captured on the enquiry form, so creation
    // inherits it when the admin did not pick one explicitly. A missing or
    // 'not_sure' value falls back to 'essential' rather than dead-ending the
    // admin flow; the package can still be adjusted afterwards (PATCH).
    const requestedPkg = typeof body.package === 'string' ? body.package : '';
    const leadPkg = typeof lead.package === 'string' ? lead.package : '';
    const pkg = (ONBOARDING_PACKAGES as readonly string[]).includes(requestedPkg)
      ? requestedPkg
      : (ONBOARDING_PACKAGES as readonly string[]).includes(leadPkg)
        ? leadPkg
        : 'essential';
    const rawTtl = typeof body.ttlDays === 'number' && Number.isFinite(body.ttlDays) ? body.ttlDays : config.onboardingTokenTtlDays;
    const ttlDays = Math.max(0, Math.floor(rawTtl));
    try {
      const created = await createOnboardingForm(
        leadId,
        { package: pkg, ttlDays },
        config.publicUrl,
        config.authSecret,
      );
      res.status(201).json({
        message: 'Onboarding form created. Share the link with the customer.',
        link: created.link,
        form_id: created.form.id,
        token_prefix: created.form.token_prefix,
      });
    } catch (err) {
      if (err instanceof Error && (err as Error & { code?: string }).code === 'FORM_EXISTS') {
        res.status(409).json({ error: 'This lead already has an onboarding form.' });
        return;
      }
      throw err;
    }
  }));

  // List forms (optionally for one lead) with their lead info.
  router.get('/forms', asyncHandler(async (req: Request, res: Response) => {
    const leadId = typeof req.query.leadId === 'string' ? parseId(req.query.leadId) : NaN;
    const status =
      typeof req.query.status === 'string' && (ONBOARDING_STATUSES as readonly string[]).includes(req.query.status)
        ? (req.query.status as OnboardingStatus)
        : undefined;
    const forms = await listForms({
      ...(Number.isNaN(leadId) ? {} : { leadIds: [leadId] }),
      ...(status ? { status } : {}),
    });
    const items = await Promise.all(
      forms.map(async (f) => ({
        id: f.id,
        lead_id: f.lead_id,
        token_prefix: f.token_prefix,
        status: f.status,
        package: f.package,
        expires_at: f.expires_at,
        revoked_at: f.revoked_at,
        sent_at: f.sent_at,
        opened_at: f.opened_at,
        submitted_at: f.submitted_at,
        created_at: f.created_at,
        updated_at: f.updated_at,
        lead: await getEnquiryById(f.lead_id),
      })),
    );
    res.json({ items });
  }));

  // Full submission: answers + assets + lead.
  router.get('/forms/:id', asyncHandler(async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    const submission = Number.isNaN(id) ? null : await formSummary(id);
    if (!submission) {
      res.status(404).json({ error: 'Onboarding form not found.' });
      return;
    }
    res.json(submission);
  }));

  // Update status / package / expiry.
  router.patch('/forms/:id', asyncHandler(async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    if (Number.isNaN(id) || !(await getFormById(id))) {
      res.status(404).json({ error: 'Onboarding form not found.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const status = typeof body.status === 'string' ? body.status : undefined;
    if (status !== undefined && !(ONBOARDING_STATUSES as readonly string[]).includes(status)) {
      res.status(400).json({ error: 'Invalid status.', allowed: ONBOARDING_STATUSES });
      return;
    }
    const pkg = typeof body.package === 'string' ? body.package : undefined;
    if (pkg !== undefined && pkg !== '' && !(ONBOARDING_PACKAGES as readonly string[]).includes(pkg)) {
      res.status(400).json({ error: 'Invalid package.', allowed: ONBOARDING_PACKAGES });
      return;
    }
    const expiresAt = typeof body.expiresAt === 'string' && body.expiresAt ? body.expiresAt : null;
    const updated = await updateForm(id, {
      status: status as OnboardingStatus | undefined,
      package: pkg,
      expiresAt: body.expiresAt === undefined ? undefined : expiresAt,
    });
    res.json({ form: updated });
  }));

  // Email the customer their private form link (recovered from the cipher).
  router.post('/forms/:id/send-invite', asyncHandler(async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    const form = Number.isNaN(id) ? null : await getFormById(id);
    if (!form) {
      res.status(404).json({ error: 'Onboarding form not found.' });
      return;
    }
    const lead = await getEnquiryById(form.lead_id);
    if (!lead) {
      res.status(404).json({ error: 'The linked lead no longer exists.' });
      return;
    }
    const token = recoverToken(form, config.authSecret);
    if (!token) {
      res.status(500).json({ error: 'This form link cannot be recovered. Please create a new form.' });
      return;
    }
    const link = `${config.publicUrl.replace(/\/+$/, '')}/onboarding/${token}`;
    const result = await emailService.sendOnboardingInvite(lead, link);
    const updated = await updateForm(id, { status: 'sent' });
    res.status(result.delivered ? 200 : 202).json({
      delivered: result.delivered,
      message: result.delivered
        ? 'Invitation sent to the customer.'
        : 'Invitation logged, but email is not configured to send (log mode) — no email was delivered.',
      link,
      form: updated,
    });
  }));

  // Revoke a link so it can no longer be used.
  router.post('/forms/:id/revoke', asyncHandler(async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    const revoked = Number.isNaN(id) ? null : await revokeForm(id);
    if (!revoked) {
      res.status(404).json({ error: 'Onboarding form not found.' });
      return;
    }
    res.json({ ok: true, form: revoked });
  }));

  // Admin can remove an uploaded asset.
  router.delete('/forms/:id/assets/:assetId', asyncHandler(async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    const assetId = parseId(req.params.assetId);
    if (Number.isNaN(id) || !(await getFormById(id))) {
      res.status(404).json({ error: 'Onboarding form not found.' });
      return;
    }
    if (Number.isNaN(assetId)) {
      res.status(400).json({ error: 'Invalid asset id.' });
      return;
    }
    const removed = await deleteAsset(id, assetId);
    if (!removed) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    await store.delete(id, removed.stored_name);
    res.json({ ok: true });
  }));

  // Serve an uploaded asset (admin session required; mirrors the public route).
  router.get('/forms/:id/assets/:assetId', asyncHandler(async (req: Request, res: Response) => {
    const id = parseId(req.params.id);
    const assetId = parseId(req.params.assetId);
    if (Number.isNaN(id) || Number.isNaN(assetId)) {
      res.status(400).json({ error: 'Invalid ids.' });
      return;
    }
    const asset = (await listAssets(id)).find((a) => a.id === assetId);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    let data: Buffer;
    try {
      data = await store.get(id, asset.stored_name);
    } catch {
      res.status(404).json({ error: 'Asset file is missing.' });
      return;
    }
    const policy = servingPolicy(asset.stored_name, asset.mime);
    res.setHeader('Content-Type', policy.mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    if (!policy.inline) {
      const safeName = asset.original_name.replace(/[^\w.\- ]/g, '_').slice(0, 120) || 'download';
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }
    res.send(data);
  }));

  return router;
}
