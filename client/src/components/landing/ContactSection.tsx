import { Clock, Phone } from 'lucide-react';
import ContactForm from '../contact/ContactForm';
import Reveal from '../Reveal';
import WhatsAppIcon from '../icons/WhatsAppIcon';
import { BUSINESS_PHONE_DISPLAY, BUSINESS_PHONE_TEL, WHATSAPP_LINK } from '../../lib/settings';

const CHANNELS = [
  {
    icon: Phone,
    label: 'Call us',
    value: BUSINESS_PHONE_DISPLAY,
    href: BUSINESS_PHONE_TEL,
  },
  {
    icon: WhatsAppIcon,
    label: 'WhatsApp',
    value: 'Chat with us instantly',
    href: WHATSAPP_LINK,
    external: true,
  },
  {
    icon: Clock,
    label: 'Response time',
    value: 'Within 1 business day',
  },
];

const NEXT_STEPS = [
  'We reply within one business day and schedule a short call.',
  'We ask a few questions and send a fixed-price proposal.',
  'You approve, we build, you review, we launch.',
];

export default function ContactSection() {
  return (
    <section className="section section-alt" id="contact">
      <div className="container">
        <Reveal>
          <div className="section-head">
            <p className="eyebrow">Contact</p>
            <h2 className="section-title">Tell us about your business</h2>
            <p className="section-lede">
              A short form is all it takes. We’ll get back to you within one business day — no
              obligation, no hard sell.
            </p>
          </div>
        </Reveal>
        <div className="contact-grid">
          <Reveal>
            <div className="contact-info">
              <h3>Talk to a human</h3>
              <p className="contact-blurb">
                Prefer WhatsApp or a quick call? You can reach us directly too. We work with
                businesses all over the world, fully remote.
              </p>
              <ul className="contact-channels">
                {CHANNELS.map((channel) => (
                  <li key={channel.label}>
                    <span className="channel-icon">
                      <channel.icon size={19} aria-hidden="true" />
                    </span>
                    <div>
                      <span className="channel-label">{channel.label}</span>
                      {channel.href ? (
                        <a
                          className="channel-value"
                          href={channel.href}
                          {...(channel.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                        >
                          {channel.value}
                        </a>
                      ) : (
                        <span className="channel-value">{channel.value}</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <div className="next-steps">
                <h4>What happens next</h4>
                <ol>
                  {NEXT_STEPS.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            </div>
          </Reveal>
          <Reveal delay={110}>
            <ContactForm />
          </Reveal>
        </div>
      </div>
    </section>
  );
}
