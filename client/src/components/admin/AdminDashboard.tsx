import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  LogOut,
  Mail,
  MessageSquare,
  PenLine,
  Phone,
  Search,
  Send,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { apiRequest } from '../../api/client';
import Logo from '../Logo';
import OnboardingPanel from './OnboardingPanel';
import SubmissionView from './SubmissionView';

type Status = 'new' | 'contacted' | 'qualified' | 'proposal_sent' | 'won' | 'lost' | 'archived';
type StatusFilter = Status | 'all';

interface OnboardingSummary {
  id: number;
  status: string;
  token_prefix: string;
}

interface Enquiry {
  id: number;
  name: string;
  business_name: string;
  email: string;
  phone: string;
  business_type: string;
  package: string;
  message: string;
  source: string;
  notes: string;
  status: Status;
  created_at: string;
  updated_at: string;
  onboarding?: OnboardingSummary | null;
}

interface MessageRow {
  id: number;
  lead_id: number;
  channel: 'website' | 'email' | 'whatsapp' | 'manual';
  direction: 'incoming' | 'outgoing';
  content: string;
  status: string;
  external_message_id: string;
  created_at: string;
}

interface Counts {
  total: number;
  new: number;
  contacted: number;
  qualified: number;
  proposal_sent: number;
  won: number;
  lost: number;
  archived: number;
}

interface ListResponse {
  items: Enquiry[];
  total: number;
  page: number;
  pageSize: number;
  counts: Counts;
}

const STATUS_LABELS: Record<Status, string> = {
  new: 'New',
  contacted: 'Contacted',
  qualified: 'Qualified',
  proposal_sent: 'Proposal Sent',
  won: 'Won',
  lost: 'Lost',
  archived: 'Archived',
};

const ONBOARDING_LABELS: Record<string, string> = {
  not_sent: 'Not sent',
  sent: 'Sent',
  opened: 'Opened',
  in_progress: 'In progress',
  submitted: 'Submitted',
  under_review: 'Under review',
  approved: 'Approved',
  in_development: 'In development',
  complete: 'Complete',
  revoked: 'Revoked',
};

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'qualified', label: 'Qualified' },
  { value: 'proposal_sent', label: 'Proposal Sent' },
  { value: 'won', label: 'Won' },
  { value: 'lost', label: 'Lost' },
  { value: 'archived', label: 'Archived' },
];

const BUSINESS_TYPE_LABELS: Record<string, string> = {
  restaurant: 'Restaurant / Café',
  salon: 'Salon / Barbershop',
  clinic: 'Clinic / Healthcare',
  retail: 'Retail / Shop',
  services: 'Local Services',
  other: 'Other',
};

const PACKAGE_LABELS: Record<string, string> = {
  essential: 'Essential — ₹9,999',
  growth: 'Growth — ₹19,999',
  business: 'Business — ₹34,999',
  not_sure: 'Not sure yet',
};

const SOURCE_LABELS: Record<string, string> = {
  website: 'Website',
  whatsapp: 'WhatsApp',
  google: 'Google',
  instagram: 'Instagram',
  referral: 'Referral',
  direct: 'Direct',
  other: 'Other',
};

const CHANNEL_LABELS: Record<string, string> = {
  website: 'Website',
  email: 'Email',
  whatsapp: 'WhatsApp',
  manual: 'Manual',
};

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

interface AdminDashboardProps {
  onLogout: () => void;
}

export default function AdminDashboard({ onLogout }: AdminDashboardProps) {
  const [items, setItems] = useState<Enquiry[]>([]);
  const [counts, setCounts] = useState<Counts>({
    total: 0,
    new: 0,
    contacted: 0,
    qualified: 0,
    proposal_sent: 0,
    won: 0,
    lost: 0,
    archived: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize] = useState(8);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Detail modal state.
  const [selected, setSelected] = useState<Enquiry | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyNotice, setReplyNotice] = useState<{ ok: boolean; message: string } | null>(null);

  // Onboarding submission viewer.
  const [submissionId, setSubmissionId] = useState<number | null>(null);

  // Auto-open a submission when the admin lands on /admin?onboarding=<id>.
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('onboarding');
    const id = Number(raw);
    if (Number.isInteger(id) && id > 0) {
      setSubmissionId(id);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({
      status: filter,
      page: String(page),
      pageSize: String(pageSize),
    });
    if (debouncedSearch) params.set('search', debouncedSearch);
    try {
      const response = await apiRequest<ListResponse>(`/admin/enquiries?${params.toString()}`);
      setItems(response.items);
      setTotal(response.total);
      setCounts(response.counts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load enquiries.');
    } finally {
      setLoading(false);
    }
  }, [filter, page, pageSize, debouncedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMessages = useCallback(async (leadId: number) => {
    setMessagesLoading(true);
    try {
      const response = await apiRequest<{ messages: MessageRow[] }>(`/admin/enquiries/${leadId}/messages`);
      setMessages(response.messages);
    } catch (err) {
      setMessages([]);
      console.error('Failed to load messages:', err);
    } finally {
      setMessagesLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selected) return;
    setMessages([]);
    setNotesDraft(selected.notes);
    setNotesSaved(false);
    setDraftNotice(null);
    setReplyText('');
    setReplyNotice(null);
    void loadMessages(selected.id);
  }, [selected, loadMessages]);

  const pageCount = useMemo(() => Math.max(1, Math.ceil(total / pageSize)), [total, pageSize]);

  const refreshSelected = (updated: Enquiry) => {
    setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    setSelected((prev) => (prev && prev.id === updated.id ? updated : prev));
    void load();
  };

  const handleStatusChange = async (id: number, status: Status) => {
    setUpdating(true);
    setDraftNotice(null);
    try {
      const response = await apiRequest<{ enquiry: Enquiry }>(`/admin/enquiries/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      refreshSelected(response.enquiry);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setUpdating(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!selected) return;
    setSavingNotes(true);
    setNotesSaved(false);
    try {
      const response = await apiRequest<{ enquiry: Enquiry }>(`/admin/enquiries/${selected.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ notes: notesDraft }),
      });
      refreshSelected(response.enquiry);
      setNotesSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleDraftReply = async () => {
    if (!selected) return;
    setDrafting(true);
    setDraftNotice(null);
    try {
      const response = await apiRequest<{ message: string; draft: MessageRow }>(
        `/admin/enquiries/${selected.id}/draft-reply`,
        { method: 'POST', body: JSON.stringify({ mode: 'draft' }) },
      );
      setDraftNotice(response.message);
      await loadMessages(selected.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create a draft.');
    } finally {
      setDrafting(false);
    }
  };

  const handleSendReply = async () => {
    if (!selected || !replyText.trim()) return;
    setSendingReply(true);
    setReplyNotice(null);
    try {
      const response = await apiRequest<{ delivered: boolean; message: string }>(
        `/admin/enquiries/${selected.id}/send-reply`,
        { method: 'POST', body: JSON.stringify({ content: replyText }) },
      );
      setReplyNotice({ ok: response.delivered, message: response.message });
      setReplyText('');
      await loadMessages(selected.id);
    } catch (err) {
      setReplyNotice({ ok: false, message: err instanceof Error ? err.message : 'Failed to send reply.' });
    } finally {
      setSendingReply(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/admin/logout', { method: 'POST' });
    } catch {
      /* session is cleared client-side regardless */
    }
    onLogout();
  };

  const openSubmission = (id: number) => {
    setSelected(null);
    setSubmissionId(id);
  };

  const STAT_CARDS: { key: keyof Counts; label: string; tone: string }[] = [
    { key: 'total', label: 'Total leads', tone: '' },
    { key: 'new', label: 'New', tone: 'new' },
    { key: 'contacted', label: 'Contacted', tone: 'contacted' },
    { key: 'qualified', label: 'Qualified', tone: 'qualified' },
    { key: 'won', label: 'Won', tone: 'won' },
  ];

  return (
    <div className="admin-shell">
      <header className="admin-header">
        <div className="container admin-header-inner">
          <div className="admin-brand">
            <Logo size={26} />
            <span>WebWaale Admin</span>
          </div>
          <button type="button" className="btn btn-ghost-light" onClick={handleLogout}>
            <LogOut size={16} aria-hidden="true" />
            Log out
          </button>
        </div>
      </header>

      <main className="container admin-main">
        <div className="admin-heading">
          <h1>Leads</h1>
          <p>Enquiries from the website, WhatsApp and email — one unified pipeline.</p>
        </div>

        <div className="admin-cards">
          {STAT_CARDS.map((card) => (
            <div className="admin-card" key={card.key}>
              <span className="lbl">
                {card.tone && <span className={`dot dot-${card.tone}`} />}
                {card.label}
              </span>
              <span className="num">{counts[card.key]}</span>
            </div>
          ))}
        </div>

        <div className="admin-toolbar">
          <div className="admin-tabs" role="tablist" aria-label="Filter by status">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={filter === tab.value}
                className={`admin-tab ${filter === tab.value ? 'active' : ''}`}
                onClick={() => setFilter(tab.value)}
              >
                {tab.label}
                {tab.value !== 'all' && <span className="tab-count">{counts[tab.value]}</span>}
              </button>
            ))}
          </div>
          <div className="admin-toolbar-actions">
            <div className="admin-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                name="search"
                className="field-input"
                placeholder="Search name, business, email…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search leads"
              />
            </div>
            <a className="btn btn-ghost btn-sm admin-export" href="/api/admin/enquiries/export.csv">
              <Download size={16} aria-hidden="true" />
              Export CSV
            </a>
          </div>
        </div>

        {error && (
          <div className="form-banner error admin-error" role="alert">
            {error}
          </div>
        )}

        <div className="admin-table-wrap">
          {loading && items.length === 0 ? (
            <p className="admin-empty">Loading leads…</p>
          ) : items.length === 0 ? (
            <p className="admin-empty">
              No leads found{filter !== 'all' ? ` with status “${STATUS_LABELS[filter]}”` : ''}.
            </p>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Business</th>
                  <th>Type</th>
                  <th>Package</th>
                  <th>Onboarding</th>
                  <th>Submitted</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => setSelected(item)}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelected(item);
                      }
                    }}
                  >
                    <td>
                      <strong>{item.name}</strong>
                      <span className="table-sub">
                        {item.email || item.phone} · <span className={`source-chip ${item.source}`}>{SOURCE_LABELS[item.source] ?? item.source}</span>
                      </span>
                    </td>
                    <td>{item.business_name}</td>
                    <td>{BUSINESS_TYPE_LABELS[item.business_type] ?? item.business_type}</td>
                    <td>{PACKAGE_LABELS[item.package] ?? item.package}</td>
                    <td>
                      {item.onboarding ? (
                        <span className="ob-lead-cell">
                          <span className={`ob-admin-status ${item.onboarding.status}`}>
                            {ONBOARDING_LABELS[item.onboarding.status] ?? item.onboarding.status}
                          </span>
                          <button
                            type="button"
                            className="ob-lead-open"
                            onClick={(e) => {
                              e.stopPropagation();
                              openSubmission(item.onboarding!.id);
                            }}
                          >
                            <FileText size={13} /> Open Submission
                          </button>
                        </span>
                      ) : (
                        <span className="ob-lead-none">—</span>
                      )}
                    </td>
                    <td>{formatDate(item.created_at)}</td>
                    <td>
                      <span className={`status-badge ${item.status}`}>{STATUS_LABELS[item.status]}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="admin-pagination">
          <span className="pagination-info">
            {total === 0 ? '0 leads' : `Page ${page} of ${pageCount} · ${total} total`}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
          >
            <ChevronLeft size={16} aria-hidden="true" />
            Prev
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={page >= pageCount || loading}
            onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            aria-label="Next page"
          >
            Next
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
      </main>

      {selected && (
        <div className="admin-modal-backdrop" onClick={() => setSelected(null)}>
          <div
            className="admin-modal admin-modal-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="detail-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="detail-title">Lead #{selected.id}</h2>
              <button type="button" className="modal-close" onClick={() => setSelected(null)} aria-label="Close details">
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="detail-grid">
              <div className="detail-item">
                <label>Name</label>
                <span className="value">{selected.name}</span>
              </div>
              <div className="detail-item">
                <label>Business</label>
                <span className="value">
                  <Building2 size={13} aria-hidden="true" /> {selected.business_name}
                </span>
              </div>
              <div className="detail-item">
                <label>Email</label>
                <span className="value">
                  <Mail size={13} aria-hidden="true" /> {selected.email || '—'}
                </span>
              </div>
              <div className="detail-item">
                <label>Phone</label>
                <span className="value">
                  <Phone size={13} aria-hidden="true" /> {selected.phone}
                </span>
              </div>
              <div className="detail-item">
                <label>Business type</label>
                <span className="value">{BUSINESS_TYPE_LABELS[selected.business_type] ?? selected.business_type}</span>
              </div>
              <div className="detail-item">
                <label>Package</label>
                <span className="value">
                  <Tag size={13} aria-hidden="true" /> {PACKAGE_LABELS[selected.package] ?? selected.package}
                </span>
              </div>
              <div className="detail-item">
                <label>Source</label>
                <span className="value">
                  <span className={`source-chip ${selected.source}`}>{SOURCE_LABELS[selected.source] ?? selected.source}</span>
                </span>
              </div>
              <div className="detail-item">
                <label>Created</label>
                <span className="value">
                  <Calendar size={13} aria-hidden="true" /> {formatDate(selected.created_at)}
                </span>
              </div>
              <div className="detail-item">
                <label>Last updated</label>
                <span className="value">
                  <Calendar size={13} aria-hidden="true" /> {formatDate(selected.updated_at)}
                </span>
              </div>
              <div className="detail-item">
                <label>Status</label>
                <span className={`status-badge ${selected.status}`}>{STATUS_LABELS[selected.status]}</span>
              </div>
            </div>

            {selected.message && (
              <div className="detail-message">
                <label>Message</label>
                <p>{selected.message}</p>
              </div>
            )}

            <OnboardingPanel
              leadId={selected.id}
              leadName={selected.name}
              leadBusiness={selected.business_name}
              leadEmail={selected.email}
              leadPackage={selected.package}
              onOpenSubmission={(formId) => {
                setSubmissionId(formId);
                setSelected(null);
              }}
              onChanged={() => void load()}
            />

            <div className="modal-section">
              <label htmlFor="lead-notes">Internal notes</label>
              <textarea
                id="lead-notes"
                className="field-input notes-input"
                rows={3}
                maxLength={5000}
                placeholder="Call notes, context, next steps…"
                value={notesDraft}
                onChange={(e) => {
                  setNotesDraft(e.target.value);
                  setNotesSaved(false);
                }}
              />
              <div className="notes-actions">
                {notesSaved && <span className="notes-saved">Saved ✓</span>}
                <button
                  type="button"
                  className="btn btn-dark btn-sm"
                  disabled={savingNotes || notesDraft === selected.notes}
                  onClick={() => void handleSaveNotes()}
                >
                  <PenLine size={15} aria-hidden="true" />
                  {savingNotes ? 'Saving…' : 'Save notes'}
                </button>
              </div>
            </div>

            <div className="modal-section">
              <div className="section-label-row">
                <label>Conversation</label>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={drafting}
                  onClick={() => void handleDraftReply()}
                >
                  <Sparkles size={15} aria-hidden="true" />
                  {drafting ? 'Drafting…' : 'AI draft reply'}
                </button>
              </div>
              {draftNotice && <p className="draft-notice">{draftNotice}</p>}
              {messagesLoading ? (
                <p className="admin-empty">Loading conversation…</p>
              ) : messages.length === 0 ? (
                <p className="admin-empty">
                  <MessageSquare size={15} aria-hidden="true" />
                  No messages yet. Inbound WhatsApp and email will appear here.
                </p>
              ) : (
                <ul className="message-list">
                  {messages.map((msg) => (
                    <li key={msg.id} className={`message-item ${msg.direction} ${msg.status}`}>
                      <div className="message-meta">
                        <span className={`channel-chip ${msg.channel}`}>{CHANNEL_LABELS[msg.channel] ?? msg.channel}</span>
                        <span className="message-direction">
                          {msg.direction === 'incoming' ? 'Incoming' : 'Outgoing'}
                          {msg.status === 'draft' && <em> · draft — not sent</em>}
                        </span>
                        <time>{formatDate(msg.created_at)}</time>
                      </div>
                      <p className="message-content">{msg.content}</p>
                    </li>
                  ))}
                </ul>
              )}

              <div className="reply-composer">
                <label htmlFor="reply-content">
                  Send a reply{selected.email ? ` to ${selected.email}` : ''} (Approval mode)
                </label>
                <textarea
                  id="reply-content"
                  className="field-input notes-input"
                  rows={3}
                  maxLength={10000}
                  placeholder="Review the AI draft above (or write your own) and send it. Nothing is sent without this action."
                  value={replyText}
                  onChange={(e) => {
                    setReplyText(e.target.value);
                    setReplyNotice(null);
                  }}
                />
                <div className="notes-actions">
                  {replyNotice && (
                    <span className={replyNotice.ok ? 'notes-saved' : 'field-error'} role="status">
                      {replyNotice.message}
                    </span>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={sendingReply || !replyText.trim() || !selected.email}
                    onClick={() => void handleSendReply()}
                  >
                    <Send size={15} aria-hidden="true" />
                    {sendingReply ? 'Sending…' : 'Send reply'}
                  </button>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <label htmlFor="status-select" className="footer-label">
                Move to:
              </label>
              <div className="status-actions">
                {(Object.keys(STATUS_LABELS) as Status[]).map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={`status-action ${selected.status === status ? 'active' : ''}`}
                    disabled={updating || selected.status === status}
                    onClick={() => void handleStatusChange(selected.id, status)}
                  >
                    {STATUS_LABELS[status]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {submissionId !== null && <SubmissionView formId={submissionId} onClose={() => setSubmissionId(null)} />}
    </div>
  );
}
