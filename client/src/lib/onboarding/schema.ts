/**
 * WebWaale client onboarding questionnaire.
 *
 * A single declarative schema drives the whole wizard: which sections a
 * package sees, which fields are required, and which fields only appear when
 * the customer picks a related feature. The server sanitizes every answer
 * independently — this schema is purely the client-side experience.
 */

export type PackageId = 'essential' | 'growth' | 'business';

export const PACKAGES: { id: PackageId; name: string; price: string; blurb: string }[] = [
  {
    id: 'essential',
    name: 'Essential',
    price: '₹9,999',
    blurb: 'A polished, professional website. We ask the essentials — nothing overwhelming.',
  },
  {
    id: 'growth',
    name: 'Growth',
    price: '₹19,999',
    blurb: 'Everything in Essential, plus the forms, tools and integrations your business needs.',
  },
  {
    id: 'business',
    name: 'Business',
    price: '₹34,999',
    blurb: 'The complete WebWaale solution — a deeply customized website and business system.',
  },
];

export const PACKAGE_NAMES: Record<PackageId, string> = {
  essential: 'Essential',
  growth: 'Growth',
  business: 'Business',
};

export const PACKAGE_PRICES: Record<PackageId, string> = {
  essential: '₹9,999',
  growth: '₹19,999',
  business: '₹34,999',
};

// --- Answers model (mirrors the server-side sanitizer) ----------------------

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

export interface Answers {
  package: PackageId | '';
  contact: { name: string; business_name: string; email: string; phone: string };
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
  functionality: { selected: string[]; details: Record<string, string> };
  automation: { selected: string[]; details: Record<string, string> };
  integrations: { selected: string[]; details: Record<string, string> };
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
  conversion: { actions: string[]; primary_action: string };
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

export function emptyAnswers(pkg: PackageId | '' = ''): Answers {
  return {
    package: pkg,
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
    branding: { has_logo: false, logo_note: '', choose_for_me: false, colors: [], personality: '' },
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
}

/** Sets a dot-path value on the answers object (returns a new object). */
export function setPath<T extends Answers>(answers: T, path: string, value: unknown): T {
  const keys = path.split('.');
  const clone = structuredClone(answers) as Record<string, unknown>;
  let cursor: Record<string, unknown> = clone;
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = keys[i];
    if (typeof cursor[key] !== 'object' || cursor[key] === null) {
      cursor[key] = {};
    }
    cursor = cursor[key] as Record<string, unknown>;
  }
  cursor[keys[keys.length - 1]] = value;
  return clone as T;
}

/** Reads a dot-path value from the answers object. */
export function getPath(answers: Answers, path: string): unknown {
  let cursor: unknown = answers;
  for (const key of path.split('.')) {
    if (typeof cursor !== 'object' || cursor === null) return undefined;
    cursor = (cursor as Record<string, unknown>)[key];
  }
  return cursor;
}

// --- Option lists -----------------------------------------------------------

export const INDUSTRY_OPTIONS = [
  { value: 'restaurant', label: 'Restaurant / Café / Food' },
  { value: 'salon', label: 'Salon / Barbershop / Beauty' },
  { value: 'clinic', label: 'Clinic / Healthcare' },
  { value: 'retail', label: 'Retail / Shop' },
  { value: 'services', label: 'Local Services (electrician, plumber, etc.)' },
  { value: 'gym', label: 'Gym / Fitness' },
  { value: 'education', label: 'Education / Coaching / Tuition' },
  { value: 'realestate', label: 'Real Estate / Property' },
  { value: 'agency', label: 'Agency / Consulting' },
  { value: 'other', label: 'Something else' },
];

export const STYLE_OPTIONS = [
  { value: 'minimal', label: 'Minimal & clean' },
  { value: 'premium', label: 'Premium & high-end' },
  { value: 'corporate', label: 'Corporate & professional' },
  { value: 'modern', label: 'Modern & fresh' },
  { value: 'luxury', label: 'Luxury & elegant' },
  { value: 'bold', label: 'Bold & energetic' },
  { value: 'playful', label: 'Playful & friendly' },
  { value: 'warm', label: 'Warm & welcoming' },
  { value: 'technical', label: 'Technical & precise' },
  { value: 'dark', label: 'Dark & moody' },
  { value: 'light', label: 'Light & airy' },
  { value: 'traditional', label: 'Traditional & classic' },
];

export const FUNCTIONALITY_OPTIONS = [
  { value: 'contact_forms', label: 'Contact forms' },
  { value: 'quote_requests', label: 'Quote / estimate requests' },
  { value: 'bookings', label: 'Appointment / booking scheduling' },
  { value: 'payments', label: 'Online payments' },
  { value: 'ecommerce', label: 'Online store (products + cart)' },
  { value: 'memberships', label: 'Memberships / subscriptions' },
  { value: 'accounts', label: 'Customer login / accounts' },
  { value: 'dashboards', label: 'Customer dashboards' },
  { value: 'blog', label: 'Blog / news section' },
  { value: 'newsletter', label: 'Newsletter signup' },
  { value: 'galleries', label: 'Photo / video gallery' },
  { value: 'maps', label: 'Google Maps & directions' },
  { value: 'search', label: 'Site search' },
  { value: 'filters', label: 'Filters / catalogues' },
  { value: 'calculators', label: 'Calculators / estimators' },
  { value: 'downloads', label: 'File downloads (menu, brochure, forms)' },
  { value: 'reviews', label: 'Customer reviews / testimonials display' },
  { value: 'multilingual', label: 'Multiple languages' },
  { value: 'custom_tools', label: 'Custom tools / features' },
  { value: 'api', label: 'Integration with other software' },
];

export const AUTOMATION_OPTIONS = [
  { value: 'notifications', label: 'Instant enquiry notifications' },
  { value: 'email_replies', label: 'Automatic email replies / confirmations' },
  { value: 'whatsapp_replies', label: 'WhatsApp auto-replies' },
  { value: 'reminders', label: 'Appointment reminders' },
  { value: 'lead_capture', label: 'Lead capture into a CRM' },
  { value: 'crm', label: 'CRM integration' },
  { value: 'followups', label: 'Automatic follow-ups' },
  { value: 'customer_notifications', label: 'Order / status updates to customers' },
  { value: 'invoices', label: 'Invoice generation' },
  { value: 'alerts', label: 'Internal alerts (email/WhatsApp)' },
];

export const INTEGRATION_OPTIONS = [
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email (Gmail, business email…)' },
  { value: 'google_maps', label: 'Google Maps' },
  { value: 'google_analytics', label: 'Google Analytics / Search Console' },
  { value: 'social', label: 'Social media (Instagram, Facebook…)' },
  { value: 'payments', label: 'Payment provider (Razorpay, UPI…)' },
  { value: 'booking', label: 'Booking platform (Practo, BookMyShow…)' },
  { value: 'crm', label: 'CRM (Zoho, HubSpot…)' },
  { value: 'calendars', label: 'Calendar (Google Calendar…)' },
  { value: 'software', label: 'Existing software you already use' },
  { value: 'api', label: 'Custom API integration' },
];

export const CONVERSION_ACTIONS = [
  { value: 'call', label: 'Call you' },
  { value: 'whatsapp', label: 'Message on WhatsApp' },
  { value: 'quote', label: 'Request a quote' },
  { value: 'book', label: 'Book an appointment' },
  { value: 'purchase', label: 'Buy / order online' },
  { value: 'enquiry', label: 'Submit an enquiry' },
  { value: 'visit', label: 'Find & visit your location' },
  { value: 'download', label: 'Download something' },
];

export const REFERENCE_TYPES = [
  { value: 'love', label: 'A website I love' },
  { value: 'dislike', label: 'A website I dislike' },
  { value: 'competitor', label: 'A competitor website' },
  { value: 'instagram', label: 'Instagram profile' },
  { value: 'pinterest', label: 'Pinterest board' },
  { value: 'other', label: 'Other inspiration' },
];

export const PROVIDER_CHOICES = [
  { value: 'client', label: 'I will provide it' },
  { value: 'webwaale', label: 'WebWaale should create / help with it' },
];

export const COLOR_ROLES: { role: BrandColor['role']; label: string; hint: string }[] = [
  { role: 'primary', label: 'Primary', hint: 'Your main brand colour' },
  { role: 'secondary', label: 'Secondary', hint: 'A supporting colour' },
  { role: 'accent', label: 'Accent', hint: 'For buttons & highlights' },
  { role: 'background', label: 'Background', hint: 'Optional — page background' },
  { role: 'text', label: 'Text', hint: 'Optional — text colour' },
];

export const STYLE_PRESETS: { name: string; colors: BrandColor[] }[] = [
  { name: 'Warm & inviting', colors: [{ role: 'primary', hex: '#C1440E' }, { role: 'accent', hex: '#E8A33D' }] },
  { name: 'Fresh green', colors: [{ role: 'primary', hex: '#1F7A44' }, { role: 'accent', hex: '#FFC857' }] },
  { name: 'Trustworthy blue', colors: [{ role: 'primary', hex: '#1D5FD6' }, { role: 'accent', hex: '#E8560D' }] },
  { name: 'Elegant dark', colors: [{ role: 'primary', hex: '#1D1A14' }, { role: 'accent', hex: '#D9A441' }] },
  { name: 'Modern purple', colors: [{ role: 'primary', hex: '#5B21B6' }, { role: 'accent', hex: '#EC4899' }] },
  { name: 'Premium black & gold', colors: [{ role: 'primary', hex: '#111111' }, { role: 'accent', hex: '#C9A227' }] },
];

// --- Field & section definitions --------------------------------------------

export type FieldType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'multiselect'
  | 'toggle'
  | 'tags'
  | 'colors'
  | 'services'
  | 'references'
  | 'logoUpload'
  | 'assetUpload'
  | 'radio'
  | 'checkboxGroup';

export interface FieldDef {
  key: string;
  type: FieldType;
  label: string;
  help?: string;
  placeholder?: string;
  options?: { value: string; label: string }[];
  /** Packages that require this field. Empty = optional everywhere. */
  requiredFor?: PackageId[];
  /** Extra packages that do NOT see this field (defaults to all). */
  exceptFor?: PackageId[];
  showIf?: (answers: Answers) => boolean;
  maxItems?: number;
  /** For multiselect: which detail keys become visible when each option is picked. */
  detailKey?: string;
}

export interface SectionDef {
  id: string;
  title: string;
  subtitle: string;
  /** Packages that see this whole section. */
  forPackages: PackageId[] | 'all';
  fields: FieldDef[];
}

const fg = (answers: Answers, group: 'functionality' | 'automation' | 'integrations', value: string): boolean => {
  const selected = answers[group]?.selected ?? [];
  return selected.includes(value);
};

export const SECTIONS: SectionDef[] = [
  {
    id: 'business',
    title: 'Your Business',
    subtitle: 'Let us understand what your business is and what makes it special.',
    forPackages: 'all',
    fields: [
      { key: 'contact.name', type: 'text', label: 'Your name', requiredFor: ['essential', 'growth', 'business'], placeholder: 'e.g. Priya Sharma' },
      { key: 'contact.business_name', type: 'text', label: 'Business name', requiredFor: ['essential', 'growth', 'business'], placeholder: 'e.g. Priya Café' },
      { key: 'contact.email', type: 'text', label: 'Email address', requiredFor: ['essential', 'growth', 'business'], help: 'We will send your form confirmation here.', placeholder: 'you@example.com' },
      { key: 'contact.phone', type: 'text', label: 'Phone / WhatsApp number', requiredFor: ['essential', 'growth', 'business'], help: 'With country code if you have one, e.g. +91 98765 43210.', placeholder: '+91 98765 43210' },
      { key: 'business.industry', type: 'select', label: 'What kind of business is it?', requiredFor: ['essential', 'growth', 'business'], options: INDUSTRY_OPTIONS, help: 'Choose the closest match — you can tell us more below.' },
      { key: 'business.description', type: 'textarea', label: 'Describe your business', requiredFor: ['essential', 'growth', 'business'], help: 'In your own words — what do you do, what do you sell, what makes you different from competitors? 3–5 sentences is perfect.', placeholder: 'We run a family café in Pune serving South Indian breakfast…' },
      { key: 'business.location', type: 'text', label: 'Where are you located?', help: 'City or area, e.g. "Kothrud, Pune".', placeholder: 'e.g. Kothrud, Pune' },
      { key: 'business.service_area', type: 'text', label: 'Where do your customers come from?', help: 'Your service area — e.g. "All of Pune", "Jaipur city", "Home delivery across India".', placeholder: 'e.g. All of Pune' },
      { key: 'business.years_operating', type: 'text', label: 'How long have you been operating?', help: 'e.g. "Since 2015", "3 years", "New business".', placeholder: 'e.g. Since 2015' },
    ],
  },
  {
    id: 'customers',
    title: 'Your Customers',
    subtitle: 'The more we know about who you serve, the better we can speak to them.',
    forPackages: ['growth', 'business'],
    fields: [
      { key: 'business.target_market', type: 'textarea', label: 'Who is your target market?', help: 'e.g. families in the neighbourhood, working professionals, students, brides-to-be…' },
      { key: 'business.ideal_customer', type: 'textarea', label: 'Describe your ideal customer', help: 'What do they want? What problem do you solve for them?' },
      { key: 'business.goals', type: 'textarea', label: 'What are your main business goals right now?', help: 'e.g. more walk-ins, online orders, bookings, brand awareness…' },
    ],
  },
  {
    id: 'brand',
    title: 'Your Brand',
    subtitle: 'Colours, logo and personality — the visual identity of your website.',
    forPackages: 'all',
    fields: [
      { key: 'branding.has_logo', type: 'toggle', label: 'Do you already have a logo?', help: 'If yes, upload it in the next step. If not, no problem.' },
      { key: 'branding.logo_note', type: 'text', label: 'Anything we should know about your logo?', showIf: (a) => a.branding.has_logo, placeholder: 'e.g. it is on our Instagram page, a designer made it in 2023…' },
      { key: 'branding.choose_for_me', type: 'toggle', label: 'Not sure about colours? Let us choose for you.', help: 'We will pick a palette that suits your industry and personality.' },
      { key: 'branding.colors', type: 'colors', label: 'Choose your brand colours', requiredFor: ['essential', 'growth', 'business'], help: 'Click a swatch to pick. Exact HEX codes are saved.', showIf: (a) => !a.branding.choose_for_me },
      { key: 'branding.personality', type: 'textarea', label: 'Describe your brand personality', exceptFor: ['essential'], help: 'How should your business feel? e.g. "friendly and family-run", "premium and exclusive", "young and energetic".' },
    ],
  },
  {
    id: 'website',
    title: 'Your Website',
    subtitle: 'What the website should achieve, and the pages you need.',
    forPackages: 'all',
    fields: [
      { key: 'website.primary_goal', type: 'textarea', label: 'What is the #1 thing your website must do?', requiredFor: ['essential', 'growth', 'business'], help: 'e.g. "get people to book a table", "sell gift boxes online", "make the business look professional".' },
      { key: 'website.secondary_goals', type: 'textarea', label: 'Any other goals?', exceptFor: ['essential'], placeholder: 'e.g. build an email list, show photos, share the menu…' },
      { key: 'website.pages', type: 'tags', label: 'Which pages do you want?', exceptFor: ['essential'], help: 'Type a page and press Enter. e.g. Home, About, Services, Menu, Gallery, Contact.', placeholder: 'e.g. Menu', maxItems: 20 },
      { key: 'website.sections', type: 'tags', label: 'Which sections matter most on the homepage?', help: 'e.g. Hero, About, Services, Menu, Reviews, FAQs, Map, Contact form…', placeholder: 'e.g. Reviews', maxItems: 16 },
      { key: 'website.navigation', type: 'text', label: 'Any preference for the menu / navigation?', exceptFor: ['essential'], placeholder: 'e.g. keep it simple: 4 items; put Services first' },
      { key: 'website.cta', type: 'textarea', label: 'What should the main button say and do?', exceptFor: ['essential'], placeholder: 'e.g. a big "Book Now" button that opens WhatsApp' },
      { key: 'website.portfolio', type: 'text', label: 'Portfolio / past work?', showIf: (a) => (a.website.pages ?? []).some((p) => /portfolio|gallery|work|projects/i.test(p)), help: 'Link or describe the work you would like to show.' },
      { key: 'website.testimonials', type: 'text', label: 'Customer reviews or testimonials to feature?', help: 'Paste a few, or tell us where we can find them (Google reviews, Instagram…).' },
      { key: 'website.faqs', type: 'text', label: 'Frequently asked questions?', help: 'A few common questions your customers ask — or we can write them for you.' },
      { key: 'website.pricing', type: 'text', label: 'Should the site show prices?', exceptFor: ['essential'], help: 'e.g. menu prices, service rates, packages. Paste or describe.' },
      { key: 'website.team', type: 'text', label: 'Team / About section — who should visitors meet?', help: 'Names, roles, photos. e.g. "Ravi (founder) + 8 staff".' },
      { key: 'website.contact_info', type: 'textarea', label: 'Contact details to display', exceptFor: ['essential'], help: 'Phone, WhatsApp, email, address, hours — anything customers need to reach you.' },
    ],
  },
  {
    id: 'services',
    title: 'Your Services',
    subtitle: 'Tell us what you offer — we will present each one properly.',
    forPackages: 'all',
    fields: [
      {
        key: 'services',
        type: 'services',
        label: 'Your services / products',
        help: 'Add each service separately. The more detail, the better we can sell it on your site.',
        exceptFor: ['essential'],
      },
      {
        key: 'services_simple',
        type: 'tags',
        label: 'List your main services',
        help: 'Type a service and press Enter — e.g. "Birthday cakes", "Catering", "Custom orders".',
        placeholder: 'e.g. Catering',
        maxItems: 12,
        showIf: (a) => a.package === 'essential',
      },
    ],
  },
  {
    id: 'design',
    title: 'Design Preferences',
    subtitle: 'The look, feel and references that help us design something you love.',
    forPackages: 'all',
    fields: [
      { key: 'branding.personality', type: 'textarea', label: 'How should the website feel?', showIf: (a) => a.package === 'essential', help: 'e.g. "warm and friendly", "premium", "bold and modern".' },
      { key: 'website.cta', type: 'textarea', label: 'What should visitors do after seeing your site?', showIf: (a) => a.package === 'essential', help: 'e.g. call you, WhatsApp you, visit the shop.' },
      {
        key: 'conversion.actions',
        type: 'checkboxGroup',
        label: 'What should a visitor be able to do on your website?',
        exceptFor: ['essential'],
        options: CONVERSION_ACTIONS,
      },
      { key: 'conversion.primary_action', type: 'textarea', label: 'What is the single most important action you want visitors to take?', exceptFor: ['essential'], placeholder: 'e.g. book a table for dinner' },
      {
        key: 'references',
        type: 'references',
        label: 'Websites & inspiration',
        exceptFor: ['essential'],
        help: 'Websites you love or dislike, competitor sites, Instagram/Pinterest links. Tell us what you like about each — this is gold for the designer.',
        maxItems: 10,
      },
    ],
  },
  {
    id: 'functionality',
    title: 'Features & Functionality',
    subtitle: 'What the website should actually do.',
    forPackages: ['growth', 'business'],
    fields: [
      { key: 'functionality.selected', type: 'multiselect', label: 'Select the features you need', options: FUNCTIONALITY_OPTIONS, maxItems: 20, detailKey: 'functionality' },
      // Conditional detail questions
      { key: 'functionality.details.bookings', type: 'textarea', label: 'Tell us about your bookings', showIf: (a) => fg(a, 'functionality', 'bookings'), help: 'What is being booked? How should the customer pick a date/time?' },
      { key: 'functionality.details.payments', type: 'textarea', label: 'Tell us about payments', showIf: (a) => fg(a, 'functionality', 'payments'), help: 'What payment methods? UPI, Razorpay, cards? One-time or recurring?' },
      { key: 'functionality.details.ecommerce', type: 'textarea', label: 'Tell us about your store', showIf: (a) => fg(a, 'functionality', 'ecommerce'), help: 'What are you selling? Roughly how many products? Delivery or pickup?' },
      { key: 'functionality.details.multilingual', type: 'textarea', label: 'Which languages?', showIf: (a) => fg(a, 'functionality', 'multilingual'), help: 'e.g. English + Hindi, with a language switcher.' },
      { key: 'functionality.details.accounts', type: 'textarea', label: 'Customer accounts — what should they do?', showIf: (a) => fg(a, 'functionality', 'accounts'), help: 'e.g. track orders, save favourites, download invoices.' },
      { key: 'functionality.details.dashboards', type: 'textarea', label: 'Dashboards — who sees what?', showIf: (a) => fg(a, 'functionality', 'dashboards'), help: 'What information should a logged-in customer see?' },
      { key: 'functionality.details.blog', type: 'textarea', label: 'Blog — what will you write about?', showIf: (a) => fg(a, 'functionality', 'blog'), help: 'Topics, rough post count, who writes it.' },
      { key: 'functionality.details.other', type: 'textarea', label: 'Anything else the site must do?', showIf: (a) => fg(a, 'functionality', 'custom_tools') || fg(a, 'functionality', 'api'), help: 'Describe the custom feature or the software you want to connect.' },
    ],
  },
  {
    id: 'automation',
    title: 'Automation',
    subtitle: 'What should the website do automatically, so you can focus on the business?',
    forPackages: ['business'],
    fields: [
      { key: 'automation.selected', type: 'multiselect', label: 'What would you like to automate?', options: AUTOMATION_OPTIONS, maxItems: 20, detailKey: 'automation' },
      { key: 'automation.details.notifications', type: 'textarea', label: 'Who should get notified, and how?', showIf: (a) => fg(a, 'automation', 'notifications'), help: 'e.g. email every new enquiry to you, WhatsApp alert for orders.' },
      { key: 'automation.details.whatsapp_replies', type: 'textarea', label: 'WhatsApp auto-replies', showIf: (a) => fg(a, 'automation', 'whatsapp_replies'), help: 'What message should customers get automatically? When?' },
      { key: 'automation.details.reminders', type: 'textarea', label: 'Appointment reminders', showIf: (a) => fg(a, 'automation', 'reminders'), help: 'When should reminders go out — 1 day before? Via SMS, WhatsApp or email?' },
      { key: 'automation.details.other', type: 'textarea', label: 'Any other automation ideas?', showIf: (a) => fg(a, 'automation', 'followups') || fg(a, 'automation', 'invoices') || fg(a, 'automation', 'alerts'), help: 'Describe the workflow you have in mind.' },
    ],
  },
  {
    id: 'integrations',
    title: 'Integrations',
    subtitle: 'Connect the website to the tools you already use.',
    forPackages: ['growth', 'business'],
    fields: [
      { key: 'integrations.selected', type: 'multiselect', label: 'Which tools should the website connect to?', options: INTEGRATION_OPTIONS, maxItems: 20, detailKey: 'integrations' },
      { key: 'integrations.details.whatsapp', type: 'textarea', label: 'WhatsApp — which number & for what?', showIf: (a) => fg(a, 'integrations', 'whatsapp'), help: 'e.g. +91 98765 43210 — chat button + enquiry notifications.' },
      { key: 'integrations.details.social', type: 'textarea', label: 'Social media links', showIf: (a) => fg(a, 'integrations', 'social'), help: 'Instagram, Facebook, YouTube — paste your profile links.' },
      { key: 'integrations.details.software', type: 'textarea', label: 'Existing software you use', showIf: (a) => fg(a, 'integrations', 'software') || fg(a, 'integrations', 'crm') || fg(a, 'integrations', 'booking'), help: 'e.g. we use Zoho CRM and Practo for appointments.' },
      { key: 'integrations.details.api', type: 'textarea', label: 'Custom integration', showIf: (a) => fg(a, 'integrations', 'api'), help: 'What software/API should the website talk to? Do you have documentation?' },
    ],
  },
  {
    id: 'content',
    title: 'Content',
    subtitle: 'Who provides the words and pictures? We plan for both.',
    forPackages: 'all',
    fields: [
      { key: 'content.copy', type: 'radio', label: 'Website text (the words on your site)', options: PROVIDER_CHOICES, help: 'We can write it all for you — many customers prefer this.' },
      { key: 'content.photos', type: 'radio', label: 'Photographs', options: PROVIDER_CHOICES, help: 'Your own photos or tasteful professional stock imagery.' },
      { key: 'content.videos', type: 'radio', label: 'Videos', options: PROVIDER_CHOICES },
      { key: 'content.testimonials', type: 'radio', label: 'Customer testimonials', options: PROVIDER_CHOICES },
      { key: 'content.brochures', type: 'radio', label: 'Brochures / PDFs / menus', options: PROVIDER_CHOICES },
      { key: 'content.existing_content', type: 'textarea', label: 'Existing website content?', help: 'If you already have a website, what should we keep or reuse? Paste links or describe.' },
      { key: 'content.provider_notes', type: 'textarea', label: 'Anything about content we should know?', help: 'e.g. "our photos are on Instagram", "menu changes monthly".' },
    ],
  },
  {
    id: 'seo',
    title: 'SEO & Domain',
    subtitle: 'Help customers find you on Google.',
    forPackages: ['growth', 'business'],
    fields: [
      { key: 'seo.services', type: 'textarea', label: 'Which services should people find you for on Google?', help: 'e.g. "best dosa in Pune", "emergency electrician Jaipur".' },
      { key: 'seo.locations', type: 'text', label: 'Which locations matter for you?', placeholder: 'e.g. Pune, Kothrud, Baner' },
      { key: 'seo.customers', type: 'text', label: 'Who searches for you?', placeholder: 'e.g. couples planning weddings, small shop owners' },
      { key: 'seo.keywords', type: 'textarea', label: 'Any keywords you care about?', help: 'Words customers type to find you. Paste as many as you like.' },
      { key: 'seo.competitors', type: 'textarea', label: 'Competitors we should outrank?', help: 'Names or websites — we research them.' },
      { key: 'domain.owns_domain', type: 'toggle', label: 'Do you already own a domain name?', help: 'e.g. priyacafe.com — if not, we help you get one.' },
      { key: 'domain.domain', type: 'text', label: 'Your domain', showIf: (a) => a.domain.owns_domain, placeholder: 'e.g. priyacafe.com' },
      { key: 'seo.gbp', type: 'text', label: 'Google Business Profile?', help: 'If your business is on Google Maps, paste the link — we connect everything.' },
      { key: 'domain.existing_website', type: 'text', label: 'Existing website?', help: 'Paste the URL — we will look before we build.' },
      { key: 'domain.hosting', type: 'text', label: 'Existing hosting?', help: 'e.g. GoDaddy, Hostinger, or "not sure".' },
      { key: 'domain.business_email', type: 'text', label: 'Existing business email?', help: 'e.g. info@priyacafe.com — or do you need one set up?' },
      { key: 'domain.social', type: 'textarea', label: 'Social media links', help: 'Instagram, Facebook, YouTube — paste them all.' },
      { key: 'seo.seo_notes', type: 'textarea', label: 'Anything else for SEO?', help: 'Existing analytics, old rankings, previous agency work…' },
    ],
  },
  {
    id: 'assets',
    title: 'Logo & Assets',
    subtitle: 'Upload your logo and any files that will help us build.',
    forPackages: 'all',
    fields: [
      { key: '_logo', type: 'logoUpload', label: 'Your logo', help: 'PNG, JPG, WEBP, GIF or PDF, up to 5 MB. SVG accepted — we download it safely.' },
      { key: '_assets', type: 'assetUpload', label: 'Other files & photos', help: 'Menus, brochures, product photos, price lists… up to 12 files total.', maxItems: 11 },
    ],
  },
  {
    id: 'final',
    title: 'Final Requirements',
    subtitle: 'Anything else, then review and submit.',
    forPackages: 'all',
    fields: [
      { key: 'special_instructions', type: 'textarea', label: 'Special instructions or notes', help: 'Deadlines, must-haves, things to avoid, anything your project needs.' },
    ],
  },
];

/** Sections visible for a package, honouring showIf conditions. */
export function visibleSections(pkg: PackageId, answers: Answers): SectionDef[] {
  return SECTIONS.filter((section) => {
    if (section.forPackages !== 'all' && !(section.forPackages as PackageId[]).includes(pkg)) return false;
    return true;
  }).map((section) => ({
    ...section,
    fields: section.fields.filter((field) => visibleField(field, pkg, answers)),
  }));
}

export function visibleField(field: FieldDef, pkg: PackageId, answers: Answers): boolean {
  if (field.exceptFor?.includes(pkg)) return false;
  if (field.showIf && !field.showIf(answers)) return false;
  return true;
}

export function isRequired(field: FieldDef, pkg: PackageId): boolean {
  return (field.requiredFor ?? []).includes(pkg);
}
