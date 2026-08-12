import { useCallback, useEffect, useState } from 'react';
import { Check, Clipboard, ExternalLink, FileText, Loader2, Mail, Plus, RefreshCw, ShieldOff } from 'lucide-react';
import { apiRequest } from '../../api/client';

interface OnboardingSummary {
  id: number;
  token_prefix: string;
  status: string;
  package: string;
  expires_at: string | null;
  revoked_at: string | null;
  sent_at: string | null;
  opened_at: string | null;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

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

interface OnboardingPanelProps {
  leadId: number;
  leadName: string;
  leadBusiness: string;
  leadEmail: string;
  leadPackage: string;
  onOpenSubmission: (formId: number) => void;
  onChanged: () => void;
}

export default function OnboardingPanel({ leadId, leadName, leadBusiness, leadEmail, leadPackage, onOpenSubmission, onChanged }: OnboardingPanelProps) {
  const [form, setForm] = useState<OnboardingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState(false);
  const [copied, setCopied] = useState(false);
  const [link, setLink] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiRequest<{ onboarding: OnboardingSummary | null }>(`/admin/enquiries/${leadId}`);
      setForm(response.onboarding);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load onboarding status.');
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const response = await apiRequest<{ link: string; form_id: number; message: string }>('/admin/onboarding/forms', {
        method: 'POST',
        body: JSON.stringify({ leadId, package: leadPackage }),
      });
      setLink(response.link);
      setNotice({ ok: true, message: response.message });
      await load();
      onChanged();
    } catch (err) {
      setNotice({ ok: false, message: err instanceof Error ? err.message : 'Could not create the form.' });
    } finally {
      setCreating(false);
    }
  };

  const handleSendInvite = async () => {
    if (!form) return;
    setSending(true);
    setNotice(null);
    try {
      const response = await apiRequest<{ link: string; message: string; delivered: boolean }>(
        `/admin/onboarding/forms/${form.id}/send-invite`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setLink(response.link);
      setNotice({ ok: response.delivered, message: response.message });
      await load();
      onChanged();
    } catch (err) {
      setNotice({ ok: false, message: err instanceof Error ? err.message : 'Could not send the invite.' });
    } finally {
      setSending(false);
    }
  };

  const handleRevoke = async () => {
    if (!form) return;
    setNotice(null);
    try {
      await apiRequest(`/admin/onboarding/forms/${form.id}/revoke`, { method: 'POST', body: JSON.stringify({}) });
      setNotice({ ok: true, message: 'Link revoked. The customer can no longer open the form.' });
      await load();
      onChanged();
    } catch (err) {
      setNotice({ ok: false, message: err instanceof Error ? err.message : 'Could not revoke the link.' });
    }
  };

  const copyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setNotice({ ok: false, message: 'Could not copy automatically — select the link above and copy it manually.' });
    }
  };

  if (loading) {
    return (
      <div className="modal-section">
        <div className="section-label-row">
          <label>Client onboarding</label>
        </div>
        <p className="admin-empty">Loading onboarding status…</p>
      </div>
    );
  }

  return (
    <div className="modal-section ob-admin-panel">
      <div className="section-label-row">
        <label>Client onboarding</label>
        {form && (
          <span className={`ob-admin-status ${form.status}`}>{STATUS_LABELS[form.status] ?? form.status}</span>
        )}
      </div>

      {error && <p className="field-error">{error}</p>}

      {notice && (
        <p className={notice.ok ? 'notes-saved' : 'field-error'} role="status">
          {notice.message}
        </p>
      )}

      {!form ? (
        <>
          <p className="ob-admin-intro">
            Send this customer a private requirements form. They answer it once; you get a complete,
            AI-ready brief back.
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleCreate()} disabled={creating}>
            {creating ? <Loader2 className="spin" size={15} /> : <Plus size={15} />}
            {creating ? 'Creating…' : 'Create onboarding form'}
          </button>
        </>
      ) : (
        <>
          <div className="ob-admin-details">
            <span>
              Link prefix: <code>{form.token_prefix}…</code>
            </span>
            <span>Created: {new Date(form.created_at).toLocaleString('en-IN')}</span>
            {form.expires_at && <span>Expires: {new Date(form.expires_at).toLocaleString('en-IN')}</span>}
          </div>

          {link && (
            <div className="ob-admin-link">
              <code>{link}</code>
              <button type="button" className="ob-icon-btn" onClick={() => void copyLink(link)} title="Copy link">
                {copied ? <Check size={15} /> : <Clipboard size={15} />}
              </button>
            </div>
          )}

          {!link && form.sent_at && (
            <p className="ob-admin-hint">
              <ExternalLink size={13} /> Invitation already sent — re-send it anytime with the button below.
            </p>
          )}

          <div className="ob-admin-actions">
            <button type="button" className="btn btn-dark btn-sm" onClick={() => void handleSendInvite()} disabled={sending}>
              {sending ? <Loader2 className="spin" size={15} /> : <Mail size={15} />}
              {sending ? 'Sending…' : 'Send invite to customer'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenSubmission(form.id)}>
              <FileText size={15} />
              {form.status === 'submitted' ||
              form.status === 'under_review' ||
              form.status === 'approved' ||
              form.status === 'in_development' ||
              form.status === 'complete'
                ? 'Open submission'
                : 'View answers'}
            </button>
            {form.status !== 'revoked' && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleRevoke()}>
                <ShieldOff size={15} />
                Revoke link
              </button>
            )}
          </div>

          {leadEmail && (
            <p className="ob-admin-hint">
              <RefreshCw size={13} /> Invite is emailed to {leadEmail}. You can also copy the link above and WhatsApp
              it to {leadName} ({leadBusiness}).
            </p>
          )}
        </>
      )}
    </div>
  );
}
