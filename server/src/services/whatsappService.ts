import crypto from 'node:crypto';
import { addMessage, createEnquiry, findLeadByPhone, messageExistsByExternalId } from './enquiryService.js';

/**
 * Official WhatsApp Business Platform integration (PLANNED — NOT connected).
 *
 * Architecture (all via Meta's official APIs — never scraping/automation):
 *
 *   Customer WhatsApp message
 *     → Meta WhatsApp Business Cloud API webhook (POST /api/webhooks/whatsapp)
 *     → verify X-Hub-Signature-256
 *     → find-or-create lead by phone number
 *     → store message in the unified messages table
 *     → (future) AI draft / human reply → WhatsApp Cloud API send
 *
 * Until WHATSAPP_WEBHOOK_SECRET is configured the webhook endpoint returns
 * 501 and rejects every payload, so this code path can never be spoofed.
 */

/** Strips everything except digits; used for lead matching. */
export function normalizePhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  // Meta wa_id is already international; drop a leading 91 country code for
  // matching against the 10-digit numbers our website form stores.
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
}

/** Timing-safe verification of Meta's X-Hub-Signature-256 header. */
export function verifyWebhookSignature(rawBody: Buffer, signature: string | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Parse a Meta WhatsApp Cloud API webhook payload. Returns message tuples. */
export function extractIncomingMessages(payload: unknown): {
  waId: string;
  profileName: string;
  externalId: string;
  text: string;
  timestamp: string;
}[] {
  if (!payload || typeof payload !== 'object') return [];
  const root = payload as { object?: string; entry?: unknown };
  if (root.object !== 'whatsapp_business_account' || !Array.isArray(root.entry)) return [];

  const messages: {
    waId: string;
    profileName: string;
    externalId: string;
    text: string;
    timestamp: string;
  }[] = [];

  for (const entry of root.entry) {
    const changes = (entry as { changes?: unknown }).changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = (change as { value?: { messages?: unknown; contacts?: unknown } }).value;
      if (!value) continue;
      const contactList = Array.isArray(value.contacts) ? value.contacts : [];
      const messageList = Array.isArray(value.messages) ? value.messages : [];
      for (const rawMessage of messageList) {
        const msg = rawMessage as { from?: string; id?: string; type?: string; text?: { body?: string } };
        if (msg.type !== 'text' || !msg.from) continue;
        const contact = contactList[0] as { profile?: { name?: string }; wa_id?: string } | undefined;
        messages.push({
          waId: msg.from,
          profileName: contact?.profile?.name ?? 'WhatsApp contact',
          externalId: msg.id ?? '',
          text: (msg.text?.body ?? '').slice(0, 10000),
          timestamp: String((rawMessage as { timestamp?: unknown }).timestamp ?? ''),
        });
      }
    }
  }
  return messages;
}

export interface InboundWhatsAppResult {
  received: number;
  leads: { leadId: number; messageId: number }[];
}

/**
 * Stores inbound WhatsApp messages: find-or-create the lead (by phone) and
 * append each message to its conversation log.
 */
export async function handleInboundWhatsAppMessages(payload: unknown): Promise<InboundWhatsAppResult> {
  const incoming = extractIncomingMessages(payload);
  const leads: { leadId: number; messageId: number }[] = [];

  for (const message of incoming) {
    const phone = normalizePhone(message.waId);
    let lead = phone ? await findLeadByPhone(phone) : null;

    if (!lead) {
      lead = await createEnquiry({
        name: message.profileName,
        business_name: `${message.profileName} (WhatsApp)`,
        email: '',
        phone: phone || message.waId,
        business_type: 'other',
        package: 'not_sure',
        message: message.text,
        source: 'whatsapp',
      });
    }

    // Meta retries webhook deliveries; dedupe by the provider message id so a
    // retried event never creates a duplicate conversation entry.
    if (message.externalId && (await messageExistsByExternalId(lead.id, message.externalId))) {
      continue;
    }

    const stored = await addMessage(lead.id, {
      channel: 'whatsapp',
      direction: 'incoming',
      content: message.text,
      status: 'received',
      external_message_id: message.externalId,
    });
    leads.push({ leadId: lead.id, messageId: stored.id });
  }

  return { received: incoming.length, leads };
}
