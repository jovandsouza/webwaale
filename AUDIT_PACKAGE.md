# WebWaale — Source Code / Audit Package

This document maps the entire WebWaale codebase so another engineer or AI can perform an
independent technical audit without knowing the project.

**To get the code itself:** the project lives at the repository root. If you need a clean,
shareable copy, run `npm run package:source` — it produces `webwaale-source-package.zip`
(excludes `node_modules`, build output, local databases, `.env`, logs and Git metadata).
That archive is safe to send to a third party: **it contains no secrets.**

> The site may look polished — that does not make the code production-ready. The points in
> "What to scrutinize" below are the honest open questions an auditor should answer.

---

## 1. Complete project structure

```
freebuff-test/
├── package.json                    # npm workspaces root (server + client), scripts
├── .env.example                    # all env vars documented (placeholders only)
├── .gitignore                      # excludes .env, node_modules, dist, data, logs
├── README.md                       # setup, architecture, status of every integration
├── AUDIT_PACKAGE.md                # ← this document
├── scripts/
│   └── make-source-package.mjs     # npm run package:source
│
├── server/                         # Express + TypeScript + node:sqlite backend
│   ├── package.json                # deps: express, cors, nodemailer; dev: tsx, supertest
│   ├── tsconfig.json
│   ├── tests/
│   │   └── api.test.ts             # 44 node:test + supertest assertions
│   └── src/
│       ├── index.ts                # server entry (listen + graceful shutdown)
│       ├── app.ts                  # Express app factory (middleware order, CORS, static)
│       ├── config.ts               # all env-driven configuration
│       ├── db.ts                   # SQLite driver + versioned migrations (v1, v2)
│       ├── middleware/
│       │   ├── errorHandler.ts     # JSON 404 + central error handler (no stack leaks)
│       │   └── rateLimit.ts        # fixed-window per-IP limiter (login + form)
│       ├── validation/
│       │   └── enquiryValidation.ts# server-side validation + sanitization + limits
│       ├── routes/
│       │   ├── health.ts           # GET /api/health
│       │   ├── enquiries.ts        # POST /api/enquiries (honeypot, rate limit, email)
│       │   ├── admin.ts            # /api/admin/* (auth, leads, notes, messages, drafts, CSV)
│       │   └── webhooks.ts         # /api/webhooks/whatsapp (disabled until configured)
│       └── services/
│           ├── enquiryService.ts   # CRM queries (parameterized), messages, CSV export
│           ├── emailService.ts     # provider abstraction: log (default) / smtp (nodemailer)
│           ├── inboundEmailService.ts # inbound replies → lead → message → AI draft
│           ├── whatsappService.ts  # Meta webhook verify + inbound → lead → message
│           └── aiService.ts        # rule-based draft replies, draft/approval/automated modes
│
└── client/                         # React 18 + Vite + TypeScript frontend
    ├── package.json                # react, react-router-dom, lucide-react, fontsource
    ├── vite.config.ts              # /api proxy, VITE_SITE_URL fallback
    ├── vitest.config.ts
    ├── index.html                  # SEO: title, description, OG/Twitter, JSON-LD, canonical
    ├── scripts/
    │   └── finalize-seo.mjs        # injects real URL into robots.txt/sitemap.xml at build
    ├── public/
    │   ├── favicon.svg  robots.txt  sitemap.xml  site.webmanifest  og-image.svg
    ├── tests/                      # Vitest + Testing Library (13 tests)
    │   ├── setup.ts  ContactForm.test.tsx  FaqSection.test.tsx  Footer.test.tsx
    └── src/
        ├── main.tsx  App.tsx       # routes: / (landing), /admin, * → 404
        ├── api/client.ts           # single typed fetch wrapper
        ├── lib/
        │   ├── content.ts          # pricing, packages, FAQs, showcase, testimonials
        │   ├── settings.ts         # phone/WhatsApp/email config (edit once)
        │   └── analytics.ts        # no-op privacy-conscious event tracker
        ├── hooks/  components/  pages/  styles/
        │   ├── components/landing/ # Hero, Trust, Services, HowItWorks, Showcase,
        │   │                       #   Pricing, Testimonials, FAQ, Contact
        │   ├── components/contact/ContactForm.tsx   # validation + honeypot + states
        │   ├── components/admin/   # AdminLogin, AdminDashboard (lead CRM)
        │   ├── components/navbar, footer, icons, Logo, Reveal
        │   ├── pages/              # LandingPage, AdminPage, NotFound
        │   └── styles/             # global.css (tokens), landing.css, admin.css
```

## 2. Files by category

**Frontend (important)**
- `client/src/lib/content.ts` — all pricing/FAQs/showcase/testimonials data
- `client/src/lib/settings.ts` — business contact details (phone/WhatsApp)
- `client/src/components/contact/ContactForm.tsx` — the money flow: validation, states, honeypot
- `client/src/components/admin/AdminDashboard.tsx` — lead CRM UI (statuses, notes, messages, drafts, CSV)
- `client/src/api/client.ts` — API layer
- `client/src/styles/global.css` — design tokens, accessibility, reduced motion
- `client/index.html` — SEO metadata

**Backend (important)**
- `server/src/app.ts` — middleware ordering, CORS, static serving
- `server/src/config.ts` — configuration surface
- `server/src/db.ts` — schema + migrations
- `server/src/routes/admin.ts` — auth + all lead-management endpoints
- `server/src/services/enquiryService.ts` — SQL layer (parameterized queries)
- `server/src/validation/enquiryValidation.ts` — validation/sanitization rules
- `server/src/services/emailService.ts` — email provider abstraction
- `server/src/services/whatsappService.ts` — webhook verification
- `server/src/services/aiService.ts` — draft-mode AI layer
- `server/src/middleware/rateLimit.ts` — anti-abuse

**Database / schema**
- `server/src/db.ts` (migrations v1 + v2) — `enquiries` (leads), `messages`, `schema_migrations`

**API routes**
- `GET  /api/health`
- `POST /api/enquiries`
- `POST /api/admin/login` · `POST /api/admin/logout` · `GET /api/admin/me`
- `GET  /api/admin/stats` · `GET /api/admin/enquiries` · `GET /api/admin/enquiries/export.csv`
- `GET  /api/admin/enquiries/:id` · `PATCH /api/admin/enquiries/:id` (status+notes)
- `GET/POST /api/admin/enquiries/:id/messages` · `POST /api/admin/enquiries/:id/draft-reply`
- `GET/POST /api/webhooks/whatsapp` (disabled until configured)

**Authentication**
- `server/src/routes/admin.ts` — HMAC-signed cookie sessions, timing-safe password check
  (deliberately simple dev-MVP; see its header comment)

**Email integration**
- `server/src/services/emailService.ts` — log mode (default) + SMTP (nodemailer)
- `.env.example` — `ADMIN_EMAIL`, `EMAIL_PROVIDER`, `SMTP_*`

**WhatsApp integration**
- `server/src/routes/webhooks.ts` + `server/src/services/whatsappService.ts` — official Meta
  Cloud API scaffold (501 until `WHATSAPP_WEBHOOK_SECRET` is set)

**AI / automation**
- `server/src/services/aiService.ts` — draft/approval/automated modes, never auto-sends

**Configuration**
- `.env.example`, `server/src/config.ts`, `client/src/lib/settings.ts`,
  `client/src/lib/content.ts`, `client/vite.config.ts`

## 3. Files you should inspect first

1. `server/src/app.ts` — route wiring & middleware order
2. `server/src/routes/admin.ts` — authentication + admin security posture
3. `server/src/db.ts` — schema + migration correctness
4. `server/src/services/enquiryService.ts` — SQL usage (injection safety, transactions)
5. `server/src/validation/enquiryValidation.ts` — validation completeness & limits
6. `server/src/services/emailService.ts` — provider abstraction & failure handling
7. `server/src/routes/enquiries.ts` — spam protection + error handling on the public form
8. `server/src/services/whatsappService.ts` — webhook signature verification
9. `client/src/components/contact/ContactForm.tsx` — client validation + state handling
10. `client/src/components/admin/AdminDashboard.tsx` — data handling & XSS safety
11. `client/src/api/client.ts` — API error handling
12. `client/src/lib/settings.ts` + `client/index.html` — business details & SEO
13. `.env.example` — configuration surface
14. `server/tests/api.test.ts` — what is actually verified end-to-end

## 4. What to scrutinize (honest open questions)

- **Auth:** single shared password is a documented MVP tradeoff — acceptable for local use,
  must be replaced before public deployment. Is the cookie/session scheme otherwise sound?
- **Rate limiting:** in-memory, per-process — correct but not multi-instance safe.
- **Email:** default `log` mode sends nothing. Has the SMTP path been audited end-to-end?
- **Webhooks:** disabled by default; verify the signature flow against Meta's docs once
  real credentials exist.
- **CSV export & admin endpoints:** all behind `requireAuth` — confirm nothing sensitive
  leaks to unauthenticated clients (e.g. error bodies, headers).
- **Frontend rendering of lead data:** `AdminDashboard` renders user-supplied text as React
  children (safe by default) — confirm no `dangerouslySetInnerHTML` anywhere.
- **CSRF:** cookie auth + `SameSite=Lax` — assess whether a per-request CSRF token is
  needed before public deployment.

## 5. Reproduction commands

```bash
npm install                # install everything
npm run typecheck          # both workspaces
npm test                   # 44 backend + 13 frontend tests
npm run build && npm start # production build + single-process serve on :4000
```

After `npm start`: landing at http://localhost:4000, admin at http://localhost:4000/admin
(password = `ADMIN_PASSWORD`, default `webwaale-dev`), health at http://localhost:4000/api/health.
