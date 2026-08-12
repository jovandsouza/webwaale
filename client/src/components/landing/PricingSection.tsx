import { Check } from 'lucide-react';
import { PACKAGES } from '../../lib/content';
import Reveal from '../Reveal';

function choosePackage(id: string) {
  try {
    window.sessionStorage.setItem('ww-package', id);
  } catch {
    /* private mode — selection just won't prefill the form */
  }
  document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' });
}

export default function PricingSection() {
  return (
    <section className="section section-alt" id="pricing">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <p className="eyebrow">Pricing</p>
            <h2 className="section-title">Simple, fixed prices in rupees</h2>
            <p className="section-lede">
              One price, everything included for that tier. No hourly billing, no fine print.
            </p>
          </div>
        </Reveal>
        <div className="pricing-grid">
          {PACKAGES.map((pkg, index) => (
            <Reveal key={pkg.id} delay={index * 90} className={pkg.recommended ? 'pricing-reveal' : ''}>
              <article className={`pricing-card ${pkg.recommended ? 'recommended' : ''}`}>
                {pkg.recommended && <span className="pricing-badge">Most popular</span>}
                <h3 className="pricing-name">{pkg.name}</h3>
                <div className="pricing-price">
                  <strong>{pkg.price}</strong>
                  <span>{pkg.per}</span>
                </div>
                <p className="pricing-tagline">{pkg.tagline}</p>
                <ul className="pricing-features">
                  {pkg.features.map((feature) => (
                    <li key={feature}>
                      <Check size={16} aria-hidden="true" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <button type="button" className={`btn ${pkg.recommended ? 'btn-primary' : 'btn-dark'} btn-block`} onClick={() => choosePackage(pkg.id)}>
                  {pkg.cta}
                </button>
              </article>
            </Reveal>
          ))}
        </div>
        <Reveal>
          <p className="pricing-note">
            Prices are indicative starting points for typical small-business websites. Your final
            quote depends on pages, content and features — and GST is additional as applicable.
          </p>
        </Reveal>
      </div>
    </section>
  );
}
