import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppConfig, EmailConfig } from '../config.js';
import type { EnquiryRow } from './enquiryService.js';
import type { OnboardingFormRow } from './onboardingService.js';

/**
 * Email architecture:
 *
 *   Customer enquiry → backend → database → EmailService → ADMIN_EMAIL
 *
 * The service is provider-agnostic. Two providers exist:
 *  - 'log'  (default, when EMAIL_PROVIDER is unset): writes the exact message
 *           that WOULD be sent to data/email.log + console. Zero network I/O,
 *           safe for local dev and tests. No real email is delivered.
 *  - 'smtp' (EMAIL_PROVIDER=smtp + SMTP_* vars): sends real mail via nodemailer.
 *           Compatible with Gmail SMTP, Resend, Postmark, Brevo, Zoho, etc.
 *
 * No email is ever claimed to be "sent" unless provider is 'smtp' and the
 * transport reports success. Failures are logged but never crash the request —
 * the enquiry is already persisted by the time email runs.
 */

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Final defense-in-depth gate before any value becomes an email header.
 * CR/LF in a subject/from/to would allow SMTP header injection, so any
 * residue (e.g. from WhatsApp-created leads that bypass form validation)
 * is neutralized here regardless of the data source.
 */
function safeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}


export interface EmailResult {
  delivered: boolean;
  mode: EmailConfig['provider'];
  to: string;
  subject: string;
  /** Set only when delivery actually happened. */
  messageId?: string;
  error?: string;
}

function writeLogLine(line: string): void {
  try {
    const logPath = path.join(serverRoot, 'data', 'email.log');
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, line + '\n');
  } catch {
    /* logging must never break the request */
  }
  console.log(`[email:log] ${line}`);
}

function leadSummary(enquiry: EnquiryRow): string {
  return [
    `Name: ${enquiry.name}`,
    `Business: ${enquiry.business_name}`,
    `Phone: ${enquiry.phone}`,
    `Email: ${enquiry.email}`,
    `Business type: ${enquiry.business_type}`,
    `Package/budget: ${enquiry.package}`,
    `Source: ${enquiry.source}`,
    `Message: ${enquiry.message || '(none)'}`,
  ].join('\n');
}

/** Builds the admin new-lead notification. */
export function buildAdminNotification(enquiry: EnquiryRow, adminEmail: string, publicUrl: string): {
  to: string;
  subject: string;
  text: string;
} {
  return {
    to: safeHeader(adminEmail),
    subject: safeHeader(`New WebWaale enquiry: ${enquiry.name} (${enquiry.business_name})`),
    text: `A new lead was submitted via the WebWaale website.\n\n${leadSummary(
      enquiry,
    )}\n\nSubmitted at: ${enquiry.created_at}\n\nView it in the admin dashboard: ${publicUrl}/admin\n\nThis is an automated notification from WebWaale.`,
  };
}

/** Builds the customer confirmation email. */
export function buildCustomerConfirmation(enquiry: EnquiryRow, publicUrl: string): {
  to: string;
  subject: string;
  text: string;
} {
  return {
    to: safeHeader(enquiry.email),
    subject: safeHeader(`We received your enquiry, ${enquiry.name}!`),
    text: `Hi ${enquiry.name},\n\nThank you for getting in touch with WebWaale about your website for ${enquiry.business_name}.\n\nWe have received your enquiry and will reply within one business day with a short call to understand your needs, followed by a clear fixed-price proposal — no pressure, no jargon, no obligation.\n\nIf you'd like to get ahead, you can reach us directly on WhatsApp or phone: +91 89766 35392\n\nLearn more about WebWaale: ${publicUrl}\n\n— The WebWaale team`,
  };
}

const PACKAGE_LABELS: Record<string, string> = {
  essential: 'Essential',
  growth: 'Growth',
  business: 'Business',
};

/** Builds the onboarding invitation email sent to a customer. */
export function buildOnboardingInvite(
  lead: Pick<EnquiryRow, 'name' | 'business_name' | 'email'>,
  link: string,
): { to: string; subject: string; text: string } {
  const packageNote = lead.business_name
    ? `You told us a little about ${lead.business_name} already. This form captures everything we need to design a website that is genuinely right for your business.`
    : 'This form captures everything we need to design a website that is genuinely right for your business.';
  return {
    to: safeHeader(lead.email),
    subject: safeHeader(`WebWaale — your ${lead.business_name || 'website'} requirements form`),
    text: `Hi ${lead.name},\n\nThank you for choosing WebWaale${lead.business_name ? ` for ${lead.business_name}` : ''}. We're really looking forward to building this with you.\n\n${packageNote}\n\nIt takes around 15–20 minutes. You can save your progress at any point and come back to the same link.\n\n👉 Open your form here:\n${link}\n\nThe link is private and only works for you — please don't share it.\n\nIf you have any questions before you start, just reply to this email or message us on WhatsApp: +91 89766 35392\n\n— The WebWaale team`,
  };
}

/** Builds the submission notification sent to the WebWaale onboarding inbox. */
export function buildOnboardingSubmissionNotification(
  lead: Pick<EnquiryRow, 'name' | 'business_name' | 'email' | 'phone'>,
  form: Pick<OnboardingFormRow, 'id' | 'status' | 'package'>,
  publicUrl: string,
): { to: string; subject: string; text: string } {
  const pkg = PACKAGE_LABELS[form.package] ?? form.package ?? '—';
  return {
    to: safeHeader(''),
    subject: safeHeader(`Onboarding requirements submitted: ${lead.business_name || lead.name}`),
    text: `A customer has completed their WebWaale onboarding form.\n\nCustomer: ${lead.name}\nBusiness: ${lead.business_name}\nPhone: ${lead.phone}\nEmail: ${lead.email}\nPackage: ${pkg}\n\nOpen the submission in the admin dashboard (it will be pre-selected for you):\n${publicUrl}/admin?onboarding=${form.id}\n\n— WebWaale notifications`,
  };
}

export function createEmailService(config: AppConfig) {
  const { email, adminEmail, publicUrl } = config;

  async function send(mail: { to: string; subject: string; text: string }): Promise<EmailResult> {
    // Last line of defense: never let CR/LF reach SMTP headers from any source.
    const safeMail = {
      to: safeHeader(mail.to),
      subject: safeHeader(mail.subject),
      text: mail.text,
    };
    const base = { delivered: false, mode: email.provider, to: safeMail.to, subject: safeMail.subject };

    // Graceful fallback: log mode when SMTP is requested but not yet
    // configured (missing host/credentials). The instant real credentials are
    // added, delivery switches on without any code change.
    if (email.provider !== 'smtp' || !email.smtpHost || !email.smtpUser || !email.smtpPassword) {
      const line = [
        `TO: ${safeMail.to}`,
        `SUBJECT: ${safeMail.subject}`,
        email.provider === 'smtp'
          ? '(SMTP configured but incomplete — SMTP_USER/SMTP_PASSWORD missing. Logged instead of sent.)'
          : '(log mode — EMAIL_PROVIDER=smtp to send real mail.)',
        '',
        safeMail.text,
      ].join('\n');
      writeLogLine(line);
      return { ...base };
    }

    try {
      // Lazily import nodemailer so it is not required in log mode / tests.
      const { createTransport } = await import('nodemailer');
      const transport = createTransport({
        host: email.smtpHost,
        port: email.smtpPort,
        secure: email.smtpSecure ?? false,
        auth: email.smtpUser && email.smtpPassword ? { user: email.smtpUser, pass: email.smtpPassword } : undefined,
      });
      const info = await transport.sendMail({ from: email.from, ...safeMail });
      return { ...base, delivered: true, messageId: info.messageId };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      writeLogLine(`FAILED to ${safeMail.to}: ${message}`);
      return { ...base, error: message };
    }
  }

  return {
    /** Admin notification for every new lead → ADMIN_EMAIL. */
    sendNewEnquiryNotification(enquiry: EnquiryRow): Promise<EmailResult> {
      return send(buildAdminNotification(enquiry, adminEmail, publicUrl));
    },
    /** Customer confirmation → the lead's own email. */
    sendCustomerConfirmation(enquiry: EnquiryRow): Promise<EmailResult> {
      return send(buildCustomerConfirmation(enquiry, publicUrl));
    },
    /** Plain test message — used by `npm run email:test` to verify the provider. */
    sendTest(to: string): Promise<EmailResult> {
      return send({
        to,
        subject: 'WebWaale — SMTP connection test',
        text: 'If you can read this, WebWaale email is configured correctly. 🎉',
      });
    },
    /**
     * Sends a human-approved reply to a lead (Approval/Automated mode).
     * Only ever called from an authenticated admin action — never directly
     * from an AI path. `to` is the lead's email; subject is fixed so the
     * conversation stays in one thread.
     */
    sendReply(lead: { name: string; email: string; business_name: string }, text: string): Promise<EmailResult> {
      return send({
        to: lead.email,
        subject: `Re: your WebWaale enquiry — ${lead.business_name}`,
        text: `Hi ${lead.name},\n\n${text}\n\n— The WebWaale team`,
      });
    },
    /** Sends a customer their private onboarding form link. */
    sendOnboardingInvite(
      lead: Pick<EnquiryRow, 'name' | 'business_name' | 'email'>,
      link: string,
    ): Promise<EmailResult> {
      return send(buildOnboardingInvite(lead, link));
    },
    /** Notifies the onboarding inbox that a customer submitted requirements. */
    sendOnboardingSubmitted(
      lead: Pick<EnquiryRow, 'name' | 'business_name' | 'email' | 'phone'>,
      form: Pick<OnboardingFormRow, 'id' | 'status' | 'package'>,
    ): Promise<EmailResult> {
      const built = buildOnboardingSubmissionNotification(lead, form, publicUrl);
      return send({ ...built, to: safeHeader(config.onboardingNotifyEmail) });
    },
  };
}

export type EmailService = ReturnType<typeof createEmailService>;
