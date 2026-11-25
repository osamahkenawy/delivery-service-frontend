/*
 * Support › one ticket: the conversation with Traseallo's support team (no internal notes ever reach
 * this page), its files and status history, the reply box and Reopen. Opening the ticket marks
 * support's replies as read for the company. Server: GET/POST /api/support/tickets/:id…
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Send, RefreshDouble, CheckCircle, InfoCircle } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import { fmtServerDateTime } from '../lib/dates';
import { StatusPill, PriorityTag, CategoryTag, FilePicker, Thread, useFileDrop } from '../components/support/TicketParts';
import { MESSAGE_MAX, DONE_STATUSES, postForm, tenantToken, buildThread, statusLabel, pickFiles } from '../lib/supportTickets';
import { supportError, signedOut } from './Support';
import './Support.css';

export default function SupportTicket() {
  const { id } = useParams();
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const { toasts, showToast } = useToast();
  const { user } = useContext(AuthContext);
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading'); // loading | ready | missing | failed
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const [justCreated] = useState(location.state?.justCreated || null);
  // The "sent" banner is for this visit only: a reload keeps router state, so drop it once read
  useEffect(() => { if (location.state?.justCreated) navigate(location.pathname, { replace: true, state: null }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const composer = useRef(null);

  const load = useCallback(async (quiet) => {
    const r = await api.get(`/support/tickets/${id}`).catch(() => null);
    if (r?.success) { setData(r.data); setState('ready'); return; }
    if (!quiet) setState(r?.code === 'NOT_FOUND' || r?.message === 'Ticket not found' ? 'missing' : 'failed');
  }, [id]);
  useEffect(() => { setState('loading'); load(); }, [load]);
  // New replies from support show up while the page is open
  useEffect(() => {
    const iv = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 30000);
    const onFocus = () => load(true);
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(iv); window.removeEventListener('focus', onFocus); };
  }, [load]);

  const addDropped = useCallback((list) => {
    setFiles(cur => {
      const r = pickFiles(cur, Array.from(list));
      if (r.error) setError(supportError(t, r.error));
      return r.ok;
    });
  }, [t]);
  const dragging = useFileDrop(composer, addDropped, !sending);

  const ticket = data?.ticket;
  // The first message is the description: "You" when this user opened the ticket, like their replies
  const items = useMemo(() => (ticket ? buildThread({ ...ticket, source: 'dashboard' }, data.replies, data.attachments, data.events)
    .map(i => (i.is_first ? { ...i, mine: Number(ticket.user_id) === Number(user?.id) } : i)) : []), [ticket, data, user?.id]);
  const done = ticket && DONE_STATUSES.includes(ticket.status);
  const pathFor = (f) => `/support/tickets/${id}/attachments/${f.id}`;

  const eventText = (ev) => {
    if (ev.event === 'reopened') return ev.actor_type === 'tenant' && ev.actor_name
      ? t('support.event.reopened_by', 'Reopened by {{name}}', { name: ev.actor_name })
      : t('support.event.reopened', 'Ticket reopened');
    return t('support.event.status', 'Status changed to {{status}}', { status: statusLabel(t, ev.to_value) });
  };

  const send = async (e) => {
    e?.preventDefault();
    if (sending) return;
    if (!message.trim() && !files.length) { setError(supportError(t, 'MESSAGE_REQUIRED')); return; }
    setSending(true); setError('');
    const r = await postForm(`/support/tickets/${id}/replies`, { message }, files, { token: tenantToken(), onUnauthorized: signedOut });
    setSending(false);
    if (!r.success) { setError(supportError(t, r.code)); return; }
    setMessage(''); setFiles([]);
    showToast(done ? t('support.reply_sent_reopened', 'Reply sent. The ticket is open again.') : t('support.reply_sent', 'Reply sent'));
    load(true);
  };
  const reopen = async () => {
    setSending(true); setError('');
    const r = await api.post(`/support/tickets/${id}/reopen`).catch(() => null);
    setSending(false);
    if (r?.success) { showToast(t('support.event.reopened', 'Ticket reopened')); load(true); } else setError(supportError(t, r?.code));
  };

  if (state === 'loading') return <div className="tk-page"><div className="tk-card tk-empty"><div className="loading-spinner" /></div></div>;
  if (state !== 'ready') {
    return (
      <div className="tk-page">
        <Link to="/support" className="tk-back"><ArrowLeft width={16} height={16} aria-hidden="true" className="tk-flip" /> {t('support.back', 'All tickets')}</Link>
        <div className="tk-card tk-empty">
          <h2>{state === 'missing' ? t('support.not_found', 'We couldn’t find this ticket') : t('support.load_one_failed', 'Couldn’t load the ticket')}</h2>
          {state === 'failed' && <button type="button" className="st-btn st-btn--light" onClick={() => { setState('loading'); load(); }}>{t('support.retry', 'Try again')}</button>}
        </div>
      </div>
    );
  }

  return (
    <div className="tk-page tk-ticket">
      <Toast toasts={toasts} />
      <Link to="/support" className="tk-back"><ArrowLeft width={16} height={16} aria-hidden="true" className="tk-flip" /> {t('support.back', 'All tickets')}</Link>

      {justCreated && (
        <div className="tk-banner tk-banner--ok" role="status">
          <CheckCircle width={18} height={18} aria-hidden="true" />
          {t('support.sent', 'Ticket {{number}} sent. We emailed you a copy and will reply here.', { number: justCreated })}
        </div>
      )}

      <header className="tk-ticket-head">
        <div className="tk-ticket-title">
          <span className="tk-num">{ticket.number}</span>
          <h1 dir="auto">{ticket.subject}</h1>
        </div>
        <div className="tk-ticket-meta">
          <StatusPill status={ticket.status} t={t} />
          <CategoryTag category={ticket.category} t={t} />
          <PriorityTag priority={ticket.priority} t={t} />
          <span>{t('support.opened_on', 'Opened by {{name}} on {{date}}', { name: ticket.user_name || '', date: fmtServerDateTime(ticket.created_at, lang) })}</span>
          {ticket.order_number && (
            ticket.order_id
              ? <Link to={`/orders/${ticket.order_id}`} className="tk-link">{t('support.order', 'Order {{number}}', { number: ticket.order_number })}</Link>
              : <span>{t('support.order', 'Order {{number}}', { number: ticket.order_number })}</span>
          )}
        </div>
      </header>

      {ticket.status === 'waiting' && (
        <div className="tk-banner tk-banner--wait" role="status">
          <InfoCircle width={18} height={18} aria-hidden="true" /> {t('support.waiting_banner', 'Our team is waiting for your reply.')}
        </div>
      )}

      <section className="tk-card tk-thread-card" aria-label={t('support.conversation', 'Conversation')}>
        <Thread items={items} t={t} lang={lang} side="tenant" pathFor={pathFor} token={tenantToken} eventText={eventText} />
      </section>

      <form ref={composer} className={`tk-card tk-composer${dragging ? ' is-dropping' : ''}`} onSubmit={send}>
        {done && (
          <div className="tk-done">
            <p>{ticket.status === 'resolved'
              ? t('support.resolved_banner', 'This ticket is resolved. Still need help? Reply below and it opens again.')
              : t('support.closed_banner', 'This ticket is closed. Still need help? Reply below and it opens again.')}</p>
            <button type="button" className="st-btn st-btn--light" onClick={reopen} disabled={sending}>
              <RefreshDouble width={16} height={16} aria-hidden="true" /> {t('support.reopen', 'Reopen ticket')}
            </button>
          </div>
        )}
        <label className="tk-field">
          <span className="tk-sr">{t('support.reply_label', 'Your reply')}</span>
          <textarea rows={4} value={message} maxLength={MESSAGE_MAX} dir={message ? 'auto' : undefined} disabled={sending}
            onChange={e => { setMessage(e.target.value); if (error) setError(''); }}
            onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e); }}
            placeholder={t('support.reply_ph', 'Write a reply to our support team…')} />
        </label>
        <div className="tk-composer-foot">
          <FilePicker files={files} onChange={setFiles} t={t} disabled={sending} onError={(code) => setError(supportError(t, code))} />
          <button type="submit" className="st-btn st-btn--primary" disabled={sending}>
            <Send width={16} height={16} aria-hidden="true" className="tk-flip" /> {sending ? t('support.form.sending', 'Sending…') : t('support.reply_send', 'Send reply')}
          </button>
        </div>
        {error && <p className="tk-error" role="alert">{error}</p>}
      </form>
    </div>
  );
}
