import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ClipboardCheck, Loader2, Lock, PencilLine } from 'lucide-react';
import {
  PACKAGES,
  PACKAGE_NAMES,
  PACKAGE_PRICES,
  getPath,
  isRequired,
  setPath,
  visibleSections,
  type Answers,
  type FieldDef,
  type PackageId,
} from '../../lib/onboarding/schema';
import FieldRenderer from './fields';
import type { UploadedAsset } from './AssetUploader';

export interface OnboardingFormMeta {
  id: number;
  status: string;
  package: string;
  submitted_at: string | null;
  updated_at: string;
}

interface OnboardingFormProps {
  token: string;
  meta: OnboardingFormMeta;
  initialAnswers: Answers;
  initialAssets: UploadedAsset[];
  onSubmitted: () => void;
}

const SAVE_DEBOUNCE_MS = 800;

function optionLabel(field: FieldDef, value: string): string {
  return field.options?.find((o) => o.value === value)?.label ?? value;
}

/** Client-side required check for a single field. */
function fieldFilled(field: FieldDef, answers: Answers): boolean {
  const value = getPath(answers, field.key);
  if (field.type === 'colors') {
    return Array.isArray(value) ? value.length > 0 || answers.branding.choose_for_me : false;
  }
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'boolean') return value;
  return typeof value === 'string' && value.trim().length > 0;
}

export default function OnboardingForm({ token, initialAnswers, initialAssets, onSubmitted }: OnboardingFormProps) {
  const [answers, setAnswers] = useState<Answers>(initialAnswers);
  const [assets, setAssets] = useState<UploadedAsset[]>(initialAssets);
  const [step, setStep] = useState(0);
  const [review, setReview] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [stepErrors, setStepErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showPackagePicker, setShowPackagePicker] = useState(!initialAnswers.package);
  const savedRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pkg = (answers.package || 'essential') as PackageId;
  const sections = useMemo(() => visibleSections(pkg, answers), [pkg, answers]);
  const section = sections[step];

  // --- Autosave --------------------------------------------------------------

  const save = useCallback(
    async (payload: Answers) => {
      setSaveState('saving');
      try {
        const response = await fetch(`/api/onboarding/${encodeURIComponent(token)}/answers`, {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: string };
          if (response.status === 409) {
            setSaveState('idle');
            return;
          }
          throw new Error(body.error ?? 'Could not save your progress.');
        }
        setSaveState('saved');
        savedRef.current = true;
      } catch {
        setSaveState('error');
      }
    },
    [token],
  );

  useEffect(() => {
    savedRef.current = false;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void save(answers);
    }, SAVE_DEBOUNCE_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [answers, save]);

  const flushSave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!savedRef.current) void save(answers);
  }, [answers, save]);

  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      if (!savedRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, []);

  // --- Update helpers ---------------------------------------------------------

  const onSet = useCallback((path: string, value: unknown) => {
    setAnswers((prev) => setPath(prev, path, value));
    setStepErrors([]);
  }, []);

  const onAssetsChange = useCallback((next: UploadedAsset[]) => setAssets(next), []);

  // --- Step navigation ----------------------------------------------------------

  const validateStep = useCallback(
    (sectionIndex: number): string[] => {
      const sec = sections[sectionIndex];
      if (!sec) return [];
      const missing: string[] = [];
      for (const field of sec.fields) {
        if (isRequired(field, pkg) && !fieldFilled(field, answers)) {
          missing.push(field.label);
        }
      }
      return missing;
    },
    [sections, pkg, answers],
  );

  const goNext = () => {
    flushSave();
    const missing = validateStep(step);
    if (missing.length > 0) {
      setStepErrors(missing);
      return;
    }
    setStepErrors([]);
    if (step < sections.length - 1) {
      setStep(Math.min(step + 1, sections.length - 1));
    } else {
      setReview(true);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goPrev = () => {
    flushSave();
    if (review) {
      setReview(false);
      setStep(sections.length - 1);
      return;
    }
    setStep(Math.max(0, step - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const jumpTo = (index: number) => {
    flushSave();
    setStep(index);
    setReview(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const choosePackage = (choice: PackageId) => {
    setAnswers((prev) => setPath(prev, 'package', choice));
    setShowPackagePicker(false);
    setStep(0);
  };

  // --- Submission ---------------------------------------------------------------

  const handleSubmit = async () => {
    flushSave();
    setSubmitError(null);
    setSubmitting(true);
    try {
      const response = await fetch(`/api/onboarding/${encodeURIComponent(token)}/submit`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(answers),
      });
      if (response.status === 201) {
        onSubmitted();
        return;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: string; fields?: { field: string; message: string }[] };
      if (body.fields && body.fields.length > 0) {
        // Jump to the section containing the first missing required field.
        const firstField = body.fields[0].field;
        const idx = sections.findIndex((sec) => sec.fields.some((f) => f.key === firstField));
        if (idx >= 0) {
          setReview(false);
          setStep(idx);
          setStepErrors(body.fields.map((f) => f.message));
        } else {
          setSubmitError(body.error ?? 'A few answers need your attention. Please review and try again.');
        }
      } else {
        setSubmitError(body.error ?? 'Could not submit your requirements. Please try again.');
      }
    } catch {
      setSubmitError('Could not submit your requirements. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // --- Render ---------------------------------------------------------------

  if (showPackagePicker) {
    return (
      <div className="ob-package-screen">
        <p className="ob-eyebrow">Almost there</p>
        <h1 className="ob-title">Which package are we building?</h1>
        <p className="ob-lede">
          You discussed this with us already — just confirm it here. The questions adjust to your package, so
          nothing is irrelevant.
        </p>
        <div className="ob-package-grid">
          {PACKAGES.map((p) => (
            <button type="button" key={p.id} className={`ob-package-card ${answers.package === p.id ? 'selected' : ''}`} onClick={() => choosePackage(p.id)}>
              <span className="ob-package-name">{p.name}</span>
              <span className="ob-package-price">{p.price}</span>
              <span className="ob-package-blurb">{p.blurb}</span>
              <span className="ob-package-cta">
                {answers.package === p.id ? <Check size={15} /> : null}
                {answers.package === p.id ? 'Selected' : 'Choose this'}
              </span>
            </button>
          ))}
        </div>
        <p className="ob-package-note">
          <Lock size={13} /> This form is private and linked to you. Please don't share the link.
        </p>
      </div>
    );
  }

  const progressPercent = review ? 100 : Math.round(((step + 1) / (sections.length + 1)) * 100);

  return (
    <div className="ob-wizard">
      <header className="ob-header">
        <div className="container ob-header-inner">
          <div className="ob-brand">
            <span className="ob-brand-dot" />
            WebWaale
          </div>
          <div className="ob-header-right">
            <span className={`ob-save-state ${saveState}`}>
              {saveState === 'saving' && (
                <>
                  <Loader2 className="spin" size={13} /> Saving…
                </>
              )}
              {saveState === 'saved' && 'Saved ✓'}
              {saveState === 'error' && 'Could not save — reconnect and continue'}
            </span>
            <button type="button" className="ob-change-pkg" onClick={() => setShowPackagePicker(true)}>
              {PACKAGE_NAMES[pkg]} · {PACKAGE_PRICES[pkg]} · change
            </button>
          </div>
        </div>
        <div className="ob-progress">
          <div className="ob-progress-bar" style={{ width: `${progressPercent}%` }} />
        </div>
      </header>

      <main className="container ob-main">
        {review ? (
          <ReviewScreen
            answers={answers}
            assets={assets}
            sections={sections}
            onBack={goPrev}
            onSubmit={() => void handleSubmit()}
            submitting={submitting}
            submitError={submitError}
            onEdit={jumpTo}
          />
        ) : (
          <>
            <div className="ob-step-head">
              <p className="ob-step-count">
                Step {step + 1} of {sections.length} · {section.title}
              </p>
              <h2 className="ob-section-title">{section.title}</h2>
              <p className="ob-section-subtitle">{section.subtitle}</p>
            </div>

            <div className="ob-field-list">
              {section.fields.map((field) => (
                <div className="ob-field" key={field.key}>
                  <div className="ob-field-head">
                    <label className="ob-field-label" htmlFor={`f-${field.key}`}>
                      {field.label}
                      {isRequired(field, pkg) && <span className="ob-required">*</span>}
                    </label>
                    {field.help && <p className="ob-field-help">{field.help}</p>}
                  </div>
                  <FieldRenderer field={field} answers={answers} pkg={pkg} onSet={onSet} token={token} assets={assets} onAssetsChange={onAssetsChange} />
                </div>
              ))}
            </div>

            {stepErrors.length > 0 && (
              <div className="form-banner error ob-step-error" role="alert">
                Please complete the highlighted fields:
                <ul>
                  {stepErrors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="ob-nav">
              <button type="button" className="btn btn-ghost" onClick={goPrev} disabled={step === 0}>
                <ArrowLeft size={16} /> Back
              </button>
              <button type="button" className="btn btn-primary" onClick={goNext}>
                {step < sections.length - 1 ? (
                  <>
                    Continue <ArrowRight size={16} />
                  </>
                ) : (
                  <>
                    Review everything <ClipboardCheck size={16} />
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

// --- Review screen -------------------------------------------------------------

function ReadValue({ field, answers }: { field: FieldDef; answers: Answers }) {
  const value = getPath(answers, field.key);
  if (field.type === 'colors') {
    const colors = Array.isArray(value) ? (value as Answers['branding']['colors']) : [];
    if (colors.length === 0) return <em className="ob-read-empty">—</em>;
    return (
      <div className="ob-read-colors">
        {colors.map((c) => (
          <span className="ob-read-color" key={c.role}>
            <i style={{ background: c.hex }} />
            {c.role} <code>{c.hex}</code>
          </span>
        ))}
      </div>
    );
  }
  if (field.type === 'tags' || field.type === 'multiselect' || field.type === 'checkboxGroup') {
    const list = Array.isArray(value) ? (value as string[]) : [];
    if (list.length === 0) return <em className="ob-read-empty">—</em>;
    return (
      <div className="ob-read-chips">
        {list.map((item) => (
          <span key={item} className="ob-read-chip">
            {field.options ? optionLabel(field, item) : item}
          </span>
        ))}
      </div>
    );
  }
  if (field.type === 'radio') {
    const choice = typeof value === 'string' ? value : '';
    if (!choice) return <em className="ob-read-empty">—</em>;
    return <span>{optionLabel(field, choice)}</span>;
  }
  if (field.type === 'toggle') {
    return <span>{Boolean(value) ? 'Yes' : 'No'}</span>;
  }
  if (field.type === 'services') {
    const services = Array.isArray(value) ? (value as Answers['services']) : [];
    if (services.length === 0) return <em className="ob-read-empty">—</em>;
    return (
      <ul className="ob-read-services">
        {services.map((s, i) => (
          <li key={i}>
            <strong>{s.name}</strong>
            {s.description && <span>{s.description}</span>}
            {s.pricing && <span>· {s.pricing}</span>}
            {s.cta && <span>· CTA: {s.cta}</span>}
          </li>
        ))}
      </ul>
    );
  }
  if (field.type === 'references') {
    const refs = Array.isArray(value) ? (value as Answers['references']) : [];
    if (refs.length === 0) return <em className="ob-read-empty">—</em>;
    return (
      <ul className="ob-read-references">
        {refs.map((r, i) => (
          <li key={i}>
            <a href={r.url} target="_blank" rel="noreferrer">
              {r.url}
            </a>
            {r.type && <span> · {r.type}</span>}
            {r.likes && <p>{r.likes}</p>}
          </li>
        ))}
      </ul>
    );
  }
  const text = typeof value === 'string' ? value : '';
  return text ? <span>{text}</span> : <em className="ob-read-empty">—</em>;
}

function ReviewScreen({
  answers,
  assets,
  sections,
  onBack,
  onSubmit,
  submitting,
  submitError,
  onEdit,
}: {
  answers: Answers;
  assets: UploadedAsset[];
  sections: ReturnType<typeof visibleSections>;
  onBack: () => void;
  onSubmit: () => void;
  submitting: boolean;
  submitError: string | null;
  onEdit: (index: number) => void;
}) {
  return (
    <div className="ob-review">
      <div className="ob-review-head">
        <p className="ob-step-count">Final step · Review</p>
        <h2 className="ob-section-title">Review your requirements</h2>
        <p className="ob-section-subtitle">
          Everything looks good? You can still go back and edit any section before submitting.
        </p>
      </div>

      {assets.length > 0 && (
        <div className="ob-review-block">
          <h3>Uploaded files</h3>
          <div className="ob-read-assets">
            {assets.map((asset) => (
              <span className="ob-read-asset" key={asset.id}>
                {asset.mime.startsWith('image/') && !asset.mime.includes('svg') ? (
                  <img src={asset.url} alt={asset.original_name} />
                ) : (
                  <span className="ob-read-asset-file">📄</span>
                )}
                {asset.original_name}
              </span>
            ))}
          </div>
        </div>
      )}

      {sections.map((sec, idx) => {
        const filled = sec.fields.filter((f) => {
          const v = getPath(answers, f.key);
          if (Array.isArray(v)) return v.length > 0;
          if (typeof v === 'boolean') return true;
          return typeof v === 'string' && v.trim().length > 0;
        });
        if (filled.length === 0) return null;
        return (
          <div className="ob-review-block" key={sec.id}>
            <div className="ob-review-block-head">
              <h3>{sec.title}</h3>
              <button type="button" className="ob-edit-btn" onClick={() => onEdit(idx)}>
                <PencilLine size={13} /> Edit
              </button>
            </div>
            <dl className="ob-review-list">
              {filled.map((field) => (
                <div className="ob-review-item" key={field.key}>
                  <dt>{field.label}</dt>
                  <dd>
                    <ReadValue field={field} answers={answers} />
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        );
      })}

      {submitError && (
        <div className="form-banner error" role="alert">
          {submitError}
        </div>
      )}

      <div className="ob-nav">
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> Back
        </button>
        <button type="button" className="btn btn-primary ob-submit-btn" onClick={onSubmit} disabled={submitting}>
          {submitting ? (
            <>
              <Loader2 className="spin" size={16} /> Submitting…
            </>
          ) : (
            <>
              <CheckCircle2 size={16} /> Submit Requirements
            </>
          )}
        </button>
      </div>
      <p className="ob-privacy-note">We only use this information to design and build your website. Nothing is shared.</p>
    </div>
  );
}
