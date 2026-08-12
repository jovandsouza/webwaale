import { Quote } from 'lucide-react';
import { TESTIMONIALS } from '../../lib/content';
import Reveal from '../Reveal';

export default function TestimonialsSection() {
  return (
    <section className="section" id="testimonials">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <p className="eyebrow">Testimonials</p>
            <h2 className="section-title">What small business owners say</h2>
            <p className="section-lede">
              Sample testimonials shown for illustration — WebWaale is new and hasn’t served these
              customers yet.
            </p>
          </div>
        </Reveal>
        <div className="testimonial-grid">
          {TESTIMONIALS.map((t, index) => (
            <Reveal key={t.name} delay={index * 90}>
              <figure className="testimonial-card">
                <Quote className="quote-mark" size={26} aria-hidden="true" />
                <blockquote>“{t.quote}”</blockquote>
                <figcaption>
                  <strong>{t.name}</strong>
                  <span>{t.role}</span>
                  <em className="sample-chip">Sample testimonial</em>
                </figcaption>
              </figure>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
