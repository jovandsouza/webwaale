import { MapPin, Phone } from 'lucide-react';
import Logo from '../Logo';
import WhatsAppIcon from '../icons/WhatsAppIcon';
import { BUSINESS_PHONE_DISPLAY, BUSINESS_PHONE_TEL, WHATSAPP_LINK } from '../../lib/settings';

const NAVIGATION = [
  { href: '#services', label: 'Services' },
  { href: '#how', label: 'How It Works' },
  { href: '#showcase', label: 'Showcase' },
  { href: '#pricing', label: 'Pricing' },
  { href: '#faq', label: 'FAQ' },
  { href: '#contact', label: 'Contact' },
];

const SERVICES = [
  'Business websites',
  'Landing pages',
  'Website redesigns',
  'Mobile optimisation',
  'Basic SEO',
  'Website maintenance',
];

export default function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div className="footer-brand">
            <a className="brand brand-footer" href="#top">
              <Logo size={28} />
              <span className="brand-name">
                Web<span>Waale</span>
              </span>
            </a>
            <p>
              Professional websites for Indian small businesses — without the agency price tag.
            </p>
          </div>
          <div className="footer-col">
            <h4>Navigate</h4>
            <ul>
              {NAVIGATION.map((link) => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          </div>
          <div className="footer-col">
            <h4>Services</h4>
            <ul>
              {SERVICES.map((service) => (
                <li key={service}>
                  <a href="#services">{service}</a>
                </li>
              ))}
            </ul>
          </div>
          <div className="footer-col">
            <h4>Get in touch</h4>
            <ul className="footer-contact">
              <li>
                <Phone size={15} aria-hidden="true" />
                <a href={BUSINESS_PHONE_TEL}>{BUSINESS_PHONE_DISPLAY}</a>
              </li>
              <li>
                <WhatsAppIcon size={15} />
                <a href={WHATSAPP_LINK} target="_blank" rel="noopener noreferrer">
                  Chat on WhatsApp
                </a>
              </li>
              <li>
                <MapPin size={15} aria-hidden="true" />
                <span>Working with businesses across the world</span>
              </li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <p>© {new Date().getFullYear()} WebWaale. All rights reserved.</p>
          <p className="footer-legal">
            <a href="#top" title="Placeholder — policy to be added">Privacy Policy</a>
            <a href="#top" title="Placeholder — terms to be added">Terms of Service</a>
            <span>Crafted with care in India</span>
          </p>
        </div>
      </div>
    </footer>
  );
}
