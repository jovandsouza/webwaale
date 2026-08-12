import { PACKAGE_NAMES, PACKAGE_PRICES, type Answers, type ServiceItem } from './schema';

/**
 * Builds a clean, AI-friendly requirements brief from a completed onboarding
 * submission — ready to paste into ChatGPT / Echelon / any AI web designer.
 *
 * The output deliberately contains ONLY customer business data: no passwords,
 * no tokens, no internal ids, no server paths.
 */

export interface BriefAsset {
  original_name: string;
  kind: 'logo' | 'asset';
  size: number;
}

export interface BriefInput {
  answers: Answers;
  leadName?: string;
  leadBusiness?: string;
  assets?: BriefAsset[];
  submittedAt?: string | null;
}

function h1(text: string): string {
  return `\n${text}\n${'='.repeat(text.length)}\n`;
}

function h2(text: string): string {
  return `\n${text}\n${'-'.repeat(text.length)}\n`;
}

function bullet(items: (string | undefined | null)[]): string {
  const clean = items.filter((i): i is string => Boolean(i && i.trim()));
  if (clean.length === 0) return '—';
  return clean.map((item) => `- ${item}`).join('\n');
}

function csv(items: string[] | undefined): string {
  return items && items.length > 0 ? items.join(', ') : '';
}

function section(title: string, body: string): string {
  return `${h2(title)}\n${body.trim() || '—'}\n`;
}

export function buildRequirementsBrief(input: BriefInput): string {
  const a = input.answers;
  const pkg = a.package || 'not selected';
  const lines: string[] = [];

  lines.push(h1(`WEBWAALE CLIENT REQUIREMENTS — ${(input.leadBusiness || a.contact.business_name || '').toUpperCase()}`));

  lines.push(
    section(
      'CUSTOMER',
      bullet([
        `Name: ${input.leadName || a.contact.name || ''}`,
        `Business: ${input.leadBusiness || a.contact.business_name || ''}`,
        `Email: ${a.contact.email || ''}`,
        `Phone: ${a.contact.phone || ''}`,
      ]),
    ),
  );

  lines.push(
    section(
      'PACKAGE',
      `${PACKAGE_NAMES[pkg as keyof typeof PACKAGE_NAMES] ?? pkg}${PACKAGE_PRICES[pkg as keyof typeof PACKAGE_PRICES] ? ` (${PACKAGE_PRICES[pkg as keyof typeof PACKAGE_PRICES]})` : ''}`,
    ),
  );

  // --- MUST HAVE ------------------------------------------------------------
  const mustHave: string[] = [];
  if (a.business.industry) mustHave.push(`Industry: ${a.business.industry}`);
  if (a.business.description) mustHave.push(`Business description: ${a.business.description}`);
  if (a.website.primary_goal) mustHave.push(`Primary website goal: ${a.website.primary_goal}`);
  const colors = a.branding.colors;
  if (colors.length > 0) {
    mustHave.push(`Brand colours: ${colors.map((c) => `${c.role} ${c.hex}`).join(', ')}`);
  } else if (a.branding.choose_for_me) {
    mustHave.push('Brand colours: choose for me (WebWaale decides)');
  }
  if (a.website.pages.length > 0) mustHave.push(`Pages: ${csv(a.website.pages)}`);
  if (a.website.sections.length > 0) mustHave.push(`Key homepage sections: ${csv(a.website.sections)}`);
  if (a.functionality.selected.length > 0) mustHave.push(`Functionality: ${csv(a.functionality.selected)}`);
  if (a.conversion.primary_action) mustHave.push(`Primary conversion action: ${a.conversion.primary_action}`);
  if (a.services_simple.length > 0) mustHave.push(`Services: ${csv(a.services_simple)}`);
  lines.push(section('MUST HAVE', bullet(mustHave)));

  // --- SHOULD HAVE ----------------------------------------------------------
  const shouldHave: string[] = [];
  if (a.business.location) shouldHave.push(`Location: ${a.business.location}`);
  if (a.business.service_area) shouldHave.push(`Service area: ${a.business.service_area}`);
  if (a.business.target_market) shouldHave.push(`Target market: ${a.business.target_market}`);
  if (a.business.ideal_customer) shouldHave.push(`Ideal customer: ${a.business.ideal_customer}`);
  if (a.business.goals) shouldHave.push(`Business goals: ${a.business.goals}`);
  if (a.branding.personality) shouldHave.push(`Brand personality: ${a.branding.personality}`);
  if (a.website.secondary_goals) shouldHave.push(`Secondary goals: ${a.website.secondary_goals}`);
  if (a.website.cta) shouldHave.push(`CTA preference: ${a.website.cta}`);
  if (a.automation.selected.length > 0) shouldHave.push(`Automation: ${csv(a.automation.selected)}`);
  if (a.integrations.selected.length > 0) shouldHave.push(`Integrations: ${csv(a.integrations.selected)}`);
  if (a.conversion.actions.length > 0) shouldHave.push(`Visitor actions: ${csv(a.conversion.actions)}`);
  if (a.website.testimonials) shouldHave.push(`Testimonials: ${a.website.testimonials}`);
  if (a.website.faqs) shouldHave.push(`FAQs: ${a.website.faqs}`);
  if (a.website.team) shouldHave.push(`Team/About: ${a.website.team}`);
  if (a.website.pricing) shouldHave.push(`Pricing to display: ${a.website.pricing}`);
  if (a.website.contact_info) shouldHave.push(`Contact info to display: ${a.website.contact_info}`);
  lines.push(section('SHOULD HAVE', bullet(shouldHave)));

  // --- NICE TO HAVE ----------------------------------------------------------
  const niceToHave: string[] = [];
  if (a.website.navigation) niceToHave.push(`Navigation preference: ${a.website.navigation}`);
  if (a.website.special_sections) niceToHave.push(`Special sections: ${a.website.special_sections}`);
  if (a.website.portfolio) niceToHave.push(`Portfolio: ${a.website.portfolio}`);
  if (a.seo.seo_notes) niceToHave.push(`SEO notes: ${a.seo.seo_notes}`);
  if (a.business.years_operating) niceToHave.push(`Years operating: ${a.business.years_operating}`);
  if (a.content.provider_notes) niceToHave.push(`Content notes: ${a.content.provider_notes}`);
  lines.push(section('NICE TO HAVE', bullet(niceToHave)));

  // --- CLIENT PROVIDED ---------------------------------------------------------
  const clientProvided: string[] = [];
  if (a.branding.has_logo) clientProvided.push('Logo (uploaded in assets)');
  const contentOwner: [string, string][] = [
    ['Website copy', a.content.copy],
    ['Photographs', a.content.photos],
    ['Videos', a.content.videos],
    ['Testimonials', a.content.testimonials],
    ['Brochures / PDFs / menus', a.content.brochures],
  ];
  for (const [label, choice] of contentOwner) {
    if (choice === 'client') clientProvided.push(label);
  }
  if (a.content.existing_content) clientProvided.push(`Existing content: ${a.content.existing_content}`);
  if (a.domain.owns_domain && a.domain.domain) clientProvided.push(`Domain: ${a.domain.domain}`);
  if (a.domain.existing_website) clientProvided.push(`Existing website: ${a.domain.existing_website}`);
  if (a.domain.social) clientProvided.push(`Social links: ${a.domain.social}`);
  lines.push(section('CLIENT PROVIDED', bullet(clientProvided)));

  // --- WEBWAALE PROVIDED --------------------------------------------------------
  const webwaaleProvided: string[] = [];
  for (const [label, choice] of contentOwner) {
    if (choice === 'webwaale') webwaaleProvided.push(label);
  }
  if (a.domain.owns_domain === false) webwaaleProvided.push('Domain guidance');
  if (!a.branding.has_logo) webwaaleProvided.push('Logo design (if needed)');
  lines.push(section('WEBWAALE PROVIDED', bullet(webwaaleProvided)));

  // --- TECHNICAL -----------------------------------------------------------------
  const technical: string[] = [];
  if (a.functionality.details && Object.keys(a.functionality.details).length > 0) {
    for (const [key, value] of Object.entries(a.functionality.details)) {
      if (value) technical.push(`Feature detail (${key}): ${value}`);
    }
  }
  if (a.automation.details && Object.keys(a.automation.details).length > 0) {
    for (const [key, value] of Object.entries(a.automation.details)) {
      if (value) technical.push(`Automation detail (${key}): ${value}`);
    }
  }
  if (a.integrations.details && Object.keys(a.integrations.details).length > 0) {
    for (const [key, value] of Object.entries(a.integrations.details)) {
      if (value) technical.push(`Integration detail (${key}): ${value}`);
    }
  }
  if (a.seo.services) technical.push(`SEO target services: ${a.seo.services}`);
  if (a.seo.locations) technical.push(`SEO target locations: ${a.seo.locations}`);
  if (a.seo.customers) technical.push(`SEO target customers: ${a.seo.customers}`);
  if (a.seo.keywords) technical.push(`SEO keywords: ${a.seo.keywords}`);
  if (a.seo.competitors) technical.push(`Competitors: ${a.seo.competitors}`);
  if (a.seo.gbp) technical.push(`Google Business Profile: ${a.seo.gbp}`);
  if (a.domain.hosting) technical.push(`Existing hosting: ${a.domain.hosting}`);
  if (a.domain.business_email) technical.push(`Business email: ${a.domain.business_email}`);
  lines.push(section('TECHNICAL', bullet(technical)));

  // --- SERVICES -------------------------------------------------------------------
  if (a.services.length > 0) {
    const svc = a.services.map((s: ServiceItem) => {
      const parts = [s.name];
      if (s.description) parts.push(`Description: ${s.description}`);
      if (s.pricing) parts.push(`Pricing: ${s.pricing}`);
      if (s.benefits) parts.push(`Benefits: ${s.benefits}`);
      if (s.process) parts.push(`Process: ${s.process}`);
      if (s.cta) parts.push(`CTA: ${s.cta}`);
      return parts.join(' — ');
    });
    lines.push(section('SERVICES', bullet(svc)));
  }

  // --- REFERENCES ------------------------------------------------------------------
  if (a.references.length > 0) {
    const refs = a.references.map((r) => `${r.url} (${r.type || 'reference'})${r.likes ? ` — likes: ${r.likes}` : ''}`);
    lines.push(section('DESIGN REFERENCES', bullet(refs)));
  }

  // --- ASSETS -----------------------------------------------------------------------
  if (input.assets && input.assets.length > 0) {
    const assetLines = input.assets.map((asset) => {
      const kb = Math.round(asset.size / 1024);
      return `${asset.kind === 'logo' ? '[LOGO]' : '[FILE]'} ${asset.original_name} (${kb} KB)`;
    });
    lines.push(section('UPLOADED ASSETS', bullet(assetLines)));
  } else {
    lines.push(section('UPLOADED ASSETS', '—'));
  }

  // --- SPECIAL ----------------------------------------------------------------------
  lines.push(section('SPECIAL INSTRUCTIONS', a.special_instructions || '—'));

  if (input.submittedAt) {
    lines.push(`\nSubmitted: ${new Date(input.submittedAt).toLocaleString('en-IN')}`);
  }
  lines.push('— Generated by WebWaale onboarding system. No secrets included.');

  return lines.join('\n').trim();
}
