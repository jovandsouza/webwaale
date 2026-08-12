import { addMessage } from './enquiryService.js';
import type { EnquiryRow, MessageRow } from './enquiryService.js';

/**
 * AI-assisted lead handling (PLANNED — no AI provider connected).
 *
 * Operating modes (default: DRAFT):
 *  - 'draft'     AI creates a draft for a human to edit.
 *  - 'approval'  AI creates a draft; a human must approve before sending.
 *  - 'automated' Flagged as auto-eligible, but STILL requires approval —
 *                automated replies to real customers are never sent by this
 *                MVP. A future, explicitly-enabled automation worker would be
 *                the only place allowed to send.
 *
 * The current implementation is deterministic and rule-based (no external AI
 * API, no API key). It produces a sensible first-draft reply from the lead's
 * details. Swapping in a real LLM provider later only requires replacing
 * generateDraftReply() — the surrounding approval workflow stays the same.
 */

export type AiMode = 'draft' | 'approval' | 'automated';

const FIRST_LINE: Record<string, string> = {
  restaurant: 'Thanks for reaching out — a website with your menu and ordering details would be perfect for bringing in more customers.',
  salon: 'Thanks for getting in touch — a site that lets customers see your services and book a slot will make a big difference.',
  clinic: 'Thanks for contacting us — a clean, trust-building site with appointment details is exactly what clinics need.',
  retail: 'Thanks for writing in — an online presence with your catalogue will help customers find your shop.',
  services: 'Thanks for the enquiry — a clear website with your services and a quote request button will bring in steady enquiries.',
  other: 'Thanks for reaching out about your website.',
};

const PACKAGE_LINE: Record<string, string> = {
  essential: 'Based on what you shared, the Essential package looks like a great fit — a polished one-page site to get you online fast.',
  growth: 'Based on what you shared, the Growth package would suit you well — up to five pages, custom design and full mobile optimisation.',
  business: 'Based on what you shared, the Business package is worth considering — more pages plus advanced SEO and booking/catalogue features.',
  not_sure: 'We can also walk you through the best package on a short call — no obligation.',
};

/**
 * Generates a human-quality first-draft reply. Deterministic and rule-based;
 * no external provider is called, so nothing here can hallucinate or leak.
 */
export function generateDraftReply(lead: EnquiryRow, mode: AiMode): { content: string; mode: AiMode } {
  const firstName = lead.name.trim().split(/\s+/)[0] ?? lead.name;
  const nextSteps =
    mode === 'automated'
      ? 'This reply is marked as eligible for automated sending once you enable the automation worker — it still needs human approval first.'
      : mode === 'approval'
        ? 'This draft is awaiting your approval before anything is sent.'
        : 'This is an AI-assisted draft — please review and edit before sending.';

  const content = [
    `Hi ${firstName},`,
    '',
    `Thank you for your enquiry about the website for ${lead.business_name}.`,
    '',
    FIRST_LINE[lead.business_type] ?? FIRST_LINE.other,
    '',
    PACKAGE_LINE[lead.package] ?? PACKAGE_LINE.not_sure,
    '',
    'Could we schedule a short call in the next day or two? I\u2019ll listen to what you need and send a clear fixed-price proposal — no jargon, no obligation.',
    '',
    `Best regards,\nThe WebWaale team\n+91 89766 35392`,
    '',
    `--- ${nextSteps} ---`,
  ].join('\n');

  return { content, mode };
}

/**
 * Persists a draft reply on the lead's conversation log. Drafts are never
 * sent; they exist for human review, matching DRAFT / APPROVAL mode.
 */
export async function createDraftMessage(lead: EnquiryRow, mode: AiMode): Promise<MessageRow> {
  const { content } = generateDraftReply(lead, mode);
  return addMessage(lead.id, {
    channel: 'email',
    direction: 'outgoing',
    content,
    status: 'draft',
    external_message_id: `draft:${mode}`,
  });
}
