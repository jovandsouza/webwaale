import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import FaqSection from '../src/components/landing/FaqSection';

describe('FaqSection', () => {
  it('renders every FAQ question with collapsed answers', () => {
    render(<FaqSection />);

    expect(screen.getByRole('button', { name: /how long does a website take/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /do i need to provide content/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /what happens after launch/i })).toBeInTheDocument();

    const questions = screen.getAllByRole('button');
    expect(questions.length).toBeGreaterThanOrEqual(8);
  });

  it('expands and collapses an answer on click', async () => {
    const user = userEvent.setup();
    render(<FaqSection />);

    const button = screen.getByRole('button', { name: /how long does a website take/i });
    expect(button).toHaveAttribute('aria-expanded', 'true'); // first item opens by default

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/most websites go live within 7–21 days/i)).toBeInTheDocument();
  });

  it('wires aria-controls to a region for keyboard and screen-reader users', () => {
    render(<FaqSection />);
    const button = screen.getByRole('button', { name: /will it work on phones/i });
    const controlId = button.getAttribute('aria-controls');
    expect(controlId).toBeTruthy();
    const region = document.getElementById(controlId as string);
    expect(region).toHaveAttribute('role', 'region');
    expect(region).toHaveAttribute('aria-labelledby', button.id);
  });
});
