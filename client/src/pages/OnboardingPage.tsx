import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, LinkIcon, Lock, ShieldX } from 'lucide-react';
import OnboardingForm, { type OnboardingFormMeta } from '../components/onboarding/OnboardingForm';
import type { UploadedAsset } from '../components/onboarding/AssetUploader';
import type { Answers } from '../lib/onboarding/schema';
import Logo from '../components/Logo';

interface OnboardingLoad {
  form: OnboardingFormMeta;
  prefill: { name: string; business_name: string; email: string; phone: string };
  answers: Answers;
  assets: UploadedAsset[];
}

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; data: OnboardingLoad }
  | { kind: 'submitted' }
  | { kind: 'error'; code?: string; message: string };

/** Private onboarding pages must never be indexed. */
function useNoIndex(): void {
  useEffect(() => {
    let meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    const created = !meta;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'robots';
      document.head.appendChild(meta);
    }
    const previous = meta.content;
    meta.content = 'noindex, nofollow';
    return () => {
      if (created) meta!.remove();
      else meta!.content = previous;
    };
  }, []);
}

export default function OnboardingPage() {
  const { token = '' } = useParams<{ token: string }>();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [openedSent, setOpenedSent] = useState(false);
  useNoIndex();

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      const response = await fetch(`/api/onboarding/${encodeURIComponent(token)}`, { credentials: 'include' });
      if (response.status === 410 || response.status === 404) {
        const body = (await response.json().catch(() => ({}))) as { code?: string; error?: string };
        setState({ kind: 'error', code: body.code, message: body.error ?? 'This link is not valid.' });
        return;
      }
      if (!response.ok) {
        setState({ kind: 'error', message: 'Something went wrong while loading your form. Please try again.' });
        return;
      }
      const data = (await response.json()) as OnboardingLoad;
      // Seed contact from the lead if the customer hasn't answered yet.
      const merged = {
        ...data.answers,
        package: data.answers.package,
        contact: {
          name: data.answers.contact.name || data.prefill.name,
          business_name: data.answers.contact.business_name || data.prefill.business_name,
          email: data.answers.contact.email || data.prefill.email,
          phone: data.answers.contact.phone || data.prefill.phone,
        },
      };
      setState({ kind: 'ready', data: { ...data, answers: merged } });
    } catch {
      setState({ kind: 'error', message: 'Unable to reach the server. Please check your connection and try again.' });
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Tell the server the customer opened the form (status: opened).
  useEffect(() => {
    if (state.kind === 'ready' && !openedSent) {
      setOpenedSent(true);
      void fetch(`/api/onboarding/${encodeURIComponent(token)}/opened`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }).catch(() => undefined);
    }
  }, [state, token, openedSent]);

  const isSubmitted = state.kind === 'ready' && state.data.form.status === 'submitted';

  return (
    <div className="ob-page">
      <div className="ob-topbar">
        <div className="container ob-topbar-inner">
          <span className="ob-topbar-brand">
            <Logo size={22} />
            <span>WebWaale</span>
          </span>
          <span className="ob-topbar-tag">
            <Lock size={13} /> Private &amp; secure
          </span>
        </div>
      </div>

      {state.kind === 'loading' && (
        <div className="ob-center">
          <p className="ob-loading">Loading your form…</p>
        </div>
      )}

      {state.kind === 'error' && (
        <div className="ob-center">
          <div className="ob-error-card">
            <ShieldX size={34} className="ob-error-icon" />
            <h1>
              {state.code === 'expired'
                ? 'This link has expired'
                : state.code === 'revoked'
                  ? 'This link is no longer active'
                  : 'Link not found'}
            </h1>
            <p>{state.message}</p>
            <p className="ob-error-help">
              If you expected this to work, message WebWaale on WhatsApp (+91 89766 35392) and we will send you a
              fresh link.
            </p>
          </div>
        </div>
      )}

      {state.kind === 'submitted' && (
        <div className="ob-center">
          <div className="ob-success-card">
            <span className="ob-success-icon">
              <CheckCircle2 size={40} />
            </span>
            <h1>Thank you — your requirements are in!</h1>
            <p>
              WebWaale has received everything. We will review it and get back to you with the next steps for
              your website.
            </p>
            <p className="ob-success-note">
              <LinkIcon size={13} /> You can return to this link anytime to view what you submitted.
            </p>
          </div>
        </div>
      )}

      {state.kind === 'ready' && !isSubmitted && (
        <OnboardingForm
          token={token}
          meta={state.data.form}
          initialAnswers={state.data.answers}
          initialAssets={state.data.assets}
          onSubmitted={() => setState({ kind: 'submitted' })}
        />
      )}

      {state.kind === 'ready' && isSubmitted && (
        <div className="ob-center">
          <div className="ob-success-card">
            <span className="ob-success-icon">
              <CheckCircle2 size={40} />
            </span>
            <h1>Already submitted ✓</h1>
            <p>Your requirements have been received. WebWaale will be in touch with next steps.</p>
          </div>
        </div>
      )}
    </div>
  );
}
