/*
 * Support: the company's tickets to Traseallo's support team and the form to open one. Every staff
 * user sees the whole company's tickets. A new ticket is emailed to support@traseallo.com and shows in
 * the super admin panel; replies come back here, by email and in the bell. ?new=1 opens the form,
 * ?view= picks the tab. Server: routes/support-tickets.js. The thread is SupportTicket.jsx.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { HeadsetHelp, Plus, Search, ChatBubble, NavArrowLeft, NavArrowRight, Xmark, Book, Download } from 'iconoir-react';
import api from '../lib/api';
import useModalA11y from '../hooks/useModalA11y';
import { fmtServerDateTime } from '../lib/dates';
import { userManualFile, userManualUrl } from '../lib/userManual';
import { StatusPill, PriorityTag, CategoryTag, FilePicker, useFileDrop } from '../components/support/TicketParts';
import {
  TENANT_CATEGORIES, TICKET_PRIORITIES, SUBJECT_MAX, MESSAGE_MAX, MAX_FILES, MAX_FILE_MB,
  postForm, tenantToken, categoryLabel, priorityLabel, pickFiles,
} from '../lib/supportTickets';
import './Support.css';

const VIEWS = ['active', 'waiting', 'done', 'all'];
const VIEW_EN = { active: 'Open', waiting: 'Waiting for you', done: 'Resolved', all: 'All' };
const PRIORITY_HINT_EN = {
  low: 'A question or a small issue', medium: 'Something is not working as it should',
  high: 'It slows your team down', critical: 'Deliveries are stopped',
};
const ERROR_EN = {
  SUBJECT_REQUIRED: 'Add a short subject.',
  DESCRIPTION_REQUIRED: 'Tell us what happened.',
  ORDER_NOT_FOUND: 'We couldn’t find that order in your account. Check the number or leave it empty.',
  FILE_TOO_LARGE: 'Each file can be up to {{mb}} MB.',
  TOO_MANY_FILES: 'Attach up to {{max}} files at a time.',
  BAD_FILE_TYPE: 'That file type isn’t supported. Use images, PDF, CSV, TXT, XLSX or DOCX.',
  MESSAGE_REQUIRED: 'Write a reply or attach a file.',
  RATE_LIMITED: 'You’ve sent a lot in a short time. Try again in a few minutes.',
  NOT_CLOSED: 'This ticket is already open.',
  NETWORK: 'Couldn’t reach Traseallo. Check your connection and try again.',
  GENERIC: 'Something went wrong. Try again.',
};

/** The message for an error code from the API or the file check */
export function supportError(t, code) {
  const c = ERROR_EN[code] ? code : 'GENERIC';
  return t(`support.err.${c}`, ERROR_EN[c], { mb: MAX_FILE_MB, max: MAX_FILES });
}

/** The session ended while sending: back to the login page, as the other API calls do */
export function signedOut() {
  ['crm_token', 'crm_user'].forEach(k => { try { localStorage.removeItem(k); } catch { /* blocked */ } });
  window.location.href = '/login';
}

const EMPTY = { subject: '', category: '', priority: 'medium', order_number: '', description: '' };

function NewTicketDialog({ onClose, onCreated, t, lang }) {
  const [form, setForm] = useState(EMPTY);
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [field, setField] = useState('');
  const [saving, setSaving] = useState(false);
  const dialogRef = useModalA11y(true, onClose, { closeOnEsc: !saving });
  const dropRef = useRef(null);
  const addDropped = useCallback((list) => {
    setFiles(cur => {
      const r = pickFiles(cur, Array.from(list));
      if (r.error) setError(supportError(t, r.error));
      return r.ok;
    });
  }, [t]);
  const dragging = useFileDrop(dropRef, addDropped, !saving);
  const set = (k) => (e) => { setForm(f => ({ ...f, [k]: e.target.value })); if (field === k) { setField(''); setError(''); } };

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setField('');
    if (form.subject.trim().length < 3) { setField('subject'); setError(supportError(t, 'SUBJECT_REQUIRED')); return; }
    if (form.description.trim().length < 5) { setField('description'); setError(supportError(t, 'DESCRIPTION_REQUIRED')); return; }
    setSaving(true);
    const r = await postForm('/support/tickets', { ...form, category: form.category || 'other', lang }, files, { token: tenantToken(), onUnauthorized: signedOut });
    setSaving(false);
    if (r.success) { onCreated(r.data); return; }
    if (r.code === 'ORDER_NOT_FOUND') setField('order_number');
    if (r.code === 'SUBJECT_REQUIRED') setField('subject');
    if (r.code === 'DESCRIPTION_REQUIRED') setField('description');
    setError(supportError(t, r.code));
  };

  return (
    <div className="tk-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div ref={dialogRef} className={`tk-dialog${dragging ? ' is-dropping' : ''}`} role="dialog" aria-modal="true" aria-labelledby="tk-new-title">
        <form onSubmit={submit} noValidate ref={dropRef} className="tk-dialog-form">
          <div className="tk-dialog-head">
            <div>
              <h2 id="tk-new-title">{t('support.form.title', 'New support ticket')}</h2>
              <p>{t('support.form.intro', 'Tell us what’s going on. We reply here and by email.')}</p>
            </div>
            <button type="button" className="tk-icon-btn" onClick={onClose} disabled={saving} aria-label={t('support.close', 'Close')}>
              <Xmark width={20} height={20} aria-hidden="true" />
            </button>
          </div>

          <div className="tk-dialog-body">
            <label className="tk-field">
              <span>{t('support.form.subject', 'Subject')}</span>
              <input value={form.subject} onChange={set('subject')} maxLength={SUBJECT_MAX} data-autofocus dir={form.subject ? 'auto' : undefined}
                aria-invalid={field === 'subject'} placeholder={t('support.form.subject_ph', 'A short summary, like: Orders don’t show on the live map')} />
            </label>

            <div className="tk-grid2">
              <label className="tk-field">
                <span>{t('support.form.category', 'Topic')}</span>
                <select value={form.category} onChange={set('category')}>
                  <option value="">{t('support.form.category_ph', 'Choose a topic')}</option>
                  {TENANT_CATEGORIES.map(c => <option key={c} value={c}>{categoryLabel(t, c)}</option>)}
                </select>
              </label>
              <label className="tk-field">
                <span>{t('support.form.order', 'Order number')} <em>{t('support.form.optional', 'Optional')}</em></span>
                <input value={form.order_number} onChange={set('order_number')} maxLength={100} dir="ltr" aria-invalid={field === 'order_number'}
                  placeholder={t('support.form.order_ph', 'If it’s about one order')} />
              </label>
            </div>

            <fieldset className="tk-field tk-priority">
              <legend>{t('support.form.priority', 'Priority')}</legend>
              <div className="tk-seg" role="radiogroup">
                {TICKET_PRIORITIES.map(p => (
                  <label key={p} className={`tk-seg-item${form.priority === p ? ' is-on' : ''} tk-seg--${p}`}>
                    <input type="radio" name="priority" value={p} checked={form.priority === p} onChange={set('priority')} />
                    <strong>{priorityLabel(t, p)}</strong>
                    <small>{t(`support.priority_hint.${p}`, PRIORITY_HINT_EN[p])}</small>
                  </label>
                ))}
              </div>
            </fieldset>

            <label className="tk-field">
              <span>{t('support.form.description', 'What happened?')}</span>
              <textarea rows={6} value={form.description} onChange={set('description')} maxLength={MESSAGE_MAX} dir={form.description ? 'auto' : undefined} aria-invalid={field === 'description'}
                placeholder={t('support.form.description_ph', 'What you did, what you expected and what happened instead. Steps to see it help us fix it faster.')} />
            </label>

            <div className="tk-field">
              <span>{t('support.form.files', 'Screenshots and files')} <em>{t('support.form.optional', 'Optional')}</em></span>
              <FilePicker files={files} onChange={setFiles} t={t} disabled={saving} onError={(code) => setError(supportError(t, code))} />
              <small className="tk-drop-hint">{t('support.form.drop', 'You can also drop files here.')}</small>
            </div>

            {error && <p className="tk-error" role="alert">{error}</p>}
          </div>

          <div className="tk-dialog-foot">
            <button type="button" className="st-btn st-btn--light" onClick={onClose} disabled={saving}>{t('support.form.cancel', 'Cancel')}</button>
            <button type="submit" className="st-btn st-btn--primary" disabled={saving}>
              {saving ? t('support.form.sending', 'Sending…') : t('support.form.send', 'Send ticket')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Support() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.includes(params.get('view')) ? params.get('view') : 'active';
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const showNew = params.get('new') === '1';

  const load = useCallback(async (quiet) => {
    if (!quiet) { setLoading(true); setError(''); }
    const r = await api.get('/support/tickets', { params: { view, q: query, page, limit: 20 } }).catch(() => null);
    if (r?.success) { setData(r); setError(''); } else if (!quiet) setError(t('support.load_failed', 'Couldn’t load your tickets. Try again.'));
    if (!quiet) setLoading(false);
  }, [view, query, page, t]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 60000);
    return () => clearInterval(id);
  }, [load]);
  useEffect(() => { const id = setTimeout(() => { setQuery(q.trim()); setPage(1); }, 350); return () => clearTimeout(id); }, [q]);

  const setView = (v) => { const next = new URLSearchParams(params); next.set('view', v); next.delete('new'); setParams(next, { replace: true }); setPage(1); };
  const openNew = () => { const next = new URLSearchParams(params); next.set('new', '1'); setParams(next); };
  const closeNew = () => { const next = new URLSearchParams(params); next.delete('new'); setParams(next, { replace: true }); };
  // The ticket page says it was sent (this page is gone by then)
  const created = (ticket) => navigate(`/support/${ticket.id}`, { state: { justCreated: ticket.number } });

  const tickets = data?.data || [];
  const counts = data?.counts || {};
  const total = data?.pagination?.total || 0;
  const pages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="tk-page">
      <div className="module-hero">
        <div className="module-hero-left">
          <div className="module-hero-icon"><HeadsetHelp width={26} height={26} /></div>
          <div>
            <h1 className="module-hero-title">{t('support.title', 'Support')}</h1>
            <p className="module-hero-sub">{t('support.subtitle', 'Questions, problems or ideas? Open a ticket and our team replies here and by email.')}</p>
          </div>
        </div>
        <button type="button" className="st-btn st-btn--primary" onClick={openNew}>
          <Plus width={16} height={16} aria-hidden="true" /> {t('support.new_ticket', 'New ticket')}
        </button>
      </div>

      <section className="tk-manual" aria-labelledby="tk-manual-title">
        <span className="tk-manual-icon" aria-hidden="true"><Book width={22} height={22} /></span>
        <div className="tk-manual-text">
          <h2 id="tk-manual-title">{t('support.manual.title', 'User manual')}</h2>
          <p>{t('support.manual.text', 'Every page explained step by step, in your language. Print it or share it with new staff.')}</p>
        </div>
        <div className="tk-manual-actions">
          <a className="st-btn st-btn--light" href={userManualUrl(lang)} target="_blank" rel="noopener noreferrer">
            <Book width={16} height={16} aria-hidden="true" /> {t('support.manual.open', 'Open')}
          </a>
          <a className="st-btn st-btn--light" href={userManualUrl(lang)} download={userManualFile(lang)}>
            <Download width={16} height={16} aria-hidden="true" /> {t('support.manual.download', 'Download')}
          </a>
        </div>
      </section>

      <div className="tk-toolbar">
        <div className="tk-tabs" role="tablist" aria-label={t('support.tabs_label', 'Tickets')}>
          {VIEWS.map(v => (
            <button key={v} type="button" role="tab" aria-selected={view === v} className={`tk-tab${view === v ? ' is-on' : ''}`} onClick={() => setView(v)}>
              {t(`support.tabs.${v}`, VIEW_EN[v])}
              {counts[v] > 0 && <span className={`tk-count${v === 'waiting' ? ' is-alert' : ''}`}>{counts[v]}</span>}
            </button>
          ))}
        </div>
        <label className="tk-search">
          <Search width={16} height={16} aria-hidden="true" />
          <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('support.search', 'Search by subject, #number or order')}
            aria-label={t('support.search', 'Search by subject, #number or order')} />
        </label>
      </div>

      {error && (
        <div className="tk-alert" role="alert">
          {error} <button type="button" className="tk-link" onClick={() => load()}>{t('support.retry', 'Try again')}</button>
        </div>
      )}

      <div className="tk-card" aria-busy={loading}>
        {loading && !data ? (
          <div className="tk-empty"><div className="loading-spinner" /></div>
        ) : tickets.length === 0 ? (
          <div className="tk-empty">
            <ChatBubble width={36} height={36} aria-hidden="true" />
            <h2>{query ? t('support.empty_search', 'No tickets match your search') : t('support.empty_title', 'No tickets here')}</h2>
            {!query && <p>{t('support.empty_body', 'When something isn’t working or you have a question, open a ticket and our team will help.')}</p>}
            {!query && <button type="button" className="st-btn st-btn--primary" onClick={openNew}><Plus width={16} height={16} aria-hidden="true" /> {t('support.new_ticket', 'New ticket')}</button>}
          </div>
        ) : (
          <ul className="tk-list">
            {tickets.map(tk => (
              <li key={tk.id}>
                <Link to={`/support/${tk.id}`} className={`tk-row${tk.unread ? ' is-unread' : ''}`}>
                  <div className="tk-row-main">
                    <div className="tk-row-title">
                      {tk.unread && <span className="tk-dot" title={t('support.new_reply', 'New reply from support')} aria-label={t('support.new_reply', 'New reply from support')} />}
                      <span className="tk-subject" dir="auto">{tk.subject}</span>
                    </div>
                    <div className="tk-row-meta">
                      <span className="tk-num">{tk.number}</span>
                      <CategoryTag category={tk.category} t={t} />
                      <PriorityTag priority={tk.priority} t={t} />
                      <span>{t('support.opened_by', 'Opened by {{name}}', { name: tk.user_name || '' })}</span>
                    </div>
                  </div>
                  <div className="tk-row-side">
                    <StatusPill status={tk.status} t={t} />
                    <span className="tk-updated">
                      <ChatBubble width={13} height={13} aria-hidden="true" /> {tk.reply_count}
                      <span aria-hidden="true">·</span>
                      {fmtServerDateTime(tk.last_message_at || tk.created_at, lang)}
                    </span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      {pages > 1 && (
        <div className="tk-pager">
          <button type="button" className="st-btn st-btn--light" disabled={page <= 1} onClick={() => setPage(p => p - 1)} aria-label={t('support.prev', 'Previous page')}>
            <NavArrowLeft width={16} height={16} aria-hidden="true" className="tk-flip" />
          </button>
          <span>{t('support.page', 'Page {{page}} of {{pages}}', { page, pages })}</span>
          <button type="button" className="st-btn st-btn--light" disabled={page >= pages} onClick={() => setPage(p => p + 1)} aria-label={t('support.next', 'Next page')}>
            <NavArrowRight width={16} height={16} aria-hidden="true" className="tk-flip" />
          </button>
        </div>
      )}

      {showNew && <NewTicketDialog t={t} lang={lang} onClose={closeNew} onCreated={created} />}
    </div>
  );
}
