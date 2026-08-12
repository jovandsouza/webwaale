import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ContactForm from '../src/components/contact/ContactForm';

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/your name/i), 'Priya Sharma');
  await user.type(screen.getByLabelText(/business name/i), 'Priya Café');
  await user.type(screen.getByLabelText(/email/i), 'priya@example.com');
  await user.type(screen.getByLabelText(/phone/i), '9876543210');
  await user.selectOptions(screen.getByLabelText(/business type/i), 'restaurant');
  await user.selectOptions(screen.getByLabelText(/package/i), 'growth');
}

describe('ContactForm', () => {
  it('shows validation messages for an empty submission and never calls the API', async () => {
    const user = userEvent.setup();
    render(<ContactForm />);

    await user.click(screen.getByRole('button', { name: /send enquiry/i }));

    expect(await screen.findByText(/please enter your name/i)).toBeInTheDocument();
    expect(screen.getByText(/please enter your business name/i)).toBeInTheDocument();
    expect(screen.getByText(/please enter a valid email/i)).toBeInTheDocument();
    expect(screen.getByText(/please enter a valid 10-digit mobile/i)).toBeInTheDocument();
    expect(screen.getByText(/please choose a business type/i)).toBeInTheDocument();
    expect(screen.getByText(/please choose a package/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('submits valid data to the API and shows the success state', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          message: 'Thank you! Your enquiry has been received. We will get back to you within one business day.',
          enquiry: { id: 7, created_at: '2026-01-01T00:00:00.000Z' },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    render(<ContactForm />);

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: /send enquiry/i }));

    expect(await screen.findByText(/enquiry has been received/i)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/enquiries');
    const sent = JSON.parse(String(init.body));
    expect(sent.name).toBe('Priya Sharma');
    expect(sent.business_type).toBe('restaurant');
  });

  it('disables the button and shows a loading state while submitting', async () => {
    const user = userEvent.setup();
    let resolveRequest: (value: Response) => void = () => {};
    fetchMock.mockReturnValue(
      new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      }),
    );
    render(<ContactForm />);

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: /send enquiry/i }));

    expect(screen.getByRole('button', { name: /sending/i })).toBeDisabled();

    resolveRequest(
      new Response(
        JSON.stringify({ message: 'Received.', enquiry: { id: 1 } }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await waitFor(() => expect(screen.getByText(/received/i)).toBeInTheDocument());
  });

  it('shows a friendly error when the backend is unreachable', async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValueOnce(new TypeError('Network error'));
    render(<ContactForm />);

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: /send enquiry/i }));

    expect(await screen.findByText(/unable to reach the server/i)).toBeInTheDocument();
  });

  it('shows server-side field errors returned by the API', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'Some fields need your attention.',
          fields: [{ field: 'phone', message: 'Please enter a valid phone number.' }],
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    render(<ContactForm />);

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: /send enquiry/i }));

    expect(await screen.findByText(/valid phone number/i)).toBeInTheDocument();
  });

  it('preselects a package chosen on the pricing page', () => {
    window.sessionStorage.setItem('ww-package', 'business');
    render(<ContactForm />);
    expect(screen.getByLabelText(/budget \/ package/i)).toHaveValue('business');
  });

  it('sends the honeypot and attribution fields with the submission', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ message: 'Received.', enquiry: { id: 1 } }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    render(<ContactForm />);

    // Honeypot input exists and is visually hidden from assistive tech.
    const honeypot = document.querySelector('input[name="company_website"]') as HTMLInputElement;
    expect(honeypot).not.toBeNull();
    expect(honeypot.closest('[aria-hidden]')).not.toBeNull();

    await fillValidForm(user);
    await user.click(screen.getByRole('button', { name: /send enquiry/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sent = JSON.parse(String(init.body));
    expect(sent.company_website).toBe('');
    expect(sent.source).toBe('website');
  });
});
