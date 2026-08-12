import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ClipboardCopy, X } from 'lucide-react';
import { apiRequest } from '../../api/client';
import {
  COLOR_ROLES,
  PACKAGE_NAMES,
  PACKAGE_PRICES,
  getPath,
  visibleSections,
  type Answers,
  type FieldDef,
  type PackageId,
} from '../../lib/onboarding/schema';
import { buildRequirementsBrief, type BriefAsset } from '../../lib/onboarding/brief';

interface SubmissionData {
  form: {
    id: number;
    token_prefix: string;
    status: string;
    package: string;
    submitted_at: string | null;
    created_at: string;
    updated_at: string;
  };
  lead: {
    name: string;
    business_name: string;
    email: string;
    phone: string;
  } | null;
  assets: {
    id: number;
    kind: 'logo' | 'asset';
    original_name: string;
    mime: string;
    size: number;
  }[];
  answers: Answers;
}

export const ONBOARDING_STATUSES = [
  'not_sent',
  'sent',
  'opened',
  'in_progress',
  'submitted',
  'under_review',
  'approved',
  'in_development',
  'complete',
] as const;

const STATUS_LABELS: Record<string, string> = {
  not_sent: 'Not sent',
  sent: 'Sent',
  opened: 'Opened',
  in_progress: 'In progress',
  submitted: 'Submitted',
  under_review: 'Under review',
  approved: 'Approved',
  in_development: 'Website in development',
  complete: 'Complete',
  revoked: 'Revoked',
};

interface SubmissionViewProps {
  formId: number;
  onClose: () => void;
}

function optionLabel(field: FieldDef, value: string): string {
  return field.options?.find((o) => o.value === value)?.label ?? value;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function ReadRow({ field, answers }: { field: FieldDef; answers: Answers }) {
  const value = getPath(answers, field.key);
  let rendered: React.ReactNode = '—';

  if (field.type === 'colors') {
    const colors = Array.isArray(value) ? (value as Answers['branding']['colors']) : [];
    if (colors.length > 0) {
      rendered = (
        <span className="sv-colors">
          {colors.map((c) => {
            const roleLabel = COLOR_ROLES.find((r) => r.role === c.role)?.label ?? c.role;
            return (
              <span className="sv-color" key={c.role}>
                <i style={{ background: c.hex }} />
                {roleLabel} <code>{c.hex}</code>
              </span>
            );
          })}
        </span>
      );
    }
  } else if (field.type === 'tags' || field.type === 'multiselect' || field.type === 'checkboxGroup') {
    const list = Array.isArray(value) ? (value as string[]) : [];
    if (list.length > 0) {
      rendered = (
        <span className="sv-chips">
          {list.map((item) => (
            <span key={item} className="sv-chip">
              {field.options ? optionLabel(field, item) : item}
            </span>
          ))}
        </span>
      );
    }
  } else if (field.type === 'radio' && typeof value === 'string' && value) {
    rendered = optionLabel(field, value);
  } else if (field.type === 'toggle') {
    rendered = value === true ? 'Yes' : value === false ? 'No' : '—';
  } else if (field.type === 'services') {
    const services = Array.isArray(value) ? (value as Answers['services']) : [];
    if (services.length > 0) {
      rendered = (
        <ul className="sv-services">
          {services.map((s, i) => (
            <li key={i}>
              <strong>{s.name}</strong>
              {s.description && <p>Description: {s.description}</p>}
              {s.pricing && <p>Pricing: {s.pricing}</p>}
              {s.benefits && <p>Benefits: {s.benefits}</p>}
              {s.process && <p>Process: {s.process}</p>}
              {s.cta && <p>CTA: {s.cta}</p>}
            </li>
          ))}
        </ul>
      );
    }
  } else if (field.type === 'references') {
    const refs = Array.isArray(value) ? (value as Answers['references']) : [];
    if (refs.length > 0) {
      rendered = (
        <ul className="sv-refs">
          {refs.map((r, i) => (
            <li key={i}>
              <a href={r.url} target="_blank" rel="noreferrer">
                {r.url}
              </a>
              {r.type && <span> ({r.type})</span>}
              {r.likes && <p>{r.likes}</p>}
            </li>
          ))}
        </ul>
      );
    }
  } else if (typeof value === 'string' && value) {
    rendered = <span className="sv-text">{value}</span>;
  }

  return <>{rendered}</>;
}

export default function SubmissionView({ formId, onClose }: SubmissionViewProps) {
  const [data, setData] = useState<SubmissionData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string>('');
  const [updating, setUpdating] = useState(false);
  const [brief, setBrief] = useState<string>('');
  const [showBrief, setShowBrief] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiRequest<SubmissionData>(`/admin/onboarding/forms/${formId}`);
      setData(response);
      setStatus(response.form.status);
      setBrief(
        buildRequirementsBrief({
          answers: response.answers,
          leadName: response.lead?.name,
          leadBusiness: response.lead?.business_name,
          assets: response.assets as BriefAsset[],
          submittedAt: response.form.submitted_at,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the submission.');
    } finally {
      setLoading(false);
    }
  }, [formId]);

  useEffect(() => {
    void load();
  }, [load]);

  const sections = useMemo(() => {
    if (!data) return [];
    const pkg = (data.answers.package || 'growth') as PackageId;
    return visibleSections(pkg, data.answers);
  }, [data]);

  const handleStatusChange = async (next: string) => {
    setUpdating(true);
    setError(null);
    try {
      const response = await apiRequest<{ form: { status: string } }>(`/admin/onboarding/forms/${formId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      setStatus(response.form.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update the status.');
    } finally {
      setUpdating(false);
    }
  };

  const copyBrief = async () => {
    try {
      await navigator.clipboard.writeText(brief);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setShowBrief(true);
    }
  };

  if (loading) {
    return (
      <div className="admin-modal-backdrop">
        <div className="admin-modal admin-modal-wide">
          <p className="admin-empty">Loading submission…</p>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="admin-modal-backdrop">
        <div className="admin-modal admin-modal-wide">
          <p className="field-error">{error ?? 'Submission not found.'}</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    );
  }

  const assetUrl = (assetId: number) => `/api/admin/onboarding/forms/${formId}/assets/${assetId}`;
  const pkgLabel = PACKAGE_NAMES[data.answers.package as keyof typeof PACKAGE_NAMES] ?? data.form.package ?? '—';
  const pkgPrice = PACKAGE_PRICES[data.answers.package as keyof typeof PACKAGE_PRICES] ?? '';

  return (
    <div className="admin-modal-backdrop" onClick={onClose}>
      <div className="admin-modal admin-modal-wide sv-shell" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Onboarding submission{data.lead ? ` — ${data.lead.business_name}` : ` #${formId}`}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close submission">
            <X size={20} />
          </button>
        </div>

        <div className="sv-summary">
          <div className="sv-summary-grid">
            <div>
              <label>Customer</label>
              <span>{data.lead?.name ?? '—'}</span>
            </div>
            <div>
              <label>Contact</label>
              <span>
                {data.lead?.phone ?? '—'}
                {data.lead?.email ? ` · ${data.lead.email}` : ''}
              </span>
            </div>
            <div>
              <label>Package</label>
              <span className="sv-pkg">
                {pkgLabel} {pkgPrice && <em>({pkgPrice})</em>}
              </span>
            </div>
            <div>
              <label>Submitted</label>
              <span>{data.form.submitted_at ? new Date(data.form.submitted_at).toLocaleString('en-IN') : '—'}</span>
            </div>
            <div>
              <label>Link</label>
              <span>
                <code>{data.form.token_prefix}…</code>
              </span>
            </div>
            <div>
              <label>Status</label>
              <span className={`ob-admin-status ${status}`}>{STATUS_LABELS[status] ?? status}</span>
            </div>
          </div>

          <div className="sv-status-row">
            <label htmlFor="sv-status">Move to:</label>
            <select id="sv-status" className="field-input" value={status} disabled={updating} onChange={(e) => void handleStatusChange(e.target.value)}>
              {ONBOARDING_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </div>

        {data.assets.length > 0 && (
          <div className="sv-block">
            <h3>Uploaded assets</h3>
            <div className="sv-assets">
              {data.assets.map((asset) => (
                <a className="sv-asset" key={asset.id} href={assetUrl(asset.id)} target="_blank" rel="noreferrer">
                  {asset.mime.startsWith('image/') && !asset.mime.includes('svg') ? (
                    <img src={assetUrl(asset.id)} alt={asset.original_name} />
                  ) : (
                    <span className="sv-asset-file">📄</span>
                  )}
                  <span className="sv-asset-name">
                    {asset.kind === 'logo' ? '⭐ ' : ''}
                    {asset.original_name}
                  </span>
                  <span className="sv-asset-meta">{formatSize(asset.size)}</span>
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="sv-block">
          <div className="sv-block-head">
            <h3>Copy requirements for the AI / designer</h3>
            <button type="button" className="btn btn-dark btn-sm" onClick={() => void copyBrief()}>
              {copied ? <Check size={15} /> : <ClipboardCopy size={15} />}
              {copied ? 'Copied!' : 'Copy Requirements'}
            </button>
          </div>
          <button type="button" className="sv-toggle-brief" onClick={() => setShowBrief((s) => !s)}>
            {showBrief ? 'Hide' : 'Preview'} the brief <ChevronDown size={14} className={showBrief ? 'sv-flip' : ''} />
          </button>
          {showBrief && (
            <pre className="sv-brief">
              <code>{brief}</code>
            </pre>
          )}
        </div>

        {sections.map((sec) => {
          const filled = sec.fields.filter((f) => {
            const v = getPath(data.answers, f.key);
            if (Array.isArray(v)) return v.length > 0;
            if (typeof v === 'boolean') return true;
            return typeof v === 'string' && v.trim().length > 0;
          });
          if (filled.length === 0) return null;
          return (
            <div className="sv-block" key={sec.id}>
              <h3>{sec.title}</h3>
              <dl className="sv-list">
                {filled.map((field) => (
                  <div className="sv-item" key={field.key}>
                    <dt>{field.label}</dt>
                    <dd>
                      <ReadRow field={field} answers={data.answers} />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
      </div>
    </div>
  );
}
