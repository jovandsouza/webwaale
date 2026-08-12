import Reveal from '../Reveal';

const STEPS = [
  {
    num: '01',
    title: 'Tell us about your business',
    text: 'Fill in the enquiry form or message us on WhatsApp. We’ll call you within one business day to understand your goals.',
  },
  {
    num: '02',
    title: 'We design your website',
    text: 'Within days you’ll see a first draft — modern design, your real content, built mobile-first from the start.',
  },
  {
    num: '03',
    title: 'You review & request changes',
    text: 'Every package includes revision rounds. You give feedback in plain language, and we refine until you’re happy.',
  },
  {
    num: '04',
    title: 'We launch it',
    text: 'We set up hosting, connect your domain, and hand over a live website — plus a short walkthrough so you’re confident.',
  },
];

export default function HowItWorksSection() {
  return (
    <section className="section" id="how">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <p className="eyebrow">How It Works</p>
            <h2 className="section-title">From enquiry to live website in four steps</h2>
            <p className="section-lede">
              No long discovery phases, no endless meetings. A simple process you can follow from
              your phone.
            </p>
          </div>
        </Reveal>
        <div className="how-grid">
          {STEPS.map((step, index) => (
            <Reveal key={step.num} delay={index * 90}>
              <article className="how-step">
                <span className="how-num" aria-hidden="true">
                  {step.num}
                </span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
