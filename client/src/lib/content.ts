export interface PackageTier {
  id: 'essential' | 'growth' | 'business';
  name: string;
  price: string;
  per: string;
  tagline: string;
  features: string[];
  recommended?: boolean;
  cta: string;
}

export const PACKAGES: PackageTier[] = [
  {
    id: 'essential',
    name: 'Essential',
    price: '₹9,999',
    per: 'one-time',
    tagline: 'A polished single page to get you online fast.',
    features: [
      '1-page website',
      'Mobile-first responsive design',
      'Contact form & WhatsApp button',
      'Basic SEO — title, description, sitemap',
      '2 rounds of revisions',
      'Delivered in ~7 days',
    ],
    cta: 'Get Essential',
  },
  {
    id: 'growth',
    name: 'Growth',
    price: '₹19,999',
    per: 'one-time',
    tagline: 'A complete small-business site that works for you.',
    recommended: true,
    features: [
      'Up to 5 pages',
      'Custom design & branding',
      'Google Maps embed & enquiry form',
      'Basic SEO + analytics setup',
      '4 rounds of revisions',
      'Delivered in ~14 days',
    ],
    cta: 'Get Growth',
  },
  {
    id: 'business',
    name: 'Business',
    price: '₹34,999',
    per: 'one-time',
    tagline: 'More pages, more reach, more tools to grow.',
    features: [
      'Up to 10 pages',
      'Blog or portfolio section',
      'Advanced SEO fundamentals',
      'Booking / catalogue features',
      '6 rounds of revisions',
      'Priority support for 30 days',
    ],
    cta: 'Get Business',
  },
];

export const BUSINESS_TYPE_OPTIONS = [
  { value: 'restaurant', label: 'Restaurant / Café' },
  { value: 'salon', label: 'Salon / Barbershop' },
  { value: 'clinic', label: 'Clinic / Healthcare' },
  { value: 'retail', label: 'Retail / Shop' },
  { value: 'services', label: 'Local Services' },
  { value: 'other', label: 'Something else' },
];

export const PACKAGE_OPTIONS = [
  { value: 'essential', label: 'Essential — ₹9,999' },
  { value: 'growth', label: 'Growth — ₹19,999' },
  { value: 'business', label: 'Business — ₹34,999' },
  { value: 'not_sure', label: 'Not sure yet' },
];

export interface Faq {
  q: string;
  a: string;
}

export const FAQS: Faq[] = [
  {
    q: 'How long does a website take?',
    a: 'Most websites go live within 7–21 days depending on the package and how quickly you share content like photos and menus. We agree on a clear timeline before we start.',
  },
  {
    q: 'Do I need to provide content?',
    a: "No — we draft the copy for you. If you already have a logo, photos or a menu, great. If not, we use tasteful free imagery and you can swap in your own photos later, anytime.",
  },
  {
    q: 'Can I request changes?',
    a: 'Yes. Every package includes revision rounds during the build. After launch, small text changes are quick to make, and larger updates can be handled through a maintenance plan.',
  },
  {
    q: 'Will it work on phones?',
    a: 'Always. Every site is designed mobile-first, so it looks and works beautifully on the phones your customers actually use — no pinching or zooming required.',
  },
  {
    q: 'Can you redesign my existing website?',
    a: 'Yes — that is one of our core services. We review your current site, keep what works, and rebuild the rest with a modern, mobile-friendly design without losing your content.',
  },
  {
    q: 'What happens after launch?',
    a: 'We hand over full access, walk you through the basics, and stay available for questions. Optional maintenance plans cover updates, backups and small changes.',
  },
  {
    q: 'What happens after I submit an enquiry?',
    a: 'We reply within one business day with a short call to understand your needs, then send a clear fixed-price proposal. No pressure, no jargon, no obligation.',
  },
  {
    q: 'How much will hosting cost?',
    a: 'Hosting is separate and fully transparent — typically ₹500–₹2,000 per year for a small business website. We set it up with you and explain every rupee.',
  },
];

export interface ShowcaseProject {
  id: string;
  industry: string;
  name: string;
  location: string;
  headline: string;
  cta: string;
  theme: {
    bg: string;
    card: string;
    ink: string;
    accent: string;
    muted: string;
    url: string;
  };
}

/** Fictional sample projects used purely for illustration. */
export const SHOWCASE_PROJECTS: ShowcaseProject[] = [
  {
    id: 'restaurant',
    industry: 'Restaurant',
    name: 'Annapurna Kitchen',
    location: 'Udaipur, Rajasthan',
    headline: 'Homemade Rajasthani thalis, delivered hot',
    cta: 'Order Now',
    theme: {
      bg: '#f8eddf',
      card: '#ffffff',
      ink: '#3d2a1d',
      accent: '#c1440e',
      muted: '#96755c',
      url: 'annapurnakitchen.in',
    },
  },
  {
    id: 'salon',
    industry: 'Salon / Barbershop',
    name: 'Ravi & Sons Barbershop',
    location: 'Surat, Gujarat',
    headline: 'Sharp cuts. Steady hands. Since 1998.',
    cta: 'Book a Slot',
    theme: {
      bg: '#232020',
      card: '#2f2b2b',
      ink: '#f6f1e7',
      accent: '#d9a441',
      muted: '#a89f94',
      url: 'ravisons.in',
    },
  },
  {
    id: 'clinic',
    industry: 'Clinic',
    name: 'WellCare Family Clinic',
    location: 'Pune, Maharashtra',
    headline: 'Family healthcare, minus the waiting room',
    cta: 'Book Appointment',
    theme: {
      bg: '#e7f1ee',
      card: '#ffffff',
      ink: '#15383a',
      accent: '#0e7c7b',
      muted: '#5d7c7c',
      url: 'wellcarepune.in',
    },
  },
  {
    id: 'service',
    industry: 'Local Services',
    name: 'Sharma Electricals',
    location: 'Delhi NCR',
    headline: 'Trusted electricians for homes & shops',
    cta: 'Get a Quote',
    theme: {
      bg: '#eef1f8',
      card: '#ffffff',
      ink: '#1e2a4a',
      accent: '#c2410c',
      muted: '#5b6b8c',
      url: 'sharmaelectricals.in',
    },
  },
];

export interface Testimonial {
  quote: string;
  name: string;
  role: string;
}

/** Clearly fictional/sample testimonials — never presented as real customers. */
export const TESTIMONIALS: Testimonial[] = [
  {
    quote:
      'An agency quoted us ₹85,000 for a simple café website. WebWaale built something better for a fraction of that — and I could talk directly to the person doing the work.',
    name: 'Arjun Mehta',
    role: 'Café owner, Pune',
  },
  {
    quote:
      'Our old website barely worked on phones. The redesign brought our bookings back — patients keep telling us how easy the site is to use.',
    name: 'Kavita Reddy',
    role: 'Clinic manager, Hyderabad',
  },
  {
    quote:
      'I know nothing about websites. They explained everything in plain language, launched on time, and now I can send customers a link that looks professional.',
    name: 'Ramesh Gupta',
    role: 'Retail shop owner, Jaipur',
  },
];
