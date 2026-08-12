import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { closeDb, getDb, initDb } from '../src/db.js';
import { resetRateLimitBuckets } from '../src/middleware/rateLimit.js';

/**
 * Client onboarding system tests. Run with `npm test -w server` alongside
 * api.test.ts.
 */

/** Removes the temp dir with retries — on Windows the just-closed DB
 * file can still be locked for a few ms. */
async function rmDirRetry(dir: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webwaale-onboarding-test-'));
const dbFile = path.join(tmpDir, 'test.db');
const uploadsDir = path.join(tmpDir, 'uploads');

const config = loadConfig({
  ...process.env,
  DB_PATH: dbFile,
  UPLOADS_DIR: uploadsDir,
  ADMIN_PASSWORD: 'test-password',
  AUTH_SECRET: 'test-secret',
  NODE_ENV: 'test',
  PUBLIC_URL: 'http://localhost:4000',
  ONBOARDING_NOTIFY_EMAIL: 'notify@example.com',
  ENQUIRY_RATE_LIMIT_MAX: '10000',
  LOGIN_RATE_LIMIT_MAX: '10000',
  ONBOARDING_RATE_LIMIT_MAX: '10000',
  // Always use the local file DB in tests, even if the host shell has a
  // DATABASE_URL set.
  DATABASE_URL: '',
  SUPABASE_URL: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
});

let app: Express;

before(async () => {
  await initDb(config.dbUrl);
  app = createApp(config);
});

after(async () => {
  resetRateLimitBuckets();
  await closeDb();
  await rmDirRetry(tmpDir);
});

const validEnquiry = {
  name: 'Ravi Kumar',
  business_name: 'Ravi Sweets',
  email: 'ravi@example.com',
  phone: '9876543210',
  business_type: 'retail',
  package: 'growth',
  message: 'I want a website for my sweets shop.',
};

async function login(): Promise<string> {
  const res = await request(app).post('/api/admin/login').send({ password: 'test-password' });
  assert.equal(res.status, 200);
  const cookie = res.headers['set-cookie'] as unknown as string[];
  return cookie[0];
}

async function createLead(payload: Record<string, unknown> = validEnquiry): Promise<number> {
  const res = await request(app).post('/api/enquiries').send(payload);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.enquiry.id as number;
}

interface CreatedForm {
  link: string;
  form_id: number;
  token: string;
}

async function createForm(leadId: number, pkg = 'growth', ttlDays?: number): Promise<CreatedForm> {
  const cookie = await login();
  const res = await request(app)
    .post('/api/admin/onboarding/forms')
    .set('Cookie', cookie)
    .send({ leadId, package: pkg, ...(ttlDays !== undefined ? { ttlDays } : {}) });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const link = res.body.link as string;
  const token = link.split('/').pop() as string;
  return { link, form_id: res.body.form_id as number, token };
}

const completeAnswers = {
  package: 'growth',
  contact: { name: 'Ravi Kumar', business_name: 'Ravi Sweets', email: 'ravi@example.com', phone: '9876543210' },
  business: {
    industry: 'Sweets & snacks',
    description: 'A family sweets shop in Jaipur selling mithai, namkeen and gift boxes for 20 years.',
    location: 'Jaipur',
    service_area: 'Jaipur city',
    years_operating: '20 years',
    target_market: '',
    ideal_customer: '',
    goals: '',
  },
  branding: {
    has_logo: false,
    logo_note: '',
    choose_for_me: false,
    colors: [{ role: 'primary', hex: '#C1440E' }],
    personality: '',
  },
  website: {
    primary_goal: 'Get customers to order gift boxes online.',
    secondary_goals: '',
    pages: ['Home', 'Menu', 'Contact'],
    sections: [],
    special_sections: '',
    navigation: '',
    cta: '',
    portfolio: '',
    testimonials: '',
    faqs: '',
    pricing: '',
    team: '',
    contact_info: '',
  },
  services: [],
  functionality: { selected: ['order_online'], details: {} },
  automation: { selected: [], details: {} },
  integrations: { selected: [], details: {} },
  seo: {},
  content: {},
  conversion: { actions: ['call'], primary_action: '' },
  domain: { owns_domain: false, domain: '' },
  references: [],
  special_instructions: '',
};

describe('onboarding forms — admin creation', () => {
  it('creates a form and returns a one-time secure link', async () => {
    const leadId = await createLead();
    const created = await createForm(leadId, 'growth');
    assert.match(created.link, /^http:\/\/localhost:4000\/onboarding\/[A-Za-z0-9_-]{20,}$/);
    assert.equal(created.token.length, 43);
    // The raw token must NOT be stored in the database.
    const row = (await getDb().get(
      'SELECT token_hash, token_cipher, token_prefix FROM onboarding_forms WHERE id = ?',
      created.form_id,
    )) as { token_hash: string; token_cipher: string; token_prefix: string };
    assert.ok(row.token_hash, 'hash is stored');
    assert.ok(row.token_cipher, 'encrypted copy is stored');
    assert.ok(!JSON.stringify(row).includes(created.token), 'raw token must never be stored');
    assert.equal(row.token_prefix, created.token.slice(0, 8));
  });

  it('refuses a second form for the same lead', async () => {
    const leadId = await createLead();
    await createForm(leadId);
    const cookie = await login();
    const res = await request(app)
      .post('/api/admin/onboarding/forms')
      .set('Cookie', cookie)
      .send({ leadId });
    assert.equal(res.status, 409);
  });

  it('requires admin authentication', async () => {
    const leadId = await createLead();
    const res = await request(app).post('/api/admin/onboarding/forms').send({ leadId });
    assert.equal(res.status, 401);
  });
});

describe('onboarding form — public token access', () => {
  it('returns prefill contact + empty answers for a valid token', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    const res = await request(app).get(`/api/onboarding/${token}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.prefill.name, 'Ravi Kumar');
    assert.equal(res.body.prefill.business_name, 'Ravi Sweets');
    assert.equal(res.body.assets.length, 0);
    assert.equal(res.body.answers.package, '');
    assert.equal(res.body.form.status, 'not_sent');
  });

  it('rejects an unknown token with 404', async () => {
    const res = await request(app).get(`/api/onboarding/${'x'.repeat(43)}`);
    assert.equal(res.status, 404);
  });

  it('rejects a guessed/short token', async () => {
    const res = await request(app).get('/api/onboarding/short-token');
    assert.equal(res.status, 404);
  });

  it('marks the form opened', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId);
    const res = await request(app).post(`/api/onboarding/${token}/opened`).send({});
    assert.equal(res.status, 200);
    const row = (await getDb().get('SELECT status, opened_at FROM onboarding_forms WHERE id = ?', form_id)) as {
      status: string;
      opened_at: string | null;
    };
    assert.equal(row.status, 'opened');
    assert.ok(row.opened_at);
  });
});

describe('onboarding autosave', () => {
  it('persists sanitized answers and moves status to in_progress', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId, 'essential');
    const res = await request(app)
      .put(`/api/onboarding/${token}/answers`)
      .send({
        ...completeAnswers,
        package: 'essential',
        contact: { ...completeAnswers.contact, name: 'Ravi\r\nBcc: evil@x.com Kumar' },
      });
    assert.equal(res.status, 200);

    const row = (await getDb().get('SELECT status, answers_json FROM onboarding_forms WHERE id = ?', form_id)) as {
      status: string;
      answers_json: string;
    };
    assert.equal(row.status, 'in_progress');
    const saved = JSON.parse(row.answers_json) as { contact: { name: string }; package: string };
    assert.equal(saved.package, 'essential');
    assert.ok(!/\r|\n/.test(saved.contact.name), 'control chars are stripped');
    assert.ok(saved.contact.name.includes('Ravi'));
  });

  it('caps overlong input instead of trusting it', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    const res = await request(app)
      .put(`/api/onboarding/${token}/answers`)
      .send({ ...completeAnswers, business: { ...completeAnswers.business, description: 'x'.repeat(9000) } });
    assert.equal(res.status, 200);
    const view = await request(app).get(`/api/onboarding/${token}`);
    assert.equal(view.status, 200);
    assert.ok(view.body.answers.business.description.length <= 5000);
  });

  it('does not allow autosave after submission', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    await request(app).post(`/api/onboarding/${token}/submit`).send(completeAnswers);
    const res = await request(app).put(`/api/onboarding/${token}/answers`).send(completeAnswers);
    assert.equal(res.status, 409);
  });
});

describe('onboarding submission', () => {
  it('rejects submission missing required answers', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    const res = await request(app)
      .post(`/api/onboarding/${token}/submit`)
      .send({ package: 'growth', contact: {}, business: {}, branding: {}, website: {} });
    assert.equal(res.status, 400);
    const fields = (res.body.fields as { field: string }[]).map((f) => f.field);
    for (const expected of [
      'contact.name',
      'contact.business_name',
      'contact.email',
      'contact.phone',
      'business.industry',
      'business.description',
      'website.primary_goal',
      'branding.colors',
    ]) {
      assert.ok(fields.includes(expected), `expected a validation error for ${expected}`);
    }
  });

  it('accepts a complete submission, marks submitted, and notifies the onboarding inbox', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId, 'growth');
    const res = await request(app).post(`/api/onboarding/${token}/submit`).send(completeAnswers);
    assert.equal(res.status, 201, JSON.stringify(res.body));

    const row = (await getDb().get('SELECT status, submitted_at FROM onboarding_forms WHERE id = ?', form_id)) as {
      status: string;
      submitted_at: string | null;
    };
    assert.equal(row.status, 'submitted');
    assert.ok(row.submitted_at);

    // In log mode the notification is logged with the configured inbox.
    const logPath = path.join(process.cwd(), 'data', 'email.log');
    const logText = fs.readFileSync(logPath, 'utf8');
    assert.ok(logText.includes('TO: notify@example.com'), 'notification is addressed to the onboarding inbox');
    assert.ok(logText.includes('Onboarding requirements submitted'), 'submission notification exists');
  });

  it('rejects duplicate submission with 409', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    await request(app).post(`/api/onboarding/${token}/submit`).send(completeAnswers);
    const res = await request(app).post(`/api/onboarding/${token}/submit`).send(completeAnswers);
    assert.equal(res.status, 409);
  });
});

describe('onboarding asset uploads', () => {
  const pngBytes = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('0000000dIHDR0000000000000000000000000000000000000000', 'utf8'),
  ]);

  it('accepts a real PNG, stores it safely, and serves it back', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId);
    const res = await request(app)
      .post(`/api/onboarding/${token}/assets`)
      .field('kind', 'logo')
      .attach('file', pngBytes, { filename: 'logo.png', contentType: 'image/png' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const asset = res.body.asset as { id: number; url: string; original_name: string };

    // Stored file exists under a random name — never the client filename.
    const stored = (await getDb().get('SELECT stored_name FROM onboarding_assets WHERE id = ?', asset.id)) as {
      stored_name: string;
    };
    assert.ok(!stored.stored_name.includes('logo'), 'storage name must be random');
    const onDisk = path.join(uploadsDir, String(form_id), stored.stored_name);
    assert.ok(fs.existsSync(onDisk));

    const served = await request(app).get(`/api/onboarding/${token}/assets/${asset.id}`);
    assert.equal(served.status, 200);
    assert.match(served.headers['content-type'], /image\/png/);
    assert.ok(!/^attachment/.test(served.headers['content-disposition'] ?? ''), 'png is served inline');

    // IDOR: a different form's token cannot fetch this asset.
    const otherLead = await createLead({ ...validEnquiry, email: 'other@example.com', phone: '9876543211' });
    const other = await createForm(otherLead);
    const forbidden = await request(app).get(`/api/onboarding/${other.token}/assets/${asset.id}`);
    assert.equal(forbidden.status, 404);
  });

  it('rejects a fake .png (magic bytes are the source of truth)', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    const res = await request(app)
      .post(`/api/onboarding/${token}/assets`)
      .field('kind', 'asset')
      .attach('file', Buffer.from('this is not really a png, just text pretending'), {
        filename: 'evil.png',
        contentType: 'image/png',
      });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Unsupported file type|too small/i);
  });

  it('rejects an SVG with embedded script', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    const evil = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const res = await request(app)
      .post(`/api/onboarding/${token}/assets`)
      .field('kind', 'logo')
      .attach('file', evil, { filename: 'logo.svg', contentType: 'image/svg+xml' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /SVG/i);
  });

  it('accepts a safe SVG but serves it as a download, never inline', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    const safeSvg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#C1440E"/></svg>',
    );
    const res = await request(app)
      .post(`/api/onboarding/${token}/assets`)
      .field('kind', 'logo')
      .attach('file', safeSvg, { filename: 'logo.svg', contentType: 'image/svg+xml' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const asset = res.body.asset as { id: number };
    const served = await request(app).get(`/api/onboarding/${token}/assets/${asset.id}`);
    assert.equal(served.status, 200);
    assert.match(served.headers['content-disposition'] ?? '', /attachment/, 'svg must never be inline');
  });

  it('rejects oversized uploads with 413', async () => {
    const leadId = await createLead();
    const { token } = await createForm(leadId);
    const big = Buffer.concat([pngBytes, Buffer.alloc(6 * 1024 * 1024)]);
    const res = await request(app)
      .post(`/api/onboarding/${token}/assets`)
      .field('kind', 'asset')
      .attach('file', big, { filename: 'big.png', contentType: 'image/png' });
    assert.equal(res.status, 413);
  });

  it('neutralizes a path-traversal original filename', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId);
    const res = await request(app)
      .post(`/api/onboarding/${token}/assets`)
      .field('kind', 'asset')
      .attach('file', pngBytes, { filename: '../../../../etc/passwd.png', contentType: 'image/png' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const row = (await getDb().get('SELECT original_name FROM onboarding_assets WHERE form_id = ?', form_id)) as {
      original_name: string;
    };
    assert.ok(!row.original_name.includes('..'), 'original name is basename-only');
    assert.match(row.original_name, /passwd\.png$/);
  });
});

describe('onboarding token lifecycle', () => {
  it('rejects a revoked token with 410', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId);
    const cookie = await login();
    const revoked = await request(app).post(`/api/admin/onboarding/forms/${form_id}/revoke`).set('Cookie', cookie);
    assert.equal(revoked.status, 200);

    const res = await request(app).get(`/api/onboarding/${token}`);
    assert.equal(res.status, 410);
    assert.equal(res.body.code, 'revoked');
  });

  it('rejects an expired token with 410', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId, 'growth', 30);
    await getDb().run("UPDATE onboarding_forms SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", form_id);
    const res = await request(app).get(`/api/onboarding/${token}`);
    assert.equal(res.status, 410);
    assert.equal(res.body.code, 'expired');
  });
});

describe('onboarding admin views', () => {
  it('exposes the full submission (answers + assets + lead) to the admin', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId, 'growth');
    await request(app).post(`/api/onboarding/${token}/submit`).send(completeAnswers);

    const cookie = await login();
    const res = await request(app).get(`/api/admin/onboarding/forms/${form_id}`).set('Cookie', cookie);
    assert.equal(res.status, 200);
    assert.equal(res.body.lead.business_name, 'Ravi Sweets');
    assert.equal(res.body.answers.package, 'growth');
    assert.deepEqual(res.body.answers.branding.colors, [{ role: 'primary', hex: '#C1440E' }]);
    assert.ok(res.body.form.submitted_at);
  });

  it('shows onboarding status on the enquiries list', async () => {
    const leadId = await createLead();
    await createForm(leadId, 'business');
    const cookie = await login();
    const res = await request(app).get('/api/admin/enquiries').set('Cookie', cookie);
    assert.equal(res.status, 200);
    const item = res.body.items.find((e: { id: number }) => e.id === leadId);
    assert.ok(item.onboarding, 'lead must include its onboarding status');
    assert.equal(item.onboarding.status, 'not_sent');
  });

  it('updates the form status', async () => {
    const leadId = await createLead();
    const { form_id } = await createForm(leadId);
    const cookie = await login();
    const res = await request(app)
      .patch(`/api/admin/onboarding/forms/${form_id}`)
      .set('Cookie', cookie)
      .send({ status: 'approved' });
    assert.equal(res.status, 200);
    assert.equal(res.body.form.status, 'approved');
  });

  it('rejects invalid status values', async () => {
    const leadId = await createLead();
    const { form_id } = await createForm(leadId);
    const cookie = await login();
    const res = await request(app)
      .patch(`/api/admin/onboarding/forms/${form_id}`)
      .set('Cookie', cookie)
      .send({ status: 'nope' });
    assert.equal(res.status, 400);
  });

  it('send-invite recovers the link from the encrypted copy and marks sent', async () => {
    const leadId = await createLead();
    const { form_id, token } = await createForm(leadId);
    const cookie = await login();
    const res = await request(app).post(`/api/admin/onboarding/forms/${form_id}/send-invite`).set('Cookie', cookie);
    assert.equal(res.status, 202); // log mode → not delivered, but accepted
    assert.equal(res.body.delivered, false);
    assert.match(res.body.link, new RegExp(`/onboarding/${token}$`), 'link must be recoverable later');
    assert.equal(res.body.form.status, 'sent');
  });

  it('admin can remove an uploaded asset', async () => {
    const leadId = await createLead();
    const { token, form_id } = await createForm(leadId);
    const pngBytes = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('xxxx')]);
    const uploaded = await request(app)
      .post(`/api/onboarding/${token}/assets`)
      .field('kind', 'asset')
      .attach('file', pngBytes, { filename: 'doc.png', contentType: 'image/png' });
    assert.equal(uploaded.status, 201);
    const assetId = uploaded.body.asset.id as number;

    const cookie = await login();
    const removed = await request(app)
      .delete(`/api/admin/onboarding/forms/${form_id}/assets/${assetId}`)
      .set('Cookie', cookie);
    assert.equal(removed.status, 200);
    const still = await request(app).get(`/api/onboarding/${token}/assets/${assetId}`);
    assert.equal(still.status, 404);
  });
});
