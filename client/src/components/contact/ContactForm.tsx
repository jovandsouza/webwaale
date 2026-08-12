import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Send } from 'lucide-react';
import { ApiError, apiRequest, type FieldError } from '../../api/client';
import { BUSINESS_TYPE_OPTIONS, PACKAGE_OPTIONS } from '../../lib/content';
import { trackEvent } from '../../lib/analytics';

interface FormValues {
  name: string;
  business_name: string;
  email: string;
  phone: string;
  business_type: string;
  package: string;
  message: string;
  /** Honeypot — real humans never see it. */
  company_website: string;
  source: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
}

type FormErrors = Partial<Record<keyof FormValues | '_form', string>>;

/** Reads UTM parameters + source from the URL once, for lead attribution. */
function readAttribution(): Pick<FormValues, 'source' | 'utm_source' | 'utm_medium' | 'utm_campaign'> {
  try {
    const params = new URLSearchParams(window.location.search);
    return {
      source: 'website',
      utm_source: params.get('utm_source') ?? '',
      utm_medium: params.get('utm_medium') ?? '',
      utm_campaign: params.get('utm_campaign') ?? '',
    };
  } catch {
    return { source: 'website', utm_source: '', utm_medium: '', utm_campaign: '' };
  }
}

const INITIAL_VALUES: FormValues = {
  name: '',
  business_name: '',
  email: '',
  phone: '',
  business_type: '',
  package: '',
  message: '',
  company_website: '',
  ...readAttribution(),
};

function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {};

  if (values.name.trim().length < 2) {
    errors.name = 'Please enter your name (at least 2 characters).';
  }
  if (values.business_name.trim().length < 2) {
    errors.business_name = 'Please enter your business name.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(values.email.trim())) {
    errors.email = 'Please enter a valid email address.';
  }
  const phoneDigits = values.phone.replace(/[^\d]/g, '');
  const phoneNormalized = values.phone.replace(/[\s()-]/g, '');
  if (
    !/^\+?\d{10,15}$/.test(phoneNormalized) ||
    phoneDigits.length < 10 ||
    (phoneDigits.length === 10 && !/^[6-9]/.test(phoneDigits))
  ) {
    errors.phone = 'Please enter a valid 10-digit mobile number (e.g. 98765 43210).';
  }
  if (!values.business_type) {
    errors.business_type = 'Please choose a business type.';
  }
  if (!values.package) {
    errors.package = 'Please choose a package.';
  }
  return errors;
}

function readPreselectedPackage(): string {
  try {
    const saved = window.sessionStorage.getItem('ww-package');
    window.sessionStorage.removeItem('ww-package');
    if (saved && PACKAGE_OPTIONS.some((o) => o.value === saved)) return saved;
  } catch {
    /* ignore */
  }
  return '';
}

export default function ContactForm() {
  const [values, setValues] = useState<FormValues>(() => ({ ...INITIAL_VALUES, package: readPreselectedPackage() }));
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  const startedRef = useRef(false);

  // Report "contact form started" once per session of the page.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    trackEvent('contact_started');
  }, []);

  const setField = (field: keyof FormValues, value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
    setServerError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    const validationErrors = validate(values);
    setErrors(validationErrors);

    if (Object.values(validationErrors).some(Boolean)) {
      submitButtonRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const response = await apiRequest<{ message: string }>('/enquiries', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      trackEvent('contact_submitted', { business_type: values.business_type, package: values.package });
      setSuccess(response.message);
    } catch (err) {
      if (err instanceof ApiError && err.fields) {
        const serverFieldErrors: FormErrors = {};
        for (const field of err.fields as FieldError[]) {
          if (field.field === '_form') {
            setServerError(field.message);
          } else {
            serverFieldErrors[field.field as keyof FormValues] = field.message;
          }
        }
        setErrors(serverFieldErrors);
      } else if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError('Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setValues({ ...INITIAL_VALUES });
    setErrors({});
    setSuccess(null);
    setServerError(null);
  };

  if (success) {
    return (
      <div className="form-card success-panel" role="status" aria-live="polite">
        <span className="success-icon">
          <CheckCircle2 size={34} aria-hidden="true" />
        </span>
        <h3>Enquiry sent!</h3>
        <p>{success}</p>
        <button type="button" className="btn btn-ghost" onClick={resetForm}>
          Submit another enquiry
        </button>
      </div>
    );
  }

  const fieldError = (name: keyof FormValues | '_form') => errors[name];

  return (
    <form className="form-card" onSubmit={handleSubmit} noValidate>
      <h3 className="form-title">Request your free quote</h3>
      <p className="form-subtitle">
        We’ll only use these details to get back to you. Takes under a minute.
      </p>

      {serverError && (
        <div className="form-banner error" role="alert">
          <AlertCircle size={17} aria-hidden="true" />
          {serverError}
        </div>
      )}

      {/* Honeypot: invisible to humans, irresistible to bots. */}
      <div className="hp-field" aria-hidden="true">
        <label htmlFor="company-website">Company website</label>
        <input
          id="company-website"
          name="company_website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={values.company_website}
          onChange={(e) => setField('company_website', e.target.value)}
        />
      </div>

      <div className="form-grid">
        <div className="form-field">
          <label htmlFor="contact-name">Your name *</label>
          <input
            id="contact-name"
            name="name"
            className="field-input"
            type="text"
            autoComplete="name"
            maxLength={100}
            value={values.name}
            onChange={(e) => setField('name', e.target.value)}
            aria-invalid={Boolean(fieldError('name'))}
            aria-describedby={fieldError('name') ? 'contact-name-error' : undefined}
          />
          {fieldError('name') && (
            <p className="field-error" id="contact-name-error">
              {fieldError('name')}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="contact-business">Business name *</label>
          <input
            id="contact-business"
            name="business_name"
            className="field-input"
            type="text"
            autoComplete="organization"
            maxLength={120}
            value={values.business_name}
            onChange={(e) => setField('business_name', e.target.value)}
            aria-invalid={Boolean(fieldError('business_name'))}
            aria-describedby={fieldError('business_name') ? 'contact-business-error' : undefined}
          />
          {fieldError('business_name') && (
            <p className="field-error" id="contact-business-error">
              {fieldError('business_name')}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="contact-email">Email address *</label>
          <input
            id="contact-email"
            name="email"
            className="field-input"
            type="email"
            autoComplete="email"
            maxLength={254}
            value={values.email}
            onChange={(e) => setField('email', e.target.value)}
            aria-invalid={Boolean(fieldError('email'))}
            aria-describedby={fieldError('email') ? 'contact-email-error' : undefined}
          />
          {fieldError('email') && (
            <p className="field-error" id="contact-email-error">
              {fieldError('email')}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="contact-phone">Phone number *</label>
          <input
            id="contact-phone"
            name="phone"
            className="field-input"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            maxLength={20}
            placeholder="98765 43210"
            value={values.phone}
            onChange={(e) => setField('phone', e.target.value)}
            aria-invalid={Boolean(fieldError('phone'))}
            aria-describedby={fieldError('phone') ? 'contact-phone-error' : undefined}
          />
          {fieldError('phone') && (
            <p className="field-error" id="contact-phone-error">
              {fieldError('phone')}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="contact-type">Business type *</label>
          <select
            id="contact-type"
            name="business_type"
            className="field-input"
            value={values.business_type}
            onChange={(e) => setField('business_type', e.target.value)}
            aria-invalid={Boolean(fieldError('business_type'))}
            aria-describedby={fieldError('business_type') ? 'contact-type-error' : undefined}
          >
            <option value="">Select your business type…</option>
            {BUSINESS_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {fieldError('business_type') && (
            <p className="field-error" id="contact-type-error">
              {fieldError('business_type')}
            </p>
          )}
        </div>

        <div className="form-field">
          <label htmlFor="contact-package">Budget / package *</label>
          <select
            id="contact-package"
            name="package"
            className="field-input"
            value={values.package}
            onChange={(e) => setField('package', e.target.value)}
            aria-invalid={Boolean(fieldError('package'))}
            aria-describedby={fieldError('package') ? 'contact-package-error' : undefined}
          >
            <option value="">Select a package…</option>
            {PACKAGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {fieldError('package') && (
            <p className="field-error" id="contact-package-error">
              {fieldError('package')}
            </p>
          )}
        </div>

        <div className="form-field full">
          <label htmlFor="contact-message">Tell us about your business</label>
          <textarea
            id="contact-message"
            name="message"
            className="field-input"
            rows={4}
            maxLength={2000}
            placeholder="What do you do? What should the website help customers do?"
            value={values.message}
            onChange={(e) => setField('message', e.target.value)}
          />
        </div>
      </div>

      <button ref={submitButtonRef} type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
        {submitting ? (
          <>
            <Loader2 className="spin" size={18} aria-hidden="true" />
            Sending…
          </>
        ) : (
          <>
            Send enquiry
            <Send size={17} aria-hidden="true" />
          </>
        )}
      </button>
      <p className="form-privacy">
        By submitting, you agree we may contact you about your enquiry. No spam, ever.
      </p>
    </form>
  );
}
