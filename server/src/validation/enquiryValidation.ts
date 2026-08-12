export const BUSINESS_TYPES = ['restaurant', 'salon', 'clinic', 'retail', 'services', 'other'] as const;
export const PACKAGES = ['essential', 'growth', 'business', 'not_sure'] as const;
export const ENQUIRY_STATUSES = [
  'new',
  'contacted',
  'qualified',
  'proposal_sent',
  'won',
  'lost',
  'archived',
] as const;
/** Where a lead came from. 'website' is the contact form; others are attribution. */
export const LEAD_SOURCES = ['website', 'whatsapp', 'google', 'instagram', 'referral', 'direct', 'other'] as const;

export type BusinessType = (typeof BUSINESS_TYPES)[number];
export type PackageChoice = (typeof PACKAGES)[number];
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number];
export type LeadSource = (typeof LEAD_SOURCES)[number];

export interface EnquiryInput {
  name: string;
  business_name: string;
  email: string;
  phone: string;
  business_type: BusinessType;
  package: PackageChoice;
  message: string;
  source?: LeadSource;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
}

export interface FieldError {
  field: string;
  message: string;
}

export interface ValidationResult {
  data: EnquiryInput | null;
  errors: FieldError[];
}

const NAME_MAX = 100;
const BUSINESS_NAME_MAX = 120;
const EMAIL_MAX = 254;
const MESSAGE_MAX = 2000;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Strips control characters (except newline/tab) so stored text is clean and
 * safe to render, then trims. Length limits are enforced separately so
 * overlong input is rejected rather than silently truncated.
 *
 * Keeps \n / \r / \t so multi-line messages survive intact.
 */
function sanitizeText(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

/**
 * Single-line sanitization for fields that flow into email headers or
 * structured contexts (name, business name, package, etc.). CR/LF are removed
 * entirely so a hostile value can never inject extra email headers
 * (e.g. `Bob\r\nBcc: attacker@evil.com`).
 */
function sanitizeLine(value: string): string {
  return sanitizeText(value).replace(/[\r\n\t]+/g, ' ');
}

function checkLength(errors: FieldError[], field: string, value: string, max: number, message: string): void {
  if (value.length > max) {
    errors.push({ field, message });
  }
}

function isValidEmail(email: string): boolean {
  return email.length <= EMAIL_MAX && EMAIL_RE.test(email);
}

/** Accepts Indian numbers: +91 prefix, optional spaces/dashes/parens, 10–15 digits. */
function isValidPhone(phone: string): boolean {
  const normalized = phone.replace(/[\s()-]/g, '');
  if (!/^\+?\d{10,15}$/.test(normalized)) return false;
  const digits = normalized.replace(/^\+/, '');
  if (digits.length === 10) return /^[6-9]/.test(digits);
  return digits.length >= 10 && digits.length <= 15;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * Validates an incoming enquiry payload. Returns either cleaned data or a
 * list of human-readable per-field errors. All strings are sanitized.
 */
export function validateEnquiry(input: unknown): ValidationResult {
  if (!isRecord(input)) {
    return { data: null, errors: [{ field: '_form', message: 'Invalid request body.' }] };
  }

  const errors: FieldError[] = [];

  // Single-line fields use sanitizeLine so CR/LF can never reach email
  // headers; only the free-text message keeps its line breaks.
  const name = sanitizeLine(str(input.name));
  const businessName = sanitizeLine(str(input.business_name));
  const email = sanitizeLine(str(input.email)).toLowerCase();
  const phone = sanitizeLine(str(input.phone));
  const businessType = sanitizeLine(str(input.business_type)).toLowerCase();
  const pkg = sanitizeLine(str(input.package)).toLowerCase();
  const message = sanitizeText(str(input.message));
  const source = sanitizeLine(str(input.source)).toLowerCase();
  const utmSource = sanitizeLine(str(input.utm_source)).toLowerCase().slice(0, 60);
  const utmMedium = sanitizeLine(str(input.utm_medium)).toLowerCase().slice(0, 60);
  const utmCampaign = sanitizeLine(str(input.utm_campaign)).toLowerCase().slice(0, 60);

  checkLength(errors, 'name', name, NAME_MAX, `Name must be ${NAME_MAX} characters or fewer.`);
  checkLength(
    errors,
    'business_name',
    businessName,
    BUSINESS_NAME_MAX,
    `Business name must be ${BUSINESS_NAME_MAX} characters or fewer.`,
  );
  checkLength(
    errors,
    'message',
    message,
    MESSAGE_MAX,
    `Please keep your message under ${MESSAGE_MAX.toLocaleString('en-IN')} characters.`,
  );

  if (name.length < 2) {
    errors.push({ field: 'name', message: 'Please enter your name (at least 2 characters).' });
  }
  if (businessName.length < 2) {
    errors.push({ field: 'business_name', message: 'Please enter your business name.' });
  }
  if (!isValidEmail(email)) {
    errors.push({ field: 'email', message: 'Please enter a valid email address.' });
  }
  if (!isValidPhone(phone)) {
    errors.push({
      field: 'phone',
      message: 'Please enter a valid 10-digit mobile number (e.g. 98765 43210).',
    });
  }
  if (!(BUSINESS_TYPES as readonly string[]).includes(businessType)) {
    errors.push({ field: 'business_type', message: 'Please choose a business type.' });
  }
  if (!(PACKAGES as readonly string[]).includes(pkg)) {
    errors.push({ field: 'package', message: 'Please choose a package.' });
  }
  if (source !== '' && !(LEAD_SOURCES as readonly string[]).includes(source)) {
    errors.push({ field: 'source', message: 'Unknown lead source.' });
  }

  if (errors.length > 0) {
    return { data: null, errors };
  }

  return {
    data: {
      name,
      business_name: businessName,
      email,
      phone,
      business_type: businessType as BusinessType,
      package: pkg as PackageChoice,
      message,
      source: (source || 'website') as LeadSource,
      utm_source: utmSource || undefined,
      utm_medium: utmMedium || undefined,
      utm_campaign: utmCampaign || undefined,
    },
    errors,
  };
}
