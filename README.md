# WebWaale

**Professional websites for Indian small businesses — without the agency price tag.**

WebWaale is a full-stack MVP for a fictional Indian small-business website development
company. It combines a polished, conversion-focused marketing site with a real backend:
a lead-management admin dashboard, a working contact form, email notification plumbing,
and clean extension points for WhatsApp Business, AI-assisted drafting and customer
conversations.

> **Honest status labels used throughout this README:**
> `IMPLEMENTED` = built and tested now · `CONFIGURED` = wired but needs your credentials ·
> `PLANNED` = architecture ready, not connected. Nothing here claims to work unless it does.

---

## Technology stack

| Layer     | Choice                                                              |
| --------- | ------------------------------------------------------------------- |
| Frontend  | React 18 + Vite 5 + TypeScript, React Router, lucide-react icons    |
| Backend   | Node.js + Express 4 + TypeScript                                    |
| Database  | SQLite (local `file:` in dev/tests) via `@libsql/client`; **Supabase PostgreSQL** (`DATABASE_URL`) in production via `pg` — one portable SQL layer for both |
| Email     | Nodemailer (SMTP) behind a provider abstraction (`IMPLEMENTED` log mode / `CONFIGURED` SMTP) |
| Testing   | Backend: `node:test` + supertest · Frontend: Vitest + Testing Library |
| Fonts     | Self-hosted variable fonts (Fraunces + Manrope) — zero external requests |

No paid services are required to run the project locally.

## Project structure

```
webwaale/
├── client/                  # React + Vite frontend
│   ├── public/              # favicon, robots.txt, sitemap.xml, manifest, OG image
│   ├── scripts/finalize-seo.mjs   # injects the real site URL into static SEO files at build
│   ├── src/
│   │   ├── api/client.ts    # typed fetch wrapper (single API client)
│   │   ├── lib/             # content.ts (pricing/FAQs/showcase), settings.ts (contact details), analytics.ts
│   │   ├── components/      # landing sections, navbar, footer, contact form, admin
│   │   ├── pages/           # LandingPage, AdminPage, NotFound
│   │   └── styles/          # design tokens + global/landing/admin CSS
│   └── tests/               # Vitest + Testing Library
├── server/                  # Express backend (SQLite locally, Supabase PostgreSQL in prod)
│   ├── src/
│   │   ├── config.ts        # all env-driven configuration
│   │   ├── db.ts            # dual-dialect driver (SQLite + PostgreSQL) + migrations
│   │   ├── routes/          # health, enquiries, admin, webhooks
│   │   ├── services/        # enquiryService (CRM), emailService, whatsappService, aiService
│   │   ├── validation/      # server-side enquiry validation
│   │   └── middleware/      # errorHandler, rateLimit
│   └── tests/api.test.ts    # node:test + supertest
├── scripts/make-source-package.mjs  # npm run package:source (shareable archive)
├── .env.example             # all environment variables documented
└── README.md
```

## Prerequisites

- **Node.js ≥ 23.4** (no compilation needed; the database driver is pure JS)
- npm ≥ 10
- No database server, no API keys required for local development

## Installation

```bash
npm install            # installs server + client workspaces
cp .env.example .env   # optional — defaults work out of the box
```

## Environment variables

All configuration lives in `.env` (never committed). See `.env.example` for the full list
with comments. Key ones:

| Variable                    | Default              | Purpose                                              |
| --------------------------- | -------------------- | ---------------------------------------------------- |
| `PORT`                      | `4000`               | API port                                             |
| `DB_PATH`                   | `./data/webwaale.db` | Local SQLite file (dev/tests only)                  |
| `DATABASE_URL`              | —                    | Supabase PostgreSQL connection string (production)   |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | — | Supabase project + private Storage (production) |
| `ADMIN_PASSWORD`            | `webwaale-dev`       | Admin dashboard password (**change it**)             |
| `AUTH_SECRET`               | dev value            | HMAC secret for admin session cookies (**change it**) |
| `ADMIN_EMAIL`               | `dsouzajovan7@gmail.com` | Central business inbox for all notifications    |
| `EMAIL_PROVIDER`            | `log`                | `log` (dev) or `smtp` (real mail)                    |
| `SMTP_HOST/PORT/USER/PASSWORD` | —                | SMTP relay settings (only when `EMAIL_PROVIDER=smtp`) |
| `AUTOMATION_MODE`           | `draft`              | `draft` / `approval` / `automated` — see AI section   |
| `EMAIL_WEBHOOK_SECRET`      | empty                | Signs inbound email webhooks (empty = endpoint disabled) |
| `WHATSAPP_WEBHOOK_SECRET`   | empty                | Meta webhook signature secret (empty = webhook disabled) |
| `WHATSAPP_VERIFY_TOKEN`     | empty                | Meta webhook URL verification token                   |
| `ENQUIRY_RATE_LIMIT_MAX`    | `10`                 | POST /api/enquiries per IP per 10 min                |
| `LOGIN_RATE_LIMIT_MAX`      | `5`                  | POST /api/admin/login attempts per IP per 10 min     |
| `VITE_SITE_URL` (client)    | `https://webwaale.in`| Canonical/OG/sitemap URLs                            |
| `PUBLIC_URL`                | `http://localhost:4000` | Absolute links inside emails                       |

## Database

Locally the database is SQLite at `server/data/webwaale.db` (auto-created, Git-ignored).
In production it is **Supabase PostgreSQL** — the engine is chosen purely by the connection
URL, so the same code runs everywhere:

- Local dev / tests → a plain `file:` SQLite file via `@libsql/client`.
- Production → **Supabase PostgreSQL** via `DATABASE_URL` (node-postgres connection pool).
  SQL is written in a portable dialect and translated automatically for Postgres
  (`?` → `$1..$n`, ISO-8601 UTC timestamps), with separate migration sets per engine.

Schema is managed by versioned migrations in `server/src/db.ts` — a fresh checkout
initializes itself and existing databases upgrade in place. On Postgres, **RLS + Storage
policies come from `supabase/schema.sql`** (run once in the Supabase SQL Editor).

Uploaded assets follow the same pattern via the upload store: local disk in dev, and a
**private Supabase Storage bucket** (`SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`) in
production — bytes never touch the host filesystem.

**Tables**

- `enquiries` — the lead/CRM table: `id, name, business_name, email, phone, business_type,
  package, message, source, notes, utm, status, created_at, updated_at`
  - Statuses: `new, contacted, qualified, proposal_sent, won, lost, archived`
  - `source`: `website, whatsapp, google, instagram, referral, direct, other`
- `messages` — unified conversation log: `id, lead_id (FK), channel (website/email/whatsapp/manual),
  direction (incoming/outgoing), content, status, external_message_id, created_at`
- `onboarding_forms` — one per lead: token hash/prefix/cipher, package, status, answers (JSON), timestamps
- `onboarding_assets` — uploaded file metadata (bytes live in the private Storage bucket)
- `schema_migrations` — migration bookkeeping

**Backup & restore**

```bash
# LOCAL ONLY (dev): the database is a single file (plus WAL/SHM files).
cp server/data/webwaale.db backups/$(date +%F).db
# To restore: stop the server, replace the file, start it again.
# Or export everything from the admin dashboard → "Export CSV".
# PRODUCTION (Supabase): use Dashboard → Database → Backups.
```

## Development

```bash
npm run dev          # starts API (tsx watch) + Vite dev server with /api proxy
```

- Frontend: http://localhost:5173
- API: http://localhost:4000/api/health
- Admin: http://localhost:5173/admin (password: `ADMIN_PASSWORD`, default `webwaale-dev`)

## Testing

```bash
npm test             # backend (node:test + supertest) then frontend (Vitest)
npm run test:server  # backend only
npm run test:client  # frontend only
```

Backend coverage: health, valid/invalid enquiries, validation limits, phone formats,
malformed JSON, oversized bodies, honeypot spam handling, rate limiting (429s), email log
mode, database persistence across reopen, admin auth, search/filter, status + notes
updates, conversation messages, AI drafts, CSV export, WhatsApp webhook (disabled 501 /
handshake / bad signature / signed inbound), unknown routes, no stack leaks.

## Production build

```bash
npm run build        # typechecks + compiles server, builds + minifies client, finalizes SEO files
npm start            # single process: Express serves the built client + API on :4000
```

After the build, visit http://localhost:4000 — the site, admin (`/admin`) and API are all
served from one process. `dist/robots.txt` and `dist/sitemap.xml` get the real
`VITE_SITE_URL` injected at build time.

## Public website

- Hero, trust section, services, how-it-works, showcase (clearly fictional projects),
  pricing (indicative, editable in `client/src/lib/content.ts`), sample testimonials
  (clearly labelled fictional), FAQ accordion, contact form, footer.
- **Contact details are centralized in `client/src/lib/settings.ts`:** phone/WhatsApp
  `+91 89766 35392` (`tel:` + `wa.me` links). The business inbox
  (`dsouzajovan7@gmail.com`) is deliberately **not** displayed publicly — customers reach
  WebWaale by phone, WhatsApp or the form.
- SEO: descriptive title/meta, canonical + Open Graph + Twitter cards (driven by
  `VITE_SITE_URL`), JSON-LD `ProfessionalService` schema, `robots.txt`, `sitemap.xml`,
  web manifest, semantic HTML, `prefers-reduced-motion` support, keyboard-accessible
  accordion and admin table.

## Contact form flow

```
Customer submits → client validation → POST /api/enquiries
  → rate limit → honeypot check → server validation
  → persisted in the database (SQLite locally / Supabase PostgreSQL in prod)
  → admin email notification (ADMIN_EMAIL)
  → customer confirmation email (only when email is actually configured)
  → success panel shown to the customer (never faked)
```

The form has validation, loading, success and error states, plus a hidden honeypot field
and server-side rate limiting. Submissions that trip the honeypot get a convincing success
response but are **never stored** and never emailed.

## Admin dashboard

Local admin at `/admin` (single shared password from `ADMIN_PASSWORD` — development MVP;
strengthen before public deployment). Features:

- Stat cards: total / new / contacted / qualified / won leads
- Filter tabs per status, debounced search (name, business, email, phone, notes)
- Lead detail modal: full details, source, created/updated timestamps
- Status pipeline: New → Contacted → Qualified → Proposal Sent → Won / Lost / Archived
- Internal notes (saved via PATCH), conversation timeline (website/WhatsApp/email/manual)
- **AI draft reply** button — generates a review-only draft, nothing is sent
- **Send reply** composer (Approval mode) — the *only* place an outgoing reply to a
  customer can be sent. It emails the lead and stores the message; in log mode it is
  stored as `pending` and reported honestly as **not delivered**
- **Export CSV** of all leads

## Client onboarding system

**IMPLEMENTED** — the full `Lead → Secure Client Form → Complete Requirements → Admin
Submission → AI-Ready Brief` workflow described in the business requirements.

### Workflow

```
Customer enquires → admin picks the package (Essential / Growth / Business)
→ private onboarding link created (crypto-random token, expiring)
→ admin emails or WhatsApps the link to the customer (Send Invite)
→ customer opens the link (no login), sees only their own form
→ completes a step-by-step questionnaire with autosave
→ uploads logo/assets (drag & drop, previews)
→ reviews a summary screen → Submit Requirements
→ WebWaale notified at ONBOARDING_NOTIFY_EMAIL (jovandsouza5@gmail.com)
→ admin dashboard shows the submission with a direct link
→ "Copy Requirements" produces an AI-ready brief for ChatGPT/Echelon
```

### Packages

- **Essential** — business info, branding, pages, services, contact info, colours,
  logo, images, content, social links, basic contact form. No advanced backend
  questions shown.
- **Growth** — everything in Essential plus dynamically revealed questions for
  advanced forms, lead capture, bookings/appointments, integrations, email/WhatsApp
  notifications, analytics, SEO, CMS, automation, dashboards.
- **Business** — the complete ₹30,000+ questionnaire: business details, branding,
  typography, design references (love/dislike/competitors), full services list
  (per-service name/description/pricing/benefits/process/CTA), functionality
  (payments, memberships, accounts, dashboards, calculators, e-commerce,
  multilingual…), automation, integrations, SEO, content responsibility
  (client-provided vs WebWaale-provided), conversion actions, domain/existing
  website, design style + feeling, special instructions.

The questionnaire is data-driven (`client/src/lib/onboarding/schema.ts`) with
conditional questions — e.g. selecting *Bookings* reveals appointment/calendar
questions, *E-commerce* reveals store/payment questions, *Multilingual* asks which
languages. It is split into 12 steps with a progress indicator, tooltips, optional vs
required markers, and a final review screen.

### Security

- **Private links:** 256-bit random tokens (URL-safe), never predictable IDs. The raw
  token is returned exactly once at creation; the stored copy is AES-256-GCM encrypted
  (keyed by `AUTH_SECRET`). Tokens expire (`ONBOARDING_TOKEN_TTL_DAYS`) and can be
  revoked. Unknown token → 404, revoked → 410, expired → 410.
- **No IDOR:** every public endpoint is authorised by the token alone; a customer can
  only ever reach their own form, answers and uploads. Server-side checks on every
  request — hidden frontend fields are never trusted.
- **Uploads:** content is validated by magic bytes, not extensions — only PNG, JPG,
  WEBP, GIF, PDF and script-free SVG pass. Executable SVGs (scripts, event handlers,
  external refs, XXE) are rejected. Files are stored under random UUID names in
  per-form directories; original filenames are sanitized (path traversal / filename
  injection neutralized). SVG/PDF are always served as downloads, never inline.
  Size cap (5 MB) + per-form asset cap + per-IP rate limits.
- **Data:** onboarding pages set `noindex, nofollow`; assets are served only to the
  token holder or an authenticated admin session; submissions are not in analytics;
  all stored text is sanitized and length-capped server-side.
- **CSRF/XSS:** admin routes require the HMAC-signed session; all rendering escapes
  user content.

### Database

New tables (migration v3, applied automatically):

- `onboarding_forms` — `id, lead_id (FK → enquiries), token_prefix, token_hash,
  token_cipher (AES-256-GCM), package, status, expires_at, revoked_at, sent_at,
  opened_at, submitted_at, answers (JSON), timestamps`
- `onboarding_assets` — `id, form_id (FK), kind (logo|asset), original_name,
  stored_name, mime, size, created_at`

Submission statuses: `not_sent → sent → opened → in_progress → submitted →
under_review → approved → in_development → complete`.

### Email

- **Invitation** (`send-invite` from the admin): professional email with the private
  link addressed to the lead's email (log mode until SMTP is configured).
- **Submission notification**: sent to `ONBOARDING_NOTIFY_EMAIL`
  (default `jovandsouza5@gmail.com`) when a customer submits, with customer name,
  business, package and a direct admin link to the submission. Raw tokens are never
  included in emails or logs.

### Admin

- The leads table shows an **Onboarding** column (status + Open Submission).
- The lead modal has an onboarding panel: create a form (choose package), copy the
  private link, send the invitation email, change status, revoke the link, delete
  assets.
- **Open Submission** shows the complete questionnaire exactly as submitted:
  customer, contact, package, answers, colour swatches + HEX codes, uploaded logo and
  assets, design references, functionality/integrations/SEO/content, timestamps.
- **Copy Requirements** button generates a clean AI-ready brief (MUST HAVE / SHOULD
  HAVE / NICE TO HAVE / CLIENT PROVIDED / WEBWAALE PROVIDED / TECHNICAL structure)
  with no passwords, tokens or internal data — paste it straight into ChatGPT/Echelon
  and say "build this customer's website".

### Testing

Server suite covers token creation/listing/revocation/expiry, unknown-token 404,
IDOR attempts, submit validation per package, colour hex validation, upload magic-byte
acceptance and rejection, oversized files, asset removal and admin views
(`server/tests/onboarding.test.ts`). The client builds with `npm run build` and the
wizard/admin flows were verified in a live browser.

## Email architecture

```
Customer enquiry → backend → database → EmailService → ADMIN_EMAIL (dsouzajovan7@gmail.com)
```

- `IMPLEMENTED`: `server/src/services/emailService.ts` with a provider abstraction.
  - **Log mode** (default, `EMAIL_PROVIDER=log`): writes the exact message that *would* be
    sent to `server/data/email.log` + console. Zero network I/O. Great for local dev and tests.
  - **SMTP mode** (`EMAIL_PROVIDER=smtp` + `SMTP_*`): sends real mail via Nodemailer,
    compatible with Gmail SMTP, Resend, Postmark, Brevo, Zoho, etc.
- **Recommended provider:** an SMTP relay you already control or a transactional provider
  like Resend/Brevo/Postmark — all of them work through the existing `smtp` provider with
  no code changes. Gmail SMTP works for low volume but is not recommended for production
  (sending limits, "sent on behalf of" headers).
- **What reaches `dsouzajovan7@gmail.com`:** new-lead notifications (name, business, phone,
  email, type, package, message, source, time, admin link), and any future admin alerts,
  follow-up and AI-escalation notifications should be added to `emailService.ts` addressed
  to `config.adminEmail`.
- **Customer confirmations** are built and sent through the same service — they will only
  actually arrive once `EMAIL_PROVIDER=smtp` is configured with real credentials.
- **Inbound email (customer replies) — `CONFIGURED`, needs a provider:**
  `POST /api/webhooks/email` is implemented and tested (HMAC-verified via
  `X-WebWaale-Signature`; disabled/501 until `EMAIL_WEBHOOK_SECRET` is set).
  `server/src/services/inboundEmailService.ts` receives a provider-agnostic payload
  (`{ from, fromName?, subject?, body, externalMessageId? }`), finds or creates the lead
  by sender email, stores the message with channel `email` / direction `incoming`, and
  auto-creates an AI draft in draft/approval mode. Duplicate webhook retries are
  deduped by provider message id. To go live, point Gmail IMAP, Resend, Postmark or
  Mailgun inbound routes at `https://your-domain/api/webhooks/email` and set
  `EMAIL_WEBHOOK_SECRET`.
- **Approval-mode sending — `IMPLEMENTED`:** `POST /api/admin/enquiries/:id/send-reply`
  sends a human-approved reply to the lead's email and stores it in the conversation.
  It is the only send path and is always gated behind the authenticated admin action.

### Gmail SMTP (quick start)

Gmail SMTP is already wired in and pre-configured in `.env`. Three steps:

1. **Enable 2-Step Verification** on the Google account (Security settings).
2. **Create an App Password** at https://myaccount.google.com/apppasswords (App name: `WebWaale`).
3. **Paste the 16-character App Password** into `SMTP_PASSWORD=` in `.env`, then run:

```bash
npm run email:test -w server
```

If it prints `✅ Test email delivered`, you're done — new leads will email
`dsouzajovan7@gmail.com` and customers will get confirmations automatically.

Notes:
- Gmail **requires an App Password** (a normal Gmail password fails with `535`).
- Gmail **rewrites the From address** to your Gmail account, so `EMAIL_FROM` is
  set to the Gmail address — recipients see `WebWaale <dsouzajovan7@gmail.com>`.
- Free Gmail limits ≈ 500 messages/day; use a transactional provider (Resend/
  Postmark/Brevo) via the same `EMAIL_PROVIDER=smtp` config at higher volume.
- If Gmail blocks the sign-in, visit https://accounts.google.com/DisplayUnlockCaptcha

## WhatsApp Business architecture

`PLANNED — not connected.` The backend has a complete, safe scaffold:

- `POST /api/webhooks/whatsapp` — Meta Cloud API inbound. **Disabled (501) until
  `WHATSAPP_WEBHOOK_SECRET` is set**; when set, every payload is verified against
  `X-Hub-Signature-256` (HMAC-SHA256, timing-safe) before processing.
- `GET /api/webhooks/whatsapp` — Meta URL verification handshake (uses
  `WHATSAPP_VERIFY_TOKEN`).
- `server/src/services/whatsappService.ts` — parses inbound messages, find-or-creates a
  lead by phone, stores each message with channel `whatsapp`, direction `incoming`, and the
  provider message ID.

**What it eventually needs from you (Meta Business setup):**

1. Meta Business account + a WhatsApp Business number you own (8976635392)
2. A Meta Developer app with the WhatsApp product and a system user token
3. Message templates approved by Meta (only needed for outbound business-initiated messages)
4. A public **HTTPS** endpoint (webhooks are rejected without HTTPS)
5. Set `WHATSAPP_WEBHOOK_SECRET` (+ `WHATSAPP_VERIFY_TOKEN`) and point Meta at
   `https://your-domain/api/webhooks/whatsapp`

**Can be tested locally:** webhook signature logic, lead creation, message storage (the
test suite does exactly this with a mock payload). **Requires deployment:** receiving real
Meta traffic and sending replies.

## AI / automation architecture

`PLANNED` — no AI provider is connected, and **no AI message is ever sent to a customer**.

- `server/src/services/aiService.ts` generates **deterministic, rule-based draft replies**
  (no external API, no key) so the approval workflow is real without any AI cost.
- Operating modes (env `AUTOMATION_MODE`, default `draft`):
  - **`draft`** — AI creates drafts for review; nothing is ever sent.
  - **`approval`** — inbound messages auto-create drafts; a human approves + sends
    via the admin "Send reply" composer (the only send path).
  - **`automated`** — reserved for future explicit enabling. **This MVP never
    auto-sends regardless of the value**; sending always requires the human action.
- Admin UI: "AI draft reply" creates a draft in the conversation log, clearly marked
  `draft — not sent`. The "Send reply" composer is the approval gate.
- Swapping in a real LLM later = replacing `generateDraftReply()`; the surrounding
  workflow stays identical. A future automation worker would be the only component allowed
  to actually send, under explicit permissions.

## Security

- No secrets in source. `.env` is Git-ignored; `.env.example` has placeholders only.
- **Production fail-fast:** `loadConfig()` refuses to start with `NODE_ENV=production`
  while `ADMIN_PASSWORD`/`AUTH_SECRET` are still the known dev defaults — a deployed
  instance can never silently run with a public admin password.
- Server-side validation with length limits; input sanitization; no raw SQL interpolation
  (all queries parameterized); `node:sqlite` is not exposed to the frontend.
- **Email header injection defense:** single-line form fields are CR/LF-stripped
  (`sanitizeLine`), and `emailService` applies a final `safeHeader()` gate to every
  subject/recipient — no customer input can reach SMTP headers.
- Honeypot field, per-IP rate limiting on the public form and admin login, 50 kB body limit.
- Admin: single shared password (dev MVP), HMAC-signed expiring HttpOnly/SameSite=Lax
  cookie (`Secure` added automatically in production), timing-safe comparisons, login
  rate limiting. **Before public deployment: replace with per-user accounts.**
- CORS restricted to `CLIENT_ORIGIN` + `PUBLIC_URL` (never `*`); `X-Content-Type-Options`, `X-Frame-Options`,
  `Referrer-Policy` headers; no stack traces in error responses; webhook endpoints return
  501 until explicitly configured; inbound webhook payloads are HMAC-verified and deduped
  by provider message id.
- CSV export neutralizes spreadsheet formula injection.
- Dependencies: production tree audited clean (`npm audit --omit=dev` → 0 vulnerabilities);
  nodemailer 9 and react-router 7 are current patched majors.

## Deployment readiness

**Ready now:** production build (`npm run build` + `npm start`), env-driven config, WAL
SQLite, static SEO files, no external services required to run.

**Recommended hosting:** Render (free tier works — see below) or one small VPS. In production
the app is fully **stateless**: **Supabase PostgreSQL** (`DATABASE_URL`) + **Supabase Storage**
for customer uploads, so no local disk persistence is required — safe on Render's free tier.

**Still required before public launch:**
1. A domain + HTTPS (the server enforces strong `ADMIN_PASSWORD`/`AUTH_SECRET` in production)
2. Per-user admin auth (single shared password is a documented dev-MVP tradeoff)
3. SMTP credentials (`EMAIL_PROVIDER=smtp`) — already configured for Gmail in `.env`
4. Meta/WhatsApp Business setup + HTTPS webhook endpoint
5. An inbound email provider (Gmail IMAP / Resend / Postmark / Mailgun) + `EMAIL_WEBHOOK_SECRET`
6. An AI provider key if AI drafting should use a real LLM
7. Replace the SVG social preview with a PNG/JPG `og-image` (1200×630) for WhatsApp/Facebook

## Deploy to Render (free, ~20 minutes)

WebWaale is a single Node process that serves both the built client and the API, so one free
deployment on **Render** runs the whole product. Because Render's free tier has an
**ephemeral filesystem** (local files are wiped on restart/redeploy), production runs on
**Supabase** — and the server **refuses to boot** in production without a hosted database +
storage:

| Persisted data | Production option | Why |
| --- | --- | --- |
| Leads, onboarding submissions, answers, conversations | **Supabase PostgreSQL** (`DATABASE_URL`) | Managed Postgres, free tier, survives restarts |
| Uploaded logos/assets | **Supabase Storage** (private bucket `webwaale-assets`) | Private object storage, served through the API |

Local dev/tests keep using the plain `file:` SQLite database and disk uploads — nothing
changes locally. A `render.yaml` blueprint is included for one-click deploys.

### 1. Push the project to GitHub

```bash
# the project already contains a Dockerfile + .dockerignore
git init
git add .
git commit -m "WebWaale — lead management + client onboarding system"
# create a repo at github.com (e.g. "webwaale"), then:
git remote add origin git@github.com:<you>/webwaale.git
git push -u origin main
```

### 2. Set up Supabase (free)

1. Create a project at https://supabase.com → **New project** (free plan).
2. Open **SQL Editor** and run the whole file **`supabase/schema.sql`** — it creates the
   tables, indexes, **enables RLS** (deny-all for anon/authenticated) and creates the
   **private `webwaale-assets` Storage bucket**. Idempotent — safe to re-run.
   > **This step is mandatory.** The app auto-creates the tables on first boot, but it
   > cannot create RLS policies or storage buckets. If you skip this file, uploads fail
   > and protected data is not RLS-protected.
3. Copy the credentials you'll need (all under Project Settings):
   - **API** → `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
     (service-role is server-side only — never expose it to the browser).
   - **Database** → Connection string (URI): `DATABASE_URL`. Prefer the **transaction
     pooler** URL (port 6543, host `*.pooler.supabase.com`).

### 3. Deploy the web service on Render

1. https://render.com → New → **Web Service** → connect the GitHub repo. (Or New →
   **Blueprint** with `render.yaml` for the same result.)
2. Render detects the `Dockerfile`. Choose the **Free** plan.
3. Add the environment variables from `.env.production.example` — at minimum:
   `NODE_ENV`, `ADMIN_PASSWORD`, `AUTH_SECRET`, `PUBLIC_URL`, `DATABASE_URL`,
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, plus the existing `SMTP_*` values for email.
4. Deploy. You get a URL like `https://webwaale.onrender.com` — then set `PUBLIC_URL` to it.

> Free-tier notes: the service **spins down after ~15 minutes idle** and takes ~30-50 s to
> wake on the next request. No data is ever lost (it lives in Supabase). Upgrade to the
> $7/mo Starter plan later for always-on.

### 4. Verify

- `https://<your-app>.onrender.com/health` returns `{"status":"ok","database":"connected"}`.
- `/admin` logs in with your `ADMIN_PASSWORD`.
- Create an onboarding form for a lead, send the invite, open the private link — submissions
  and uploads persist across redeploys and spin-downs.

### 5. Custom domain (optional)

Add a custom domain (e.g. `webwaale.in`) under Render → Settings → Custom Domain (free TLS).
Then update `PUBLIC_URL`.

### Updating the app

Push a new commit to GitHub — Render rebuilds and redeploys. Supabase keeps all data.

## Known limitations

- Admin auth is a single shared password (documented dev-MVP tradeoff; production
  fail-fast guard refuses to run with the default).
- Rate limiting is in-memory (single process; fine for MVP, not for multi-instance deploys).
- Email sends are log-mode by default; nothing is delivered until SMTP is configured.
- Outbound WhatsApp replies, inbound email providers and real-LLM drafting are not
  connected — the webhook + approval paths are built and tested with mock payloads.
- `server/data/email.log` accumulates message PII with no rotation (add rotation before
  long-running production use).
- Fictional showcase projects and sample testimonials are clearly labelled as such.

## Future integrations

- Official WhatsApp Business API (scaffold ready, incl. outbound reply path) · inbound
  email provider connection (webhook ready) · real LLM drafting · automated follow-up
  worker (Draft/Approval/Automated modes; sending stays human-gated) · privacy-conscious
  analytics (Plausible/GoatCounter/Umami) · per-user admin auth · lead source attribution
  (UTM capture already stored) · CSV export (already implemented).

## Sharing for review

```bash
npm run package:source
```

Creates `webwaale-source-package.zip` — the full source minus dependencies, builds,
databases, `.env` and logs — safe to hand to another engineer for an independent audit.
See `AUDIT_PACKAGE.md` for a guided map of the codebase.
