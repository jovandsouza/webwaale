import { Router, json, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import type { AppConfig } from '../config.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import {
  addAsset,
  countAssets,
  deleteAsset,
  getFormByToken,
  getSubmission,
  listAssets,
  markOpened,
  markSubmitted,
  saveAnswers,
  type OnboardingFormRow,
} from '../services/onboardingService.js';
import { UploadError, createUploadStore, storeUpload, servingPolicy } from '../services/uploadService.js';
import { createEmailService } from '../services/emailService.js';
import { validateAnswersForSubmit } from '../validation/onboardingValidation.js';

/**
 * Public client-onboarding routes. Every endpoint is authorised purely by the
 * secure random token in the URL — a customer can only ever reach their own
 * form, their own answers and their own uploads (no IDOR surface).
 *
 * Token failure modes:
 *  - unknown token   → 404
 *  - revoked token   → 410 (code: 'revoked')
 *  - expired token   → 410 (code: 'expired')
 */

type TokenProblem = 'not_found' | 'revoked' | 'expired';

async function resolveForm(
  token: string,
  now = Date.now(),
): Promise<{ form: OnboardingFormRow; problem?: never } | { form?: never; problem: TokenProblem }> {
  if (!token || token.length < 20 || token.length > 200) {
    return { problem: 'not_found' };
  }
  const form = await getFormByToken(token);
  if (!form) return { problem: 'not_found' };
  if (form.revoked_at) return { problem: 'revoked' };
  if (form.expires_at) {
    const expires = new Date(form.expires_at).getTime();
    if (Number.isFinite(expires) && expires <= now) return { problem: 'expired' };
  }
  return { form };
}

function respondTokenProblem(res: Response, problem: TokenProblem): void {
  if (problem === 'expired') {
    res.status(410).json({
      code: 'expired',
      error: 'This link has expired. Please contact WebWaale and we will send you a fresh one.',
    });
    return;
  }
  if (problem === 'revoked') {
    res.status(410).json({
      code: 'revoked',
      error: 'This link is no longer active. Please contact WebWaale if this is unexpected.',
    });
    return;
  }
  res.status(404).json({ error: 'Not found.' });
}

export function createOnboardingRouter(config: AppConfig): Router {
  const router = Router();
  const emailService = createEmailService(config);
  const store = createUploadStore(config);
  const rateLimiter = createRateLimiter(config.onboardingRateLimitMax, config.rateLimitWindowMs);
  // Autosave fires on nearly every edit, so it gets a much more generous
  // budget than uploads and submissions.
  const autosaveLimiter = createRateLimiter(Math.max(config.onboardingRateLimitMax, 240), config.rateLimitWindowMs);

  // This router is mounted before the app-level 50kb JSON parser, so it owns
  // its own (larger) parser for full questionnaire submissions. Uploads are
  // multipart and skip the JSON parser entirely.
  router.use(json({ limit: '300kb' }));

  // Multipart uploads: keep the file in memory so we can validate magic bytes
  // BEFORE anything touches disk. Size is enforced by multer too.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes, files: 1, fields: 4 },
  });

  const uploadErrors = (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'That file is too large. The limit is 5 MB per file.' });
        return;
      }
      res.status(400).json({ error: `Upload failed: ${err.message}` });
      return;
    }
    if (err instanceof UploadError) {
      res.status(400).json({ error: err.message });
      return;
    }
    next(err);
  };

  // Cheap token check BEFORE the file is buffered into memory, so an
  // attacker cannot force multi-MB allocations using an invalid token.
  const tokenGuard = (req: Request, res: Response, next: NextFunction): void => {
    void resolveForm(req.params.token)
      .then((resolved) => {
        if (!resolved.form) {
          respondTokenProblem(res, resolved.problem);
          return;
        }
        if (resolved.form.status === 'submitted') {
          res.status(409).json({ error: 'This form has already been submitted.' });
          return;
        }
        next();
      })
      .catch(next);
  };

  const assetUrl = (token: string, id: number): string => `/api/onboarding/${token}/assets/${id}`;

  // --- Public view: meta + prefill contact + answers + assets ---------------

  router.get('/:token', asyncHandler(async (req, res) => {
    const resolved = await resolveForm(req.params.token);
    if (!resolved.form) {
      respondTokenProblem(res, resolved.problem);
      return;
    }
    const { form } = resolved;
    const submission = await getSubmission(form.id);
    if (!submission) {
      res.status(404).json({ error: 'Not found.' });
      return;
    }
    const answers = submission.form.answers;
    const lead = submission.lead;

    res.json({
      form: {
        id: form.id,
        status: form.status,
        package: form.package,
        expires_at: form.expires_at,
        revoked_at: form.revoked_at,
        submitted_at: form.submitted_at,
        created_at: form.created_at,
        updated_at: form.updated_at,
      },
      // Prefill: prefer the customer's own answers; fall back to lead data.
      prefill: {
        name: answers.contact.name || lead?.name || '',
        business_name: answers.contact.business_name || lead?.business_name || '',
        email: answers.contact.email || lead?.email || '',
        phone: answers.contact.phone || lead?.phone || '',
      },
      answers,
      assets: submission.assets.map((a) => ({
        id: a.id,
        kind: a.kind,
        original_name: a.original_name,
        mime: a.mime,
        size: a.size,
        created_at: a.created_at,
        url: assetUrl(req.params.token, a.id),
      })),
    });
  }));

  router.post('/:token/opened', rateLimiter, asyncHandler(async (req, res) => {
    const resolved = await resolveForm(req.params.token);
    if (!resolved.form) {
      respondTokenProblem(res, resolved.problem);
      return;
    }
    await markOpened(resolved.form.id);
    res.json({ ok: true });
  }));

  // --- Autosave -------------------------------------------------------------

  router.put('/:token/answers', autosaveLimiter, asyncHandler(async (req, res) => {
    const resolved = await resolveForm(req.params.token);
    if (!resolved.form) {
      respondTokenProblem(res, resolved.problem);
      return;
    }
    if (resolved.form.status === 'submitted') {
      res.status(409).json({ error: 'This form has already been submitted.' });
      return;
    }
    const answers = await saveAnswers(resolved.form.id, req.body, { markInProgress: true });
    if (!answers) {
      res.status(400).json({ error: 'The answers could not be saved.' });
      return;
    }
    res.json({ ok: true, saved_at: new Date().toISOString() });
  }));

  // --- Final submission ------------------------------------------------------

  router.post('/:token/submit', rateLimiter, asyncHandler(async (req, res) => {
    const resolved = await resolveForm(req.params.token);
    if (!resolved.form) {
      respondTokenProblem(res, resolved.problem);
      return;
    }
    if (resolved.form.status === 'submitted') {
      res.status(409).json({ error: 'This form has already been submitted.' });
      return;
    }
    const answers = await saveAnswers(resolved.form.id, req.body, { markInProgress: true });
    if (!answers) {
      res.status(400).json({ error: 'The answers could not be saved.' });
      return;
    }
    const errors = validateAnswersForSubmit(answers);
    if (errors.length > 0) {
      res.status(400).json({ error: 'A few things still need your attention.', fields: errors });
      return;
    }
    const flipped = await markSubmitted(resolved.form.id);

    const submission = flipped ? await getSubmission(resolved.form.id) : null;
    const lead = submission?.lead;
    if (lead) {
      // Fire-and-forget: persistence already succeeded; email failures are logged.
      void emailService.sendOnboardingSubmitted(lead, resolved.form);
    }
    res.status(201).json({
      ok: true,
      message: 'Your requirements have been received. WebWaale will be in touch soon!',
      form_id: resolved.form.id,
    });
  }));

  // --- Asset upload -----------------------------------------------------------

  router.post('/:token/assets', rateLimiter, tokenGuard, upload.single('file'), uploadErrors, asyncHandler(async (req: Request, res: Response) => {
    const resolved = await resolveForm(req.params.token);
    if (!resolved.form) {
      respondTokenProblem(res, resolved.problem);
      return;
    }
    if (resolved.form.status === 'submitted') {
      res.status(409).json({ error: 'This form has already been submitted.' });
      return;
    }
    if (!req.file || !req.file.buffer) {
      res.status(400).json({ error: 'No file received. Please attach the file and try again.' });
      return;
    }
    const kind = req.body?.kind === 'logo' ? 'logo' : 'asset';
    if ((await countAssets(resolved.form.id)) >= config.maxAssetsPerForm) {
      res.status(413).json({ error: 'This form already has the maximum number of files.' });
      return;
    }
    try {
      const stored = await storeUpload(store, resolved.form.id, req.file.buffer, req.file.originalname ?? 'file');
      const asset = await addAsset(resolved.form.id, {
        kind,
        originalName: stored.originalName,
        storedName: stored.storedName,
        mime: stored.mime,
        size: stored.size,
      });
      res.status(201).json({
        asset: {
          id: asset.id,
          kind: asset.kind,
          original_name: asset.original_name,
          mime: asset.mime,
          size: asset.size,
          created_at: asset.created_at,
          url: assetUrl(req.params.token, asset.id),
        },
      });
    } catch (err) {
      uploadErrors(err, req, res, () => {
        res.status(500).json({ error: 'The file could not be stored. Please try again.' });
      });
    }
  }));

  router.delete('/:token/assets/:assetId', rateLimiter, asyncHandler(async (req, res) => {
    const resolved = await resolveForm(req.params.token);
    if (!resolved.form) {
      respondTokenProblem(res, resolved.problem);
      return;
    }
    const assetId = Number(req.params.assetId);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      res.status(400).json({ error: 'Invalid asset id.' });
      return;
    }
    const removed = await deleteAsset(resolved.form.id, assetId);
    if (!removed) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    await store.delete(resolved.form.id, removed.stored_name);
    res.json({ ok: true, removed: removed.id });
  }));

  // --- Serve a stored asset (token-authenticated) ---------------------------

  router.get('/:token/assets/:assetId', asyncHandler(async (req, res) => {
    const resolved = await resolveForm(req.params.token);
    if (!resolved.form) {
      respondTokenProblem(res, resolved.problem);
      return;
    }
    const assetId = Number(req.params.assetId);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      res.status(400).json({ error: 'Invalid asset id.' });
      return;
    }
    const asset = (await listAssets(resolved.form.id)).find((a) => a.id === assetId);
    if (!asset) {
      res.status(404).json({ error: 'Asset not found.' });
      return;
    }
    let data: Buffer;
    try {
      data = await store.get(resolved.form.id, asset.stored_name);
    } catch {
      res.status(404).json({ error: 'Asset file is missing.' });
      return;
    }
    const policy = servingPolicy(asset.stored_name, asset.mime);
    res.setHeader('Content-Type', policy.mime);
    res.setHeader('Cache-Control', 'private, max-age=300');
    // SVG/PDF are forced to download — never rendered inline (XSS defence).
    if (!policy.inline) {
      const safeName = asset.original_name.replace(/[^\w.\- ]/g, '_').slice(0, 120) || 'download';
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    }
    res.send(data);
  }));

  return router;
}
