import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Footer from '../src/components/footer/Footer';

describe('Footer contact details', () => {
  it('links to the real business phone via tel:', () => {
    render(<Footer />);
    const phone = screen.getByRole('link', { name: '+91 89766 35392' });
    expect(phone).toHaveAttribute('href', 'tel:+918976635392');
  });

  it('links to WhatsApp with the business number', () => {
    render(<Footer />);
    const whatsapp = screen.getByRole('link', { name: /chat on whatsapp/i });
    expect(whatsapp.getAttribute('href')).toMatch(/^https:\/\/wa\.me\/918976635392\?text=/);
    expect(whatsapp).toHaveAttribute('target', '_blank');
    expect(whatsapp).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('does not show placeholder email addresses or fake numbers', () => {
    render(<Footer />);
    expect(screen.queryByText('hello@webwaale.in')).not.toBeInTheDocument();
    expect(screen.queryByText('+91 98765 43210')).not.toBeInTheDocument();
  });
});
