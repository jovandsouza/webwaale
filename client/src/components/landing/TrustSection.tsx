import { IndianRupee, MessageCircle, Palette, ShieldCheck, Smartphone, Zap } from 'lucide-react';
import Reveal from '../Reveal';

const TRUST_POINTS = [
  {
    icon: IndianRupee,
    title: 'Affordable pricing',
    text: 'Fixed, transparent prices starting at ₹9,999 — no hourly billing, no surprise line items, ever.',
  },
  {
    icon: Palette,
    title: 'Professional design',
    text: 'Designs that hold their own against big-budget agencies, because the same craft applies at any scale.',
  },
  {
    icon: Smartphone,
    title: 'Built for mobile',
    text: 'Most of your customers browse on phones. Every site we build is mobile-first by default.',
  },
  {
    icon: Zap,
    title: 'Fast delivery',
    text: 'Most sites go live within 7–21 days — and you watch progress as we build, not after months.',
  },
  {
    icon: MessageCircle,
    title: 'Direct communication',
    text: 'You talk to the person building your site — over WhatsApp, email or a quick call. No account managers.',
  },
  {
    icon: ShieldCheck,
    title: 'No unnecessary complexity',
    text: 'Plain-language explanations, honest recommendations, and nothing on your site that doesn’t help your business.',
  },
];

export default function TrustSection() {
  return (
    <section className="section" id="trust">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <p className="eyebrow">Why WebWaale</p>
            <h2 className="section-title">Big-agency quality, built for small businesses</h2>
            <p className="section-lede">
              We built WebWaale because most small businesses deserve a better website than they can
              get — and shouldn’t have to pay agency prices for one.
            </p>
          </div>
        </Reveal>
        <div className="trust-grid">
          {TRUST_POINTS.map((point, index) => (
            <Reveal key={point.title} delay={(index % 3) * 80}>
              <article className="trust-card">
                <span className="trust-icon">
                  <point.icon size={22} aria-hidden="true" />
                </span>
                <h3>{point.title}</h3>
                <p>{point.text}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
