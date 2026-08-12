import { ArrowRight, Check, IndianRupee, Smartphone, Zap } from 'lucide-react';
import Reveal from '../Reveal';
import WhatsAppIcon from '../icons/WhatsAppIcon';
import { WHATSAPP_LINK } from '../../lib/settings';
import { trackEvent } from '../../lib/analytics';

const TRUST_POINTS = ['No hidden fees', 'Reply within 1 business day', 'You own the website'];

function BrowserMockup() {
  return (
    <div className="hero-visual" aria-hidden="true">
      <div className="browser">
        <div className="browser-bar">
          <span className="browser-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="browser-url">guptajewellers.in</span>
        </div>
        <div className="browser-body">
          <div className="mini-nav">
            <span className="mini-logo" />
            <span className="mini-links">
              <i />
              <i />
              <i />
            </span>
            <span className="mini-btn" />
          </div>
          <div className="mini-hero">
            <span className="mini-kicker">Since 1987 · Jaipur</span>
            <strong>Handcrafted gold &amp; silver jewellery</strong>
            <span className="mini-desc">
              Bridal sets, daily wear &amp; custom orders — delivered across India.
            </span>
            <span className="mini-cta">Visit our store</span>
          </div>
          <div className="mini-cards">
            <div className="mini-card">
              <i className="mc-img" />
              <b />
              <span />
            </div>
            <div className="mini-card">
              <i className="mc-img" />
              <b />
              <span />
            </div>
            <div className="mini-card">
              <i className="mc-img" />
              <b />
              <span />
            </div>
          </div>
        </div>
      </div>

      <div className="floating-card fc-1">
        <span className="fc-icon">
          <Zap size={15} />
        </span>
        <div>
          <strong>Live in ~14 days</strong>
          <span>average build time</span>
        </div>
      </div>
      <div className="floating-card fc-2">
        <span className="fc-icon">
          <Smartphone size={15} />
        </span>
        <div>
          <strong>Mobile-first</strong>
          <span>looks great on phones</span>
        </div>
      </div>
      <div className="floating-card fc-3">
        <span className="fc-icon">
          <IndianRupee size={15} />
        </span>
        <div>
          <strong>From ₹9,999</strong>
          <span>one-time price</span>
        </div>
      </div>
    </div>
  );
}

export default function Hero() {
  return (
    <section className="hero" id="top">
      <div className="hero-bg" aria-hidden="true" />
      <div className="container hero-grid">
        <div className="hero-copy">
          <Reveal>
            <p className="pill">Made for Indian small businesses</p>
            <h1 className="hero-title">
              Professional websites <em>without the agency price tag.</em>
            </h1>
            <p className="hero-sub">
              WebWaale builds fast, mobile-friendly websites for restaurants, clinics, salons, shops
              and local services — starting at ₹9,999, delivered in days, with a real person on the
              line.
            </p>
            <div className="hero-actions">
              <a href="#contact" className="btn btn-primary btn-lg" onClick={() => trackEvent('cta_click', { target: 'quote' })}>
                Get a free quote
                <ArrowRight size={18} aria-hidden="true" />
              </a>
              <a href="#how" className="btn btn-ghost btn-lg">
                See how it works
              </a>
            </div>
            <p className="hero-whatsapp">
              Prefer WhatsApp?
              <a
                href={WHATSAPP_LINK}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackEvent('whatsapp_click', { placement: 'hero' })}
              >
                <WhatsAppIcon size={16} />
                Chat with us now
              </a>
            </p>
            <ul className="hero-trust">
              {TRUST_POINTS.map((point) => (
                <li key={point}>
                  <Check size={16} aria-hidden="true" />
                  {point}
                </li>
              ))}
            </ul>
          </Reveal>
        </div>
        <Reveal delay={140} className="hero-visual-wrap">
          <BrowserMockup />
        </Reveal>
      </div>
    </section>
  );
}
