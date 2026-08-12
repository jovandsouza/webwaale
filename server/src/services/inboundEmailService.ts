import {
  addMessage,
  createEnquiry,
  findLeadByEmail,
  messageExistsByExternalId,
  type EnquiryRow,
} from './enquiryService.js';
import { createDraftMessage } from './aiService.js';
import type { AppConfig } from '../config.js';

/**
 * Inbound email handling (PLANNED — providers/credentials required).
 *
 *   Customer reply → inbound email provider (Gmail IMAP / Resend / Postmark / Mailgun)
 *     → webhook or poller → this service
 *     → find-or-create lead by sender email
 *     → store message as channel='email', direction='incoming'
 *     → AI classifies + drafts a reply (never sent automatically)
 *
 * Two provider strategies are supported by the same service:
 *
 *  1. Webhook (EMAIL_WEBHOOK_SECRET set): a transactional provider signs an
 *     HTTP POST to /api/webhooks/email; the signed payload carries the sender,
 *     subject and body. Verified before this service runs.
 *  2. IMAP poller (EMAIL_IMAP_* set): a future background worker connects to
 *     the mailbox via IMAP, reads unseen messages and calls processInboundEmail
 *     for each. Not implemented in this MVP — the worker is a single future
 *     module, everything downstream (this service, drafts, approval) is ready.
 *
 * Inbound message content is untrusted: it is stored as plain text and rendered
 * through React escaping — never as HTML.
 */

export interface InboundEmailInput {
  /** Sender email address (lowercased, validated before this call). */
  from: string;
  /** Sender display name, if the provider includes one. */
  fromName?: string;
  subject: string;
  body: string;
  /** Provider message id, if available (dedupe / thread linking). */
  externalMessageId?: string;
}

export interface InboundEmailResult {
  lead: EnquiryRow;
  messageId: number;
  draftCreated: boolean;
}

/** Normalizes a sender address, or returns null if unusable. */
export function normalizeSenderEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

/**
 * Processes one inbound email: associates it with an existing lead by sender
 * address (or creates a new lead), stores the message, and — in Draft /
 * Approval mode — creates an AI-assisted reply draft. Nothing is ever sent.
 */
export async function processInboundEmail(config: AppConfig, input: InboundEmailInput): Promise<InboundEmailResult> {
  const from = normalizeSenderEmail(input.from);
  if (!from) {
    throw new Error('Invalid inbound sender address.');
  }
  const body = (input.body ?? '').slice(0, 10000);
  // Single-line: the subject is embedded in stored text; keep it CR/LF-free.
  const subject = (input.subject ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, 300);
  const fromName = (input.fromName ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, 100);

  let lead = await findLeadByEmail(from);

  if (!lead) {
    lead = await createEnquiry({
      name: fromName || from.split('@')[0],
      business_name: fromName ? `${fromName} (Email)` : from.split('@')[0],
      email: from,
      phone: '',
      business_type: 'other',
      package: 'not_sure',
      message: body,
      source: 'other',
    });
  }

  // Dedupe: providers retry failed webhook deliveries, so the same provider
  // message id may arrive twice. Skip storing a duplicate conversation entry.
  if (input.externalMessageId && (await messageExistsByExternalId(lead.id, input.externalMessageId))) {
    return { lead, messageId: -1, draftCreated: false };
  }

  const stored = await addMessage(lead.id, {
    channel: 'email',
    direction: 'incoming',
    content: subject ? `Subject: ${subject}\n\n${body}` : body,
    status: 'received',
    external_message_id: input.externalMessageId ?? '',
  });

  // Draft / Approval mode: create a draft for human review. Automated mode is
  // not implemented and never sends — drafts are always human-gated.
  const aiMode = config.automationMode;
  let draftCreated = false;
  if (aiMode === 'draft' || aiMode === 'approval') {
    await createDraftMessage(lead, aiMode);
    draftCreated = true;
  }

  return { lead, messageId: stored.id, draftCreated };
}
