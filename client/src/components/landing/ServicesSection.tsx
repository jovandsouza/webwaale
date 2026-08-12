import { RefreshCw, Rocket, Search, Smartphone, Store, Wrench } from 'lucide-react';
import Reveal from '../Reveal';

const SERVICES = [
  {
    icon: Store,
    title: 'Business websites',
    text: 'Up to 10 pages — home, about, services, gallery, contact. Everything a small business needs to be found and trusted.',
  },
  {
    icon: Rocket,
    title: 'Landing pages',
    text: 'High-converting single pages for product launches, special offers and marketing campaigns.',
  },
  {
    icon: RefreshCw,
    title: 'Website redesigns',
    text: 'Modernise an outdated site while keeping your content, links and hard-earned search rankings.',
  },
  {
    icon: Smartphone,
    title: 'Mobile optimisation',
    text: 'Make your existing site fast, usable and flawless on the phones your customers actually use.',
  },
  {
    icon: Search,
    title: 'Basic SEO',
    text: 'Titles, descriptions, sitemaps and local SEO fundamentals so people can actually find you on Google.',
  },
  {
    icon: Wrench,
    title: 'Website maintenance',
    text: 'Updates, backups and small changes after launch — plus a person to call when something feels off.',
  },
];

export default function ServicesSection() {
  return (
    <section className="section section-alt" id="services">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <p className="eyebrow">Services</p>
            <h2 className="section-title">Everything your business needs online</h2>
            <p className="section-lede">
              From a first website to a full redesign — pick what fits, or let us recommend the
              right starting point on a free call.
            </p>
          </div>
        </Reveal>
        <div className="services-grid">
          {SERVICES.map((service, index) => (
            <Reveal key={service.title} delay={(index % 3) * 80}>
              <article className="service-card">
                <span className="service-icon">
                  <service.icon size={22} aria-hidden="true" />
                </span>
                <h3>{service.title}</h3>
                <p>{service.text}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
