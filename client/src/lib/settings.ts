/**
 * Central business settings. Change contact details here once — they are
 * used consistently across the navbar, hero, contact section and footer.
 *
 * Phone / WhatsApp: 8976635392  (public-facing)
 * The business inbox (dsouzajovan7@gmail.com) is intentionally NOT shown
 * publicly — customers contact us by phone, WhatsApp or the website form.
 */

export const BUSINESS_PHONE_DISPLAY = '+91 89766 35392';
export const BUSINESS_PHONE_TEL = 'tel:+918976635392';
export const BUSINESS_PHONE_RAW = '8976635392';

export const WHATSAPP_LINK = `https://wa.me/918976635392?text=${encodeURIComponent(
  'Hi WebWaale! I would like a website for my business.',
)}`;

/** Public site URL for canonical/OG tags — override with VITE_SITE_URL. */
export const SITE_URL = (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://webwaale.in';
