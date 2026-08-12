import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { closeDb, getDb, initDb } from '../src/db.js';
import { createEmailService } from '../src/services/emailService.js';
import { resetRateLimitBuckets } from '../src/middleware/rateLimit.js';

/**
 * Backend API tests run with Node's built-in test runner (node:test) because
 * the app uses node:sqlite — Vite/Vitest cannot resolve that builtin.
 * Run with: npm run test -w server
 */

// Use a throwaway database file so tests never touch dev data.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'webwaale-test-'));
const dbFile = path.join(tmpDir, 'test.db');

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

const config = loadConfig({
  ...process.env,
  DB_PATH: dbFile,
  ADMIN_PASSWORD: 'test-password',
  AUTH_SECRET: 'test-secret',
  NODE_ENV: 'test',
  // High limit for the main suite app; dedicated low-limit apps test 429s.
  ENQUIRY_RATE_LIMIT_MAX: '10000',
  LOGIN_RATE_LIMIT_MAX: '10000',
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
  name: 'Priya Sharma',
  business_name: 'Priya Café',
  email: 'priya@example.com',
  phone: '9876543210',
  business_type: 'restaurant',
  package: 'growth',
  message: 'I need a website for my café with a menu page and online ordering.',
};

async function login(): Promise<string> {
  const res = await request(app).post('/api/admin/login').send({ password: 'test-password' });
  assert.equal(res.status, 200);
  const cookie = res.headers['set-cookie'];
  assert.ok(Array.isArray(cookie), 'expected a Set-Cookie header');
  return cookie[0];
}

async function createEnquiry(payload: Record<string, unknown> = validEnquiry): Promise<number> {
  const res = await request(app).post('/api/enquiries').send(payload);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.enquiry.id as number;
}

describe('GET /api/health', () => {
  it('reports ok with a connected database', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.database, 'connected');
    assert.equal(res.body.service, 'webwaale-api');
  });
});

describe('POST /api/enquiries', () => {
  it('accepts a valid enquiry and persists it', async () => {
    const res = await request(app).post('/api/enquiries').send(validEnquiry);
    assert.equal(res.status, 201);
    assert.equal(typeof res.body.enquiry.id, 'number');
    assert.equal(typeof res.body.enquiry.created_at, 'string');

    const row = (await getDb().get(
      'SELECT * FROM enquiries WHERE id = ?',
      res.body.enquiry.id,
    )) as {
      status: string;
      name: string;
      source: string;
    };
    assert.ok(row, 'enquiry row should exist in the database');
    assert.equal(row.status, 'new');
    assert.equal(row.name, 'Priya Sharma');
    assert.equal(row.source, 'website');
  });

  it('records source and UTM attribution', async () => {
    const res = await request(app)
      .post('/api/enquiries')
      .send({ ...validEnquiry, source: 'google', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'launch' });
    assert.equal(res.status, 201);
    const row = (await getDb().get('SELECT source, utm FROM enquiries WHERE id = ?', res.body.enquiry.id)) as {
      source: string;
      utm: string;
    };
    assert.equal(row.source, 'google');
    assert.equal(row.utm, 'google|cpc|launch');
  });

  it('rejects a submission with missing required fields', async () => {
    const res = await request(app).post('/api/enquiries').send({ email: 'not-an-email' });
    assert.equal(res.status, 400);
    const fields = (res.body.fields as { field: string }[]).map((f) => f.field);
    for (const expected of ['name', 'business_name', 'email', 'phone', 'business_type', 'package']) {
      assert.ok(fields.includes(expected), `expected a validation error for ${expected}`);
    }
  });

  it('rejects a malformed email address', async () => {
    const res = await request(app).post('/api/enquiries').send({ ...validEnquiry, email: 'not-an-email' });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.some((f: { field: string }) => f.field === 'email'));
  });

  it('rejects an invalid phone number', async () => {
    const res = await request(app).post('/api/enquiries').send({ ...validEnquiry, phone: '12345' });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.some((f: { field: string }) => f.field === 'phone'));
  });

  it('accepts a phone number with +91 prefix, spaces and dashes', async () => {
    const res = await request(app).post('/api/enquiries').send({ ...validEnquiry, phone: '+91 98765-43210' });
    assert.equal(res.status, 201);
  });

  it('rejects an unknown business type', async () => {
    const res = await request(app).post('/api/enquiries').send({ ...validEnquiry, business_type: 'bank' });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.some((f: { field: string }) => f.field === 'business_type'));
  });

  it('rejects an unknown package', async () => {
    const res = await request(app).post('/api/enquiries').send({ ...validEnquiry, package: 'ultra-premium' });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.some((f: { field: string }) => f.field === 'package'));
  });

  it('rejects an overlong message', async () => {
    const res = await request(app).post('/api/enquiries').send({ ...validEnquiry, message: 'x'.repeat(2001) });
    assert.equal(res.status, 400);
    assert.ok(res.body.fields.some((f: { field: string }) => f.field === 'message'));
  });

  it('rejects malformed JSON', async () => {
    const res = await request(app)
      .post('/api/enquiries')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    assert.equal(res.status, 400);
    assert.equal(typeof res.body.error, 'string');
  });

  it('rejects an empty body', async () => {
    const res = await request(app).post('/api/enquiries').send({});
    assert.equal(res.status, 400);
  });

  it('rejects oversized request bodies with 413', async () => {
    const res = await request(app)
      .post('/api/enquiries')
      .send({ name: 'x'.repeat(60_000), email: 'a@b.co', phone: '9876543210' });
    assert.equal(res.status, 413);
  });
});

describe('spam & abuse protection', () => {
  it('silently discards submissions that fill the honeypot field', async () => {
    const before = (await getDb().get('SELECT COUNT(*) AS c FROM enquiries'))?.c ?? 0;
    const res = await request(app)
      .post('/api/enquiries')
      .send({ ...validEnquiry, company_website: 'https://spam.example.com' });
    assert.equal(res.status, 201);
    const after = (await getDb().get('SELECT COUNT(*) AS c FROM enquiries'))?.c ?? 0;
    assert.equal(after, before, 'honeypot submissions must not be persisted');
  });

  it('rate-limits public submissions per IP with 429', async () => {
    resetRateLimitBuckets();
    const limited = createApp(
      loadConfig({
        ...process.env,
        DB_PATH: dbFile,
        NODE_ENV: 'test',
        ENQUIRY_RATE_LIMIT_MAX: '3',
      }),
    );
    for (let i = 0; i < 3; i += 1) {
      const res = await request(limited).post('/api/enquiries').send({ ...validEnquiry, email: `user${i}@example.com` });
      assert.equal(res.status, 201);
    }
    const blocked = await request(limited).post('/api/enquiries').send(validEnquiry);
    assert.equal(blocked.status, 429);
    resetRateLimitBuckets();
  });

  it('rate-limits admin login attempts', async () => {
    resetRateLimitBuckets();
    const limited = createApp(
      loadConfig({
        ...process.env,
        DB_PATH: dbFile,
        NODE_ENV: 'test',
        LOGIN_RATE_LIMIT_MAX: '2',
      }),
    );
    await request(limited).post('/api/admin/login').send({ password: 'wrong' });
    await request(limited).post('/api/admin/login').send({ password: 'wrong' });
    const blocked = await request(limited).post('/api/admin/login').send({ password: 'test-password' });
    assert.equal(blocked.status, 429);
    resetRateLimitBuckets();
  });
});

describe('email notifications (log mode — nothing is sent)', () => {
  it('builds notifications addressed to ADMIN_EMAIL without network I/O', async () => {
    const service = createEmailService(config);
    const lead = (await getDb().get('SELECT * FROM enquiries ORDER BY id DESC LIMIT 1')) as Parameters<
      typeof service.sendNewEnquiryNotification
    >[0];
    const result = await service.sendNewEnquiryNotification(lead);
    assert.equal(result.delivered, false);
    assert.equal(result.mode, 'log');
    assert.equal(result.to, config.adminEmail);
    assert.match(result.subject, /New WebWaale enquiry/);

    const confirmation = await service.sendCustomerConfirmation(lead);
    assert.equal(confirmation.delivered, false);
    assert.equal(confirmation.to, lead.email);
  });
});

describe('database persistence', () => {
  it('keeps enquiries after closing and reopening the database file', async () => {
    await closeDb();
    await initDb(config.dbUrl);
    const res = await request(app).post('/api/enquiries').send(validEnquiry);
    assert.equal(res.status, 201);

    await closeDb();
    await initDb(config.dbUrl);
    const count = (await getDb().get('SELECT COUNT(*) AS c FROM enquiries'))?.c ?? 0;
    assert.ok(count > 0, 'enquiries should survive a database reopen');
  });
});

describe('admin authentication', () => {
  it('rejects unauthenticated access to admin endpoints', async () => {
    const res = await request(app).get('/api/admin/enquiries');
    assert.equal(res.status, 401);
    assert.equal(typeof res.body.error, 'string');
  });

  it('rejects an incorrect password', async () => {
    const res = await request(app).post('/api/admin/login').send({ password: 'wrong-password' });
    assert.equal(res.status, 401);
  });

  it('issues a session cookie for the correct password', async () => {
    const res = await request(app).post('/api/admin/login').send({ password: 'test-password' });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
  });

  it('reports the session via /me', async () => {
    const cookie = await login();
    const authed = await request(app).get('/api/admin/me').set('Cookie', cookie);
    assert.equal(authed.status, 200);
    assert.equal(authed.body.authenticated, true);
  });
});

describe('admin lead management', () => {
  it('lists enquiries with counts and pagination metadata', async () => {
    const cookie = await login();
    const res = await request(app).get('/api/admin/enquiries').set('Cookie', cookie);
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.items));
    assert.equal(typeof res.body.total, 'number');
    assert.equal(typeof res.body.counts.total, 'number');
    assert.equal(typeof res.body.counts.new, 'number');
  });

  it('filters by status and searches', async () => {
    const cookie = await login();
    const created = await request(app)
      .post('/api/enquiries')
      .send({ ...validEnquiry, business_name: 'Zomato Eats', name: 'Zubin Kapoor', email: 'zubin@example.com' });
    assert.equal(created.status, 201);

    const found = await request(app).get('/api/admin/enquiries?search=zomato').set('Cookie', cookie);
    assert.equal(found.status, 200);
    assert.ok(found.body.items.some((e: { business_name: string }) => e.business_name === 'Zomato Eats'));

    const none = await request(app).get('/api/admin/enquiries?search=zzzzzz').set('Cookie', cookie);
    assert.equal(none.body.total, 0);

    const byStatus = await request(app).get('/api/admin/enquiries?status=new').set('Cookie', cookie);
    assert.equal(byStatus.status, 200);
    assert.ok(byStatus.body.items.every((e: { status: string }) => e.status === 'new'));
  });

  it('retrieves a single enquiry by id', async () => {
    const cookie = await login();
    const id = await createEnquiry();
    const res = await request(app).get(`/api/admin/enquiries/${id}`).set('Cookie', cookie);
    assert.equal(res.status, 200);
    assert.equal(res.body.enquiry.id, id);
    assert.equal(res.body.enquiry.email, validEnquiry.email);
  });

  it('rejects invalid enquiry ids', async () => {
    const cookie = await login();
    const res = await request(app).get('/api/admin/enquiries/not-a-number').set('Cookie', cookie);
    assert.equal(res.status, 400);
  });

  it('updates an enquiry status and persists it', async () => {
    const cookie = await login();
    const id = await createEnquiry();

    const patched = await request(app)
      .patch(`/api/admin/enquiries/${id}/status`)
      .set('Cookie', cookie)
      .send({ status: 'qualified' });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.enquiry.status, 'qualified');

    const fetched = await request(app).get(`/api/admin/enquiries/${id}`).set('Cookie', cookie);
    assert.equal(fetched.body.enquiry.status, 'qualified');

    const stats = await request(app).get('/api/admin/stats').set('Cookie', cookie);
    assert.ok(stats.body.qualified > 0);
  });

  it('saves and returns internal notes via PATCH', async () => {
    const cookie = await login();
    const id = await createEnquiry();
    const res = await request(app)
      .patch(`/api/admin/enquiries/${id}`)
      .set('Cookie', cookie)
      .send({ notes: 'Called on Monday — wants a menu page. Follow up Thursday.' });
    assert.equal(res.status, 200);
    assert.match(res.body.enquiry.notes, /Called on Monday/);
    assert.ok(res.body.enquiry.updated_at >= res.body.enquiry.created_at);

    const fetched = await request(app).get(`/api/admin/enquiries/${id}`).set('Cookie', cookie);
    assert.match(fetched.body.enquiry.notes, /Follow up Thursday/);
  });

  it('rejects an invalid status value', async () => {
    const cookie = await login();
    const id = await createEnquiry();
    const res = await request(app)
      .patch(`/api/admin/enquiries/${id}/status`)
      .set('Cookie', cookie)
      .send({ status: 'lost-in-space' });
    assert.equal(res.status, 400);
    assert.ok(res.body.allowed);
  });

  it('returns 404 when updating a missing enquiry', async () => {
    const cookie = await login();
    const res = await request(app)
      .patch('/api/admin/enquiries/999999/status')
      .set('Cookie', cookie)
      .send({ status: 'won' });
    assert.equal(res.status, 404);
  });
});

describe('conversations & AI drafts', () => {
  it('logs an outbound message and lists the conversation', async () => {
    const cookie = await login();
    const id = await createEnquiry();

    const posted = await request(app)
      .post(`/api/admin/enquiries/${id}/messages`)
      .set('Cookie', cookie)
      .send({ content: 'Called customer, discussed menu page.', channel: 'whatsapp' });
    assert.equal(posted.status, 201);
    assert.equal(posted.body.messageRow.direction, 'outgoing');

    const listed = await request(app).get(`/api/admin/enquiries/${id}/messages`).set('Cookie', cookie);
    assert.equal(listed.status, 200);
    assert.equal(listed.body.messages.length, 1);
    assert.equal(listed.body.messages[0].channel, 'whatsapp');
  });

  it('creates an AI-assisted draft reply that is never sent', async () => {
    const cookie = await login();
    const id = await createEnquiry({ ...validEnquiry, name: 'Vikram Singh', business_type: 'salon' });

    const res = await request(app)
      .post(`/api/admin/enquiries/${id}/draft-reply`)
      .set('Cookie', cookie)
      .send({ mode: 'draft' });
    assert.equal(res.status, 201);
    assert.equal(res.body.mode, 'draft');
    assert.equal(res.body.draft.status, 'draft');
    assert.match(res.body.draft.content, /Vikram/);

    const listed = await request(app).get(`/api/admin/enquiries/${id}/messages`).set('Cookie', cookie);
    const draft = listed.body.messages.find((m: { status: string }) => m.status === 'draft');
    assert.ok(draft, 'draft should appear in the conversation log');
    assert.equal(draft.direction, 'outgoing');
  });

  it('rejects a draft for a missing lead', async () => {
    const cookie = await login();
    const res = await request(app).post('/api/admin/enquiries/999999/draft-reply').set('Cookie', cookie).send({});
    assert.equal(res.status, 404);
  });
});

describe('CSV export', () => {
  it('exports leads as CSV with a header row', async () => {
    const cookie = await login();
    const res = await request(app).get('/api/admin/enquiries/export.csv').set('Cookie', cookie);
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/csv/);
    const lines = res.text.split('\r\n');
    assert.match(lines[0], /^id,name,business_name,email,phone,business_type,package,source,status,message,notes,created_at,updated_at$/);
    assert.ok(lines.length > 1);
    assert.match(res.text, /Priya Café/);
  });

  it('rejects unauthenticated export', async () => {
    const res = await request(app).get('/api/admin/enquiries/export.csv');
    assert.equal(res.status, 401);
  });

  it('neutralizes spreadsheet formula injection in exported cells', async () => {
    const cookie = await login();
    await createEnquiry({ ...validEnquiry, name: '=HYPERLINK("http://evil.example")' });
    const res = await request(app).get('/api/admin/enquiries/export.csv').set('Cookie', cookie);
    assert.equal(res.status, 200);
    assert.ok(res.text.includes("'=HYPERLINK"), 'formula-leading cells must be quoted as text');
  });
});

describe('inbound email (webhook — PLANNED until configured)', () => {
  const emailPayload = {
    from: 'customer@reply.example',
    fromName: 'Ravi Kumar',
    subject: 'Re: your WebWaale enquiry',
    body: 'Yes please, let us go ahead with the growth package.',
    externalMessageId: 'mail.test-456',
  };

  it('returns 501 when the integration is not configured', async () => {
    const res = await request(app).post('/api/webhooks/email').send(emailPayload);
    assert.equal(res.status, 501);
    assert.match(res.body.error, /not configured/i);
  });

  it('rejects unsigned payloads when configured', async () => {
    const configured = createApp(
      loadConfig({ ...process.env, DB_PATH: dbFile, NODE_ENV: 'test', EMAIL_WEBHOOK_SECRET: 'email-secret' }),
    );
    const res = await request(configured).post('/api/webhooks/email').send(emailPayload);
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid signature/i);
  });

  it('stores a signed inbound email as a lead + conversation + draft', async () => {
    const configured = createApp(
      loadConfig({ ...process.env, DB_PATH: dbFile, NODE_ENV: 'test', EMAIL_WEBHOOK_SECRET: 'email-secret' }),
    );
    const raw = JSON.stringify(emailPayload);
    const signature = crypto.createHmac('sha256', 'email-secret').update(raw).digest('hex');
    const res = await request(configured)
      .post('/api/webhooks/email')
      .set('Content-Type', 'application/json')
      .set('X-WebWaale-Signature', signature)
      .send(raw);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.received, true);
    assert.equal(res.body.draftCreated, true);
    assert.equal(res.body.mode, 'draft');

    const lead = (await getDb().get(
      "SELECT * FROM enquiries WHERE email = 'customer@reply.example'",
    )) as {
      id: number;
      source: string;
    };
    assert.ok(lead, 'lead should be created from the inbound email');
    assert.equal(lead.source, 'other');

    const messages = (await getDb().all(
      'SELECT * FROM messages WHERE lead_id = ? ORDER BY id',
      lead.id,
    )) as { channel: string; direction: string; status: string }[];
    assert.equal(messages.length, 2, 'incoming message + AI draft');
    assert.equal(messages[0].channel, 'email');
    assert.equal(messages[0].direction, 'incoming');
    assert.equal(messages[1].status, 'draft');
  });

  it('associates a reply with an existing lead by sender email', async () => {
    const cookie = await login();
    const created = await request(app)
      .post('/api/enquiries')
      .send({ ...validEnquiry, email: 'existing@example.com', name: 'Existing Customer' });
    assert.equal(created.status, 201);

    const configured = createApp(
      loadConfig({ ...process.env, DB_PATH: dbFile, NODE_ENV: 'test', EMAIL_WEBHOOK_SECRET: 'email-secret' }),
    );
    const raw = JSON.stringify({ ...emailPayload, from: 'existing@example.com' });
    const signature = crypto.createHmac('sha256', 'email-secret').update(raw).digest('hex');
    const res = await request(configured)
      .post('/api/webhooks/email')
      .set('Content-Type', 'application/json')
      .set('X-WebWaale-Signature', signature)
      .send(raw);
    assert.equal(res.status, 200);
    assert.equal(res.body.leadId, created.body.enquiry.id, 'must reuse the existing lead');

    const count = (await getDb().get('SELECT COUNT(*) AS c FROM enquiries WHERE email = ?', 'existing@example.com')) as {
      c: number;
    };
    assert.equal(count.c, 1, 'no duplicate lead created');
  });
});

describe('send-approved-reply (Approval mode)', () => {
  it('stores a pending reply in log mode and reports NOT delivered', async () => {
    const cookie = await login();
    const id = await createEnquiry({ ...validEnquiry, name: 'Reply Test' });
    const res = await request(app)
      .post(`/api/admin/enquiries/${id}/send-reply`)
      .set('Cookie', cookie)
      .send({ content: 'Hi Priya, thanks for your patience — yes, the growth package includes a menu page.' });
    assert.equal(res.status, 202);
    assert.equal(res.body.delivered, false);
    assert.match(res.body.message, /not configured/i);
    assert.equal(res.body.messageRow.status, 'pending');
    assert.equal(res.body.messageRow.direction, 'outgoing');
    assert.equal(res.body.messageRow.channel, 'email');
  });

  it('rejects replies to leads without an email address', async () => {
    const cookie = await login();
    // Insert a lead directly (the public API would reject an empty email).
    const row = await getDb().run(
      "INSERT INTO enquiries (name, business_name, email, phone, business_type, package, message, status) VALUES ('No Mail', 'No Mail Co', '', '9876543210', 'other', 'not_sure', '', 'new')",
    );
    const id = Number(row.lastInsertRowid);
    const res = await request(app)
      .post(`/api/admin/enquiries/${id}/send-reply`)
      .set('Cookie', cookie)
      .send({ content: 'hello' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /no email/i);
  });

  it('rejects empty reply content', async () => {
    const cookie = await login();
    const id = await createEnquiry();
    const res = await request(app)
      .post(`/api/admin/enquiries/${id}/send-reply`)
      .set('Cookie', cookie)
      .send({ content: '   ' });
    assert.equal(res.status, 400);
  });

  it('requires authentication', async () => {
    const id = await createEnquiry();
    const res = await request(app)
      .post(`/api/admin/enquiries/${id}/send-reply`)
      .send({ content: 'hello' });
    assert.equal(res.status, 401);
  });
});

describe('email header injection defense (CRLF sanitization)', () => {
  it('strips CR/LF from single-line fields before they reach email headers', async () => {
    const res = await request(app)
      .post('/api/enquiries')
      .send({ ...validEnquiry, name: 'Bob\r\nBcc: attacker@evil.com' });
    assert.equal(res.status, 201);
    const row = (await getDb().get('SELECT name FROM enquiries WHERE id = ?', res.body.enquiry.id)) as {
      name: string;
    };
    assert.ok(!/\r|\n/.test(row.name), 'stored name must not contain CR or LF');
    // The injection vector (a line break) is gone; the payload collapses to
    // plain text "Bob Bcc: attacker@evil.com" which cannot add headers.
    assert.ok(row.name.includes('Bob'));
    assert.ok(!row.name.includes('\r\n'));
  });

  it('sanitizes subjects built from lead data even for bypass paths', async () => {
    const service = createEmailService(config);
    const hostile = {
      ...(await getDb().get('SELECT * FROM enquiries ORDER BY id DESC LIMIT 1')),
      name: 'Eve\r\nBcc: x@y.com',
    } as Parameters<typeof service.sendNewEnquiryNotification>[0];
    const notification = await service.sendNewEnquiryNotification(hostile);
    assert.ok(!/\r|\n/.test(notification.subject), 'subject must be CRLF-free');
    // CRLF is the header-injection primitive; without it the value is inert.
    assert.ok(notification.subject.includes('Eve'));
  });
});

describe('WhatsApp webhook (official Meta Cloud API)', () => {
  const waPayload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '1234567890',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '15550012345', phone_number_id: '123' },
              contacts: [{ profile: { name: 'Anita Desai' }, wa_id: '919876543219' }],
              messages: [
                { from: '919876543219', id: 'wamid.test123', timestamp: '1700000000', type: 'text', text: { body: 'Hi, how much for a restaurant website?' } },
              ],
            },
          },
        ],
      },
    ],
  };

  it('returns 501 when the integration is not configured', async () => {
    const res = await request(app).post('/api/webhooks/whatsapp').send(waPayload);
    assert.equal(res.status, 501);
    assert.match(res.body.error, /not configured/i);
  });

  it('verifies the URL handshake when configured', async () => {
    const configured = createApp(
      loadConfig({ ...process.env, DB_PATH: dbFile, NODE_ENV: 'test', WHATSAPP_WEBHOOK_SECRET: 'secret', WHATSAPP_VERIFY_TOKEN: 'verify-token' }),
    );
    const res = await request(configured)
      .get('/api/webhooks/whatsapp')
      .query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-token', 'hub.challenge': 'challenge-123' });
    assert.equal(res.status, 200);
    assert.equal(res.text, 'challenge-123');
  });

  it('rejects unsigned payloads', async () => {
    const configured = createApp(
      loadConfig({ ...process.env, DB_PATH: dbFile, NODE_ENV: 'test', WHATSAPP_WEBHOOK_SECRET: 'secret', WHATSAPP_VERIFY_TOKEN: 'verify-token' }),
    );
    const res = await request(configured).post('/api/webhooks/whatsapp').send(waPayload);
    assert.equal(res.status, 400);
    assert.match(res.body.error, /Invalid signature/i);
  });

  it('stores a signed inbound message as a lead + conversation', async () => {
    const configured = createApp(
      loadConfig({ ...process.env, DB_PATH: dbFile, NODE_ENV: 'test', WHATSAPP_WEBHOOK_SECRET: 'secret', WHATSAPP_VERIFY_TOKEN: 'verify-token' }),
    );
    const raw = JSON.stringify(waPayload);
    const signature = 'sha256=' + crypto.createHmac('sha256', 'secret').update(raw).digest('hex');
    const res = await request(configured)
      .post('/api/webhooks/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', signature)
      .send(raw);
    assert.equal(res.status, 200);
    assert.equal(res.body.received, 1);

    const lead = (await getDb().get(
      "SELECT * FROM enquiries WHERE phone = '9876543219'",
    )) as {
      id: number;
      source: string;
      status: string;
    };
    assert.ok(lead, 'lead should be created from the WhatsApp message');
    assert.equal(lead.source, 'whatsapp');
    assert.equal(lead.status, 'new');

    const message = (await getDb().get('SELECT * FROM messages WHERE lead_id = ?', lead.id)) as {
      channel: string;
      direction: string;
      external_message_id: string;
    };
    assert.equal(message.channel, 'whatsapp');
    assert.equal(message.direction, 'incoming');
    assert.equal(message.external_message_id, 'wamid.test123');
  });
});

describe('production configuration guard', () => {
  const prodBase = {
    ...process.env,
    NODE_ENV: 'production',
    ADMIN_PASSWORD: 's3cure-prod-password',
    AUTH_SECRET: 'a-long-random-secret-value-for-prod-only',
  };
  const prodStorage = {
    DATABASE_URL: 'postgresql://postgres:password@db.example.supabase.co:5432/postgres',
    SUPABASE_URL: 'https://xyz.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key-123',
  };

  it('refuses to start in production with default admin credentials', () => {
    assert.throws(
      () => loadConfig({ ...process.env, NODE_ENV: 'production' }),
      /ADMIN_PASSWORD|AUTH_SECRET/,
      'production startup must fail when dev defaults are in use',
    );
  });

  it('refuses to start in production without a hosted PostgreSQL database', () => {
    assert.throws(
      () => loadConfig({ ...prodBase }),
      /DATABASE_URL/,
      'production startup must fail when DATABASE_URL is missing',
    );
  });

  it('refuses to start in production with a local file database', () => {
    assert.throws(
      () => loadConfig({ ...prodBase, DATABASE_URL: 'file:./data/webwaale.db' }),
      /DATABASE_URL/,
      'production startup must fail when DATABASE_URL is not PostgreSQL',
    );
  });

  it('refuses to start in production without Supabase upload storage', () => {
    assert.throws(
      () => loadConfig({ ...prodBase, DATABASE_URL: prodStorage.DATABASE_URL }),
      /SUPABASE/,
      'production startup must fail when Supabase storage credentials are missing',
    );
  });

  it('starts in production when strong secrets + hosted storage are provided', () => {
    const cfg = loadConfig({ ...prodBase, ...prodStorage });
    assert.equal(cfg.env, 'production');
    assert.equal(cfg.adminPassword, 's3cure-prod-password');
    assert.equal(cfg.databaseUrl, prodStorage.DATABASE_URL);
    assert.equal(cfg.uploadsProvider, 'supabase');
    assert.equal(cfg.supabase.storageBucket, 'webwaale-assets');
    assert.ok(cfg.clientOrigins.length > 0, 'CORS origins always include the public URL');
  });
});

describe('webhook dedupe by provider message id', () => {
  it('does not store a duplicate inbound email for a retried webhook', async () => {
    const configured = createApp(
      loadConfig({ ...process.env, DB_PATH: dbFile, NODE_ENV: 'test', EMAIL_WEBHOOK_SECRET: 'email-secret' }),
    );
    const payload = {
      from: 'dedupe@example.com',
      subject: 'Re: enquiry',
      body: 'Hello again',
      externalMessageId: 'mail.dedupe-1',
    };
    const sign = (raw: string) => crypto.createHmac('sha256', 'email-secret').update(raw).digest('hex');
    const raw = JSON.stringify(payload);
    const first = await request(configured)
      .post('/api/webhooks/email')
      .set('Content-Type', 'application/json')
      .set('X-WebWaale-Signature', sign(raw))
      .send(raw);
    assert.equal(first.status, 200);
    const retried = await request(configured)
      .post('/api/webhooks/email')
      .set('Content-Type', 'application/json')
      .set('X-WebWaale-Signature', sign(raw))
      .send(raw);
    assert.equal(retried.status, 200);
    assert.equal(retried.body.messageId, -1, 'retried delivery must be skipped');

    const count = (await getDb().get(
      "SELECT COUNT(*) AS c FROM messages WHERE external_message_id = 'mail.dedupe-1'",
    )) as { c: number };
    assert.equal(count.c, 1, 'exactly one message stored for the provider id');
  });
});

describe('unknown routes & error handling', () => {
  it('returns JSON 404 for unknown API routes', async () => {
    const res = await request(app).get('/api/definitely-not-a-route');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Not found.' });
  });

  it('never leaks internal error details', async () => {
    const res = await request(app)
      .post('/api/enquiries')
      .set('Content-Type', 'application/json')
      .send('{"name": ');
    assert.equal(res.status, 400);
    assert.ok(!JSON.stringify(res.body).match(/stack|at /i));
  });
});
