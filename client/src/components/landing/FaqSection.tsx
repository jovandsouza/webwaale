import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { FAQS } from '../../lib/content';
import Reveal from '../Reveal';

export default function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section className="section" id="faq">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <p className="eyebrow">FAQ</p>
            <h2 className="section-title">Questions small business owners ask us</h2>
            <p className="section-lede">
              Can’t find your question? Message us — a human will answer within one business day.
            </p>
          </div>
        </Reveal>
        <div className="faq-list">
          {FAQS.map((faq, index) => {
            const isOpen = openIndex === index;
            return (
              <Reveal key={faq.q} delay={index * 40}>
                <div className={`faq-item ${isOpen ? 'is-open' : ''}`}>
                  <button
                    type="button"
                    className="faq-question"
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${index}`}
                    id={`faq-button-${index}`}
                    onClick={() => setOpenIndex(isOpen ? null : index)}
                  >
                    {faq.q}
                    <ChevronDown className="faq-chevron" size={20} aria-hidden="true" />
                  </button>
                  <div className="faq-answer" id={`faq-panel-${index}`} role="region" aria-labelledby={`faq-button-${index}`}>
                    <div>
                      <p>{faq.a}</p>
                    </div>
                  </div>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
