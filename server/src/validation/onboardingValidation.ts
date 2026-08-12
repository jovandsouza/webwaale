/**
 * Server-side validation for the client onboarding questionnaire.
 *
 * The questionnaire lives on the client, but the server NEVER trusts the
 * frontend: every autosave and submission is passed through a strict,
 * allowlisted sanitizer here. It strips control characters, caps every
 * string/array length, only keeps known top-level keys, and validates
 * colour hex codes. Final submission additionally enforces the minimum
 * required answers for the selected package.
 */

export const ONBOARDING_PACKAGES = ['essential', 'growth', 'business'] as const;
export type OnboardingPackage = (typeof ONBOARDING_PACKAGES)[number];

/** Workflow states an admin can track a customer through. */
export const ONBOARDING_STATUSES = [
  'not_sent',
  'sent',
  'opened',
  'in_progress',
  'submitted',
  'under_review',
  'approved',
  'in_development',
  'complete',
] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

export const ASSET_KINDS = ['logo', 'asset'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

export interface BrandColor {
  role: 'primary' | 'secondary' | 'accent' | 'background' | 'text';
  hex: string;
}

export interface ServiceItem {
  name: string;
  description: string;
  pricing: string;
  benefits: string;
  process: string;
  cta: string;
}

export interface DesignReference {
  url: string;
  type: string;
  likes: string;
}

export interface OnboardingAnswers {
  package: OnboardingPackage | '';
  contact: {
    name: string;
    business_name: string;
    email: string;
    phone: string;
  };
  business: {
    industry: string;
    description: string;
    location: string;
    service_area: string;
    years_operating: string;
    target_market: string;
    ideal_customer: string;
    goals: string;
  };
  branding: {
    has_logo: boolean;
    logo_note: string;
    choose_for_me: boolean;
    colors: BrandColor[];
    personality: string;
  };
  website: {
    primary_goal: string;
    secondary_goals: string;
    pages: string[];
    sections: string[];
    special_sections: string;
    navigation: string;
    cta: string;
    portfolio: string;
    testimonials: string;
    faqs: string;
    pricing: string;
    team: string;
    contact_info: string;
  };
  services: ServiceItem[];
  /** Essential-package customers list their services as simple tags. */
  services_simple: string[];
  functionality: {
    selected: string[];
    details: Record<string, string>;
  };
  automation: {
    selected: string[];
    details: Record<string, string>;
  };
  integrations: {
    selected: string[];
    details: Record<string, string>;
  };
  seo: {
    services: string;
    locations: string;
    customers: string;
    keywords: string;
    competitors: string;
    gbp: string;
    existing_domain: string;
    existing_website: string;
    seo_notes: string;
  };
  content: {
    copy: string;
    photos: string;
    videos: string;
    testimonials: string;
    brochures: string;
    existing_content: string;
    provider_notes: string;
  };
  conversion: {
    actions: string[];
    primary_action: string;
  };
  domain: {
    owns_domain: boolean;
    domain: string;
    existing_website: string;
    hosting: string;
    business_email: string;
    gbp: string;
    analytics: string;
    social: string;
  };
  references: DesignReference[];
  special_instructions: string;
}

export const EMPTY_ANSWERS: OnboardingAnswers = {
  package: '',
  contact: { name: '', business_name: '', email: '', phone: '' },
  business: {
    industry: '',
    description: '',
    location: '',
    service_area: '',
    years_operating: '',
    target_market: '',
    ideal_customer: '',
    goals: '',
  },
  branding: {
    has_logo: false,
    logo_note: '',
    choose_for_me: false,
    colors: [],
    personality: '',
  },
  website: {
    primary_goal: '',
    secondary_goals: '',
    pages: [],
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
  services_simple: [],
  functionality: { selected: [], details: {} },
  automation: { selected: [], details: {} },
  integrations: { selected: [], details: {} },
  seo: {
    services: '',
    locations: '',
    customers: '',
    keywords: '',
    competitors: '',
    gbp: '',
    existing_domain: '',
    existing_website: '',
    seo_notes: '',
  },
  content: {
    copy: '',
    photos: '',
    videos: '',
    testimonials: '',
    brochures: '',
    existing_content: '',
    provider_notes: '',
  },
  conversion: { actions: [], primary_action: '' },
  domain: {
    owns_domain: false,
    domain: '',
    existing_website: '',
    hosting: '',
    business_email: '',
    gbp: '',
    analytics: '',
    social: '',
  },
  references: [],
  special_instructions: '',
};

export interface FieldError {
  field: string;
  message: string;
}

const HEX_RE = /^#[0-9a-fA-F]{3,8}$/;
const COLOR_ROLES = ['primary', 'secondary', 'accent', 'background', 'text'] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const MAX = {
  string: 5000,
  line: 300,
  pages: 24,
  selected: 20,
  services: 12,
  colors: 6,
  references: 10,
  detail: 1000,
  itemString: 1000,
  email: 254,
  phone: 20,
};

/** Strips control characters (except none — single line) and trims. */
function clean(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

function cleanLine(value: string): string {
  return clean(value).replace(/[\r\n\t]+/g, ' ');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function bool(value: unknown): boolean {
  return value === true;
}

/** Sanitizes an array of strings: dedupes, trims, caps count + per-item length. */
function stringList(value: unknown, maxItems: number, maxItem: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const s = cleanLine(str(item)).slice(0, maxItem);
    if (!s || out.includes(s)) continue;
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Sanitizes a free-form key→value map (used for feature detail answers). */
function detailMap(value: unknown, allowedKeys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(value)) return out;
  for (const key of allowedKeys) {
    const cleaned = clean(str(value[key])).slice(0, MAX.detail);
    if (cleaned) out[key] = cleaned;
  }
  return out;
}

function sanitizeColors(value: unknown): BrandColor[] {
  if (!Array.isArray(value)) return [];
  const out: BrandColor[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const role = str(item.role);
    const hex = cleanLine(str(item.hex)).slice(0, 9);
    if (!(COLOR_ROLES as readonly string[]).includes(role) || !HEX_RE.test(hex)) continue;
    out.push({ role: role as BrandColor['role'], hex });
    if (out.length >= MAX.colors) break;
  }
  return out;
}

function sanitizeServices(value: unknown): ServiceItem[] {
  if (!Array.isArray(value)) return [];
  const out: ServiceItem[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const svc: ServiceItem = {
      name: cleanLine(str(item.name)).slice(0, 200),
      description: clean(str(item.description)).slice(0, MAX.itemString),
      pricing: cleanLine(str(item.pricing)).slice(0, MAX.line),
      benefits: clean(str(item.benefits)).slice(0, MAX.itemString),
      process: clean(str(item.process)).slice(0, MAX.itemString),
      cta: cleanLine(str(item.cta)).slice(0, MAX.line),
    };
    if (svc.name) {
      out.push(svc);
      if (out.length >= MAX.services) break;
    }
  }
  return out;
}

function sanitizeReferences(value: unknown): DesignReference[] {
  if (!Array.isArray(value)) return [];
  const out: DesignReference[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const url = cleanLine(str(item.url)).slice(0, 500);
    if (!url) continue;
    out.push({
      url,
      type: cleanLine(str(item.type)).slice(0, 40),
      likes: clean(str(item.likes)).slice(0, MAX.itemString),
    });
    if (out.length >= MAX.references) break;
  }
  return out;
}

/**
 * Full allowlisted sanitizer. Unknown top-level keys are dropped, every
 * value is cleaned and capped, and malformed entries are discarded. Returns
 * null only when the payload is not an object at all.
 */
export function sanitizeOnboardingAnswers(input: unknown): OnboardingAnswers | null {
  if (!isRecord(input)) return null;
  const src = input as Record<string, unknown>;
  const contact = isRecord(src.contact) ? src.contact : {};
  const business = isRecord(src.business) ? src.business : {};
  const branding = isRecord(src.branding) ? src.branding : {};
  const website = isRecord(src.website) ? src.website : {};
  const functionality = isRecord(src.functionality) ? src.functionality : {};
  const automation = isRecord(src.automation) ? src.automation : {};
  const integrations = isRecord(src.integrations) ? src.integrations : {};
  const seo = isRecord(src.seo) ? src.seo : {};
  const content = isRecord(src.content) ? src.content : {};
  const conversion = isRecord(src.conversion) ? src.conversion : {};
  const domain = isRecord(src.domain) ? src.domain : {};

  const pkg = cleanLine(str(src.package)).toLowerCase();

  return {
    package: (ONBOARDING_PACKAGES as readonly string[]).includes(pkg) ? (pkg as OnboardingPackage) : '',
    contact: {
      name: cleanLine(str(contact.name)).slice(0, 100),
      business_name: cleanLine(str(contact.business_name)).slice(0, 120),
      email: cleanLine(str(contact.email)).slice(0, MAX.email).toLowerCase(),
      phone: cleanLine(str(contact.phone)).slice(0, MAX.phone),
    },
    business: {
      industry: cleanLine(str(business.industry)).slice(0, MAX.line),
      description: clean(str(business.description)).slice(0, MAX.string),
      location: cleanLine(str(business.location)).slice(0, MAX.line),
      service_area: cleanLine(str(business.service_area)).slice(0, MAX.line),
      years_operating: cleanLine(str(business.years_operating)).slice(0, 80),
      target_market: clean(str(business.target_market)).slice(0, MAX.string),
      ideal_customer: clean(str(business.ideal_customer)).slice(0, MAX.string),
      goals: clean(str(business.goals)).slice(0, MAX.string),
    },
    branding: {
      has_logo: bool(branding.has_logo),
      logo_note: clean(str(branding.logo_note)).slice(0, MAX.line),
      choose_for_me: bool(branding.choose_for_me),
      colors: sanitizeColors(branding.colors),
      personality: clean(str(branding.personality)).slice(0, MAX.string),
    },
    website: {
      primary_goal: clean(str(website.primary_goal)).slice(0, MAX.string),
      secondary_goals: clean(str(website.secondary_goals)).slice(0, MAX.string),
      pages: stringList(website.pages, MAX.pages, 200),
      sections: stringList(website.sections, MAX.pages, 200),
      special_sections: clean(str(website.special_sections)).slice(0, MAX.string),
      navigation: clean(str(website.navigation)).slice(0, MAX.string),
      cta: clean(str(website.cta)).slice(0, MAX.string),
      portfolio: clean(str(website.portfolio)).slice(0, MAX.string),
      testimonials: clean(str(website.testimonials)).slice(0, MAX.string),
      faqs: clean(str(website.faqs)).slice(0, MAX.string),
      pricing: clean(str(website.pricing)).slice(0, MAX.string),
      team: clean(str(website.team)).slice(0, MAX.string),
      contact_info: clean(str(website.contact_info)).slice(0, MAX.string),
    },
    services: sanitizeServices(src.services),
    services_simple: stringList(src.services_simple, 12, 200),
    functionality: {
      selected: stringList(functionality.selected, MAX.selected, 100),
      details: detailMap(functionality.details, [
        'forms',
        'lead_capture',
        'bookings',
        'payments',
        'accounts',
        'dashboards',
        'ecommerce',
        'blog',
        'multilingual',
        'search',
        'calculators',
        'maps',
        'galleries',
        'downloads',
        'reviews',
        'newsletter',
        'other',
      ]),
    },
    automation: {
      selected: stringList(automation.selected, MAX.selected, 100),
      details: detailMap(automation.details, [
        'notifications',
        'email_replies',
        'whatsapp_replies',
        'reminders',
        'lead_capture',
        'crm',
        'followups',
        'customer_notifications',
        'invoices',
        'alerts',
        'other',
      ]),
    },
    integrations: {
      selected: stringList(integrations.selected, MAX.selected, 100),
      details: detailMap(integrations.details, [
        'whatsapp',
        'email',
        'google_maps',
        'google_analytics',
        'social',
        'payments',
        'booking',
        'crm',
        'calendars',
        'software',
        'api',
        'other',
      ]),
    },
    seo: {
      services: clean(str(seo.services)).slice(0, MAX.string),
      locations: clean(str(seo.locations)).slice(0, MAX.string),
      customers: clean(str(seo.customers)).slice(0, MAX.string),
      keywords: clean(str(seo.keywords)).slice(0, MAX.string),
      competitors: clean(str(seo.competitors)).slice(0, MAX.string),
      gbp: cleanLine(str(seo.gbp)).slice(0, 500),
      existing_domain: cleanLine(str(seo.existing_domain)).slice(0, 300),
      existing_website: cleanLine(str(seo.existing_website)).slice(0, 500),
      seo_notes: clean(str(seo.seo_notes)).slice(0, MAX.string),
    },
    content: {
      copy: clean(str(content.copy)).slice(0, MAX.string),
      photos: clean(str(content.photos)).slice(0, MAX.string),
      videos: clean(str(content.videos)).slice(0, MAX.string),
      testimonials: clean(str(content.testimonials)).slice(0, MAX.string),
      brochures: clean(str(content.brochures)).slice(0, MAX.string),
      existing_content: clean(str(content.existing_content)).slice(0, MAX.string),
      provider_notes: clean(str(content.provider_notes)).slice(0, MAX.string),
    },
    conversion: {
      actions: stringList(conversion.actions, MAX.selected, 100),
      primary_action: clean(str(conversion.primary_action)).slice(0, MAX.string),
    },
    domain: {
      owns_domain: bool(domain.owns_domain),
      domain: cleanLine(str(domain.domain)).slice(0, 300),
      existing_website: cleanLine(str(domain.existing_website)).slice(0, 500),
      hosting: cleanLine(str(domain.hosting)).slice(0, 500),
      business_email: cleanLine(str(domain.business_email)).slice(0, 300),
      gbp: cleanLine(str(domain.gbp)).slice(0, 500),
      analytics: cleanLine(str(domain.analytics)).slice(0, 500),
      social: clean(str(domain.social)).slice(0, MAX.string),
    },
    references: sanitizeReferences(src.references),
    special_instructions: clean(str(src.special_instructions)).slice(0, MAX.string),
  };
}

function validEmail(email: string): boolean {
  return email.length > 0 && email.length <= MAX.email && EMAIL_RE.test(email);
}

function validPhone(phone: string): boolean {
  const normalized = phone.replace(/[\s()-]/g, '');
  if (!/^\+?\d{10,15}$/.test(normalized)) return false;
  const digits = normalized.replace(/^\+/, '');
  if (digits.length === 10) return /^[6-9]/.test(digits);
  return digits.length >= 10 && digits.length <= 15;
}

/**
 * Minimum answers required before a submission is accepted. Anything beyond
 * these is encouraged but optional, so customers are never blocked. Colour
 * may be satisfied by the "choose for me" flag.
 */
export function validateAnswersForSubmit(answers: OnboardingAnswers): FieldError[] {
  const errors: FieldError[] = [];
  const push = (field: string, message: string): void => {
    errors.push({ field, message });
  };

  if (!(ONBOARDING_PACKAGES as readonly string[]).includes(answers.package)) {
    push('package', 'Please select a package to continue.');
  }
  if (answers.contact.name.length < 2) {
    push('contact.name', 'Please enter your name.');
  }
  if (answers.contact.business_name.length < 2) {
    push('contact.business_name', 'Please enter your business name.');
  }
  if (!validEmail(answers.contact.email)) {
    push('contact.email', 'Please enter a valid email address.');
  }
  if (!validPhone(answers.contact.phone)) {
    push('contact.phone', 'Please enter a valid 10-digit mobile number.');
  }
  if (answers.business.industry.length < 2) {
    push('business.industry', 'Please tell us your industry.');
  }
  if (answers.business.description.length < 10) {
    push('business.description', 'Please write a short description of your business.');
  }
  if (answers.website.primary_goal.length < 3) {
    push('website.primary_goal', 'Please tell us the main goal of your website.');
  }
  if (answers.branding.colors.length === 0 && !answers.branding.choose_for_me) {
    push('branding.colors', 'Please pick at least one brand colour, or let us choose for you.');
  }

  return errors;
}

export type OnboardingAnswersLike = OnboardingAnswers;
