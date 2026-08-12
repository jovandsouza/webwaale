import { Info } from 'lucide-react';
import { SHOWCASE_PROJECTS, type ShowcaseProject } from '../../lib/content';
import Reveal from '../Reveal';

/** A tiny CSS-only website preview used to illustrate a sample project. */
function MiniSite({ project }: { project: ShowcaseProject }) {
  const { theme } = project;
  return (
    <div className="minisite" style={{ background: theme.bg }}>
      <div className="ms-bar">
        <span className="ms-dots">
          <i />
          <i />
          <i />
        </span>
        <span className="ms-url" style={{ color: theme.muted }}>
          {theme.url}
        </span>
      </div>
      <div className="ms-body">
        <div className="ms-nav">
          <span className="ms-logo" style={{ background: theme.accent }} />
          <span className="ms-links" style={{ color: theme.ink }}>
            <i />
            <i />
            <i />
          </span>
          <span className="ms-navbtn" style={{ borderColor: theme.accent, color: theme.accent }}>
            Book
          </span>
        </div>
        <div className="ms-hero" style={{ color: theme.ink }}>
          <span className="ms-kicker" style={{ color: theme.accent }}>
            {project.industry} · {project.location}
          </span>
          <strong>{project.headline}</strong>
          <span className="ms-cta" style={{ background: theme.accent, color: '#ffffff' }}>
            {project.cta}
          </span>
        </div>
        <div className="ms-cards">
          <i style={{ background: theme.card }} />
          <i style={{ background: theme.card }} />
          <i style={{ background: theme.card }} />
        </div>
      </div>
    </div>
  );
}

export default function ShowcaseSection() {
  return (
    <section className="section" id="showcase">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <p className="eyebrow">Showcase</p>
            <h2 className="section-title">Websites we build, in every industry</h2>
            <p className="section-lede">
              Restaurants, salons, clinics, electricians — same care, different flavour.
            </p>
            <p className="sample-notice">
              <Info size={15} aria-hidden="true" />
              Sample work — fictional businesses shown for illustration only.
            </p>
          </div>
        </Reveal>
        <div className="showcase-grid">
          {SHOWCASE_PROJECTS.map((project, index) => (
            <Reveal key={project.id} delay={(index % 2) * 90}>
              <article className="showcase-item">
                <MiniSite project={project} />
                <div className="showcase-meta">
                  <h3>{project.name}</h3>
                  <span>{project.location}</span>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
