/*
 * Super admin › one support ticket: the whole thread (internal notes included), files and history,
 * the company and the person who wrote, and the controls. A reply goes to the company (email + bell)
 * and can set the next status; an internal note is for the support team only. Status, priority,
 * topic and assignee save as soon as they change. Server: /api/super-admin/support/tickets/:id…
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Send, Lock, Building, User, Package, InfoCircle } from 'iconoir-react';
import { useSAToast } from './SAToastContext';
import { isRtlLang } from '../../lib/rtl';
import { fmtServerDateTime } from '../../lib/dates';
import { StatusPill, PriorityTag, CategoryTag, FilePicker, Thread, useFileDrop, sideStatus } from '../../components/support/TicketParts';
import {
  TICKET_STATUSES, TICKET_PRIORITIES, ALL_CATEGORIES, MESSAGE_MAX, saFetch, postForm, superAdminToken, buildThread,
  categoryLabel, priorityLabel, pickFiles,
} from '../../lib/supportTickets';
import { supportError } from '../Support';
import './SuperAdmin.css';
import './SuperAdminTickets.css';

const SOURCE_EN = { dashboard: 'Dashboard', driver_app: 'Driver app', support: 'Made by support' };

export default function SuperAdminTicketDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const showToast = useSAToast();
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');
  const [mode, setMode] = useState('reply'); // reply | note
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState([]);
  const [nextStatus, setNextStatus] = useState('waiting');
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const composer = useRef(null);

  const load = useCallback(async (quiet) => {
    const r = await saFetch(`/super-admin/support/tickets/${id}`);
    if (r.success) { setData(r.data); setState('ready'); return; }
    if (r.http === 401 || r.http === 403) { navigate('/super-admin/login'); return; }
    if (!quiet) setState(r.http === 404 ? 'missing' : 'failed');
  }, [id, navigate]);
  useEffect(() => { setState('loading'); load(); }, [load]);
  useEffect(() => {
    const iv = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 30000);
    return () => clearInterval(iv);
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
  const items = useMemo(() => (ticket ? buildThread(ticket, data.replies, data.attachments, data.events) : []), [ticket, data]);
  const pathFor = (f) => `/super-admin/support/tickets/${id}/attachments/${f.id}`;
  const canReply = ticket && ticket.source !== 'support';

  useEffect(() => { if (ticket && !canReply) setMode('note'); }, [ticket, canReply]);
  useEffect(() => { setNextStatus(mode === 'reply' ? 'waiting' : ''); }, [mode]);

  const actorName = (ev) => ev.actor_name || (ev.actor_type === 'support' ? t('supportDesk.support_team', 'Support') : t('supportDesk.customer', 'Customer'));
  const eventText = (ev) => {
    const name = actorName(ev);
    switch (ev.event) {
      case 'status': return t('supportDesk.event.status', '{{name}} changed the status to {{to}}', { name, to: sideStatus(t, ev.to_value, 'support') });
      case 'priority': return t('supportDesk.event.priority', '{{name}} changed the priority to {{to}}', { name, to: priorityLabel(t, ev.to_value) });
      case 'category': return t('supportDesk.event.category', '{{name}} changed the topic to {{to}}', { name, to: categoryLabel(t, ev.to_value) });
      case 'assignee': return ev.to_value
        ? t('supportDesk.event.assignee', '{{name}} assigned it to {{to}}', { name, to: ev.to_value })
        : t('supportDesk.event.unassigned', '{{name}} removed the assignee', { name });
      case 'reopened': return t('supportDesk.event.reopened', 'Reopened by {{name}}', { name });
      default: return ev.event;
    }
  };

  const change = async (field, value) => {
    setSaving(field);
    const r = await saFetch(`/super-admin/support/tickets/${id}`, { method: 'PATCH', body: { [field]: value } });
    setSaving('');
    if (r.success) { showToast(t('supportDesk.saved', 'Saved')); load(true); } else showToast(t('supportDesk.save_failed', 'Couldn’t save the change. Try again.'), 'error');
  };

  const send = async (e) => {
    e?.preventDefault();
    if (sending) return;
    if (!message.trim() && !files.length) { setError(supportError(t, 'MESSAGE_REQUIRED')); return; }
    setSending(true); setError('');
    const r = await postForm(`/super-admin/support/tickets/${id}/replies`,
      { message, internal: mode === 'note' ? '1' : '0', status: nextStatus || undefined }, files,
      { token: superAdminToken(), onUnauthorized: () => navigate('/super-admin/login') });
    setSending(false);
    if (!r.success) { setError(supportError(t, r.code)); return; }
    setMessage(''); setFiles([]);
    showToast(mode === 'note' ? t('supportDesk.note_added', 'Note added') : t('supportDesk.reply_sent', 'Reply sent to the customer'));
    load(true);
  };

  const dir = isRtlLang(lang) ? 'rtl' : 'ltr';
  if (state !== 'ready') {
    return (
      <div className="sa-page stk-page" dir={dir}>
        <Link to="/super-admin/tickets" className="stk-back"><ArrowLeft width={16} height={16} className="stk-flip" /> {t('support.back', 'All tickets')}</Link>
        <div className="sa-card stk-pad">
          {state === 'loading' ? <div className="sa-loading-page"><div className="loading-spinner" /></div>
            : <p>{state === 'missing' ? t('supportDesk.not_found', 'This ticket doesn’t exist.') : t('supportDesk.load_one_failed', 'Couldn’t load the ticket. Try again.')}</p>}
        </div>
      </div>
    );
  }

  const tenant = data.tenant;
  const requester = data.requester;
  const source = ticket.source || 'dashboard';

  return (
    <div className="sa-page stk-page stk-detail" dir={dir}>
      <Link to="/super-admin/tickets" className="stk-back"><ArrowLeft width={16} height={16} className="stk-flip" /> {t('support.back', 'All tickets')}</Link>

      <header className="stk-ticket-head">
        <div className="stk-ticket-title">
          <span className="stk-num">{ticket.number}</span>
          <h1 dir="auto">{ticket.subject}</h1>
        </div>
        <div className="stk-ticket-meta">
          <StatusPill status={ticket.status} side="support" t={t} />
          <PriorityTag priority={ticket.priority} t={t} />
          <CategoryTag category={ticket.category} t={t} />
          <span className={`stk-source stk-source--${source}`}>{t(`supportDesk.source_${source}`, SOURCE_EN[source] || source)}</span>
        </div>
        {source === 'driver_app' && <p className="stk-note"><InfoCircle width={15} height={15} aria-hidden="true" /> {t('supportDesk.driver_note', 'From the driver app: your replies show in the driver’s app and bell, not by email.')}</p>}
        {source === 'support' && <p className="stk-note"><Lock width={15} height={15} aria-hidden="true" /> {t('supportDesk.internal_ticket_note', 'Made by support: the company doesn’t see this ticket.')}</p>}
      </header>

      <div className="stk-layout">
        <div className="stk-main">
          <section className="sa-card stk-thread-card" aria-label={t('support.conversation', 'Conversation')}>
            <Thread items={items} t={t} lang={lang} side="support" pathFor={pathFor} token={superAdminToken} eventText={eventText} />
          </section>

          <form ref={composer} className={`sa-card stk-composer${mode === 'note' ? ' is-note' : ''}${dragging ? ' is-dropping' : ''}`} onSubmit={send}>
            <div className="stk-modes" role="tablist" aria-label={t('supportDesk.compose', 'Write')}>
              {canReply && (
                <button type="button" role="tab" aria-selected={mode === 'reply'} className={`stk-mode${mode === 'reply' ? ' is-on' : ''}`} onClick={() => setMode('reply')}>
                  <Send width={15} height={15} aria-hidden="true" className="stk-flip" /> {t('supportDesk.reply_tab', 'Reply to customer')}
                </button>
              )}
              <button type="button" role="tab" aria-selected={mode === 'note'} className={`stk-mode is-note-tab${mode === 'note' ? ' is-on' : ''}`} onClick={() => setMode('note')}>
                <Lock width={15} height={15} aria-hidden="true" /> {t('supportDesk.note_tab', 'Internal note')}
              </button>
            </div>
            {mode === 'note' && <p className="stk-hint">{t('supportDesk.note_hint', 'Only your team sees internal notes. The customer is not told.')}</p>}
            <textarea rows={5} value={message} maxLength={MESSAGE_MAX} dir={message ? 'auto' : undefined} disabled={sending}
              onChange={e => { setMessage(e.target.value); if (error) setError(''); }}
              onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e); }}
              aria-label={mode === 'note' ? t('supportDesk.note_tab', 'Internal note') : t('supportDesk.reply_tab', 'Reply to customer')}
              placeholder={mode === 'note' ? t('supportDesk.note_ph', 'Write a note for your team…') : t('supportDesk.reply_ph', 'Write your reply to the customer…')} />
            <div className="stk-composer-foot">
              <FilePicker files={files} onChange={setFiles} t={t} disabled={sending} onError={(code) => setError(supportError(t, code))} />
              <div className="stk-send">
                <label className="stk-then">
                  <span>{t('supportDesk.then_status', 'Then set status')}</span>
                  <select className="sa-select" value={nextStatus} onChange={e => setNextStatus(e.target.value)}>
                    <option value="">{t('supportDesk.keep_status', 'Keep the status')}</option>
                    {TICKET_STATUSES.map(s => <option key={s} value={s}>{sideStatus(t, s, 'support')}</option>)}
                  </select>
                </label>
                <button type="submit" className={mode === 'note' ? 'stk-note-btn' : 'sa-primary-btn'} disabled={sending}>
                  {mode === 'note' ? <Lock width={15} height={15} aria-hidden="true" /> : <Send width={15} height={15} aria-hidden="true" className="stk-flip" />}
                  {sending ? t('support.form.sending', 'Sending…') : mode === 'note' ? t('supportDesk.add_note', 'Add note') : t('supportDesk.send_reply', 'Send reply')}
                </button>
              </div>
            </div>
            {error && <p className="stk-error" role="alert">{error}</p>}
          </form>
        </div>

        <aside className="stk-side">
          <section className="sa-card stk-pad stk-controls" aria-label={t('supportDesk.details', 'Details')}>
            <label>{t('supportDesk.status_label', 'Status')}
              <select className="sa-select" value={ticket.status} disabled={saving === 'status'} onChange={e => change('status', e.target.value)}>
                {TICKET_STATUSES.map(s => <option key={s} value={s}>{sideStatus(t, s, 'support')}</option>)}
              </select>
            </label>
            <label>{t('support.form.priority', 'Priority')}
              <select className="sa-select" value={ticket.priority} disabled={saving === 'priority'} onChange={e => change('priority', e.target.value)}>
                {TICKET_PRIORITIES.map(p => <option key={p} value={p}>{priorityLabel(t, p)}</option>)}
              </select>
            </label>
            <label>{t('support.form.category', 'Topic')}
              <select className="sa-select" value={ticket.category} disabled={saving === 'category'} onChange={e => change('category', e.target.value)}>
                {ALL_CATEGORIES.map(c => <option key={c} value={c}>{categoryLabel(t, c)}</option>)}
              </select>
            </label>
            <label>{t('supportDesk.assignee', 'Assignee')}
              <select className="sa-select" value={ticket.assigned_to || ''} disabled={saving === 'assigned_to'} onChange={e => change('assigned_to', e.target.value || null)}>
                <option value="">{t('supportDesk.unassigned', 'Unassigned')}</option>
                {(data.admins || []).map(a => <option key={a.id} value={a.id}>{a.full_name || a.username}</option>)}
              </select>
            </label>
          </section>

          <section className="sa-card stk-pad stk-facts">
            <h2><Building width={16} height={16} aria-hidden="true" /> {t('supportDesk.company', 'Company')}</h2>
            {tenant ? (
              <>
                <Link to={`/super-admin/tenants/${tenant.id}`} className="stk-strong-link" dir="auto">{tenant.name}</Link>
                <dl>
                  {tenant.plan && <><dt>{t('supportDesk.plan', 'Plan')}</dt><dd>{tenant.plan}{tenant.subscription_status ? ` · ${tenant.subscription_status}` : ''}</dd></>}
                  {tenant.email && <><dt>{t('supportDesk.email', 'Email')}</dt><dd dir="ltr">{tenant.email}</dd></>}
                  {tenant.phone && <><dt>{t('supportDesk.phone', 'Phone')}</dt><dd dir="ltr">{tenant.phone}</dd></>}
                  {tenant.country && <><dt>{t('supportDesk.country', 'Country')}</dt><dd>{tenant.country}</dd></>}
                </dl>
              </>
            ) : <p className="stk-muted">{ticket.tenant_name || t('supportDesk.new_none', 'No company')}</p>}

            <h2><User width={16} height={16} aria-hidden="true" /> {t('supportDesk.requester', 'From')}</h2>
            {requester ? (
              <dl>
                <dt>{t('supportDesk.name', 'Name')}</dt><dd dir="auto">{requester.full_name || requester.username}</dd>
                {requester.email && <><dt>{t('supportDesk.email', 'Email')}</dt><dd dir="ltr"><a href={`mailto:${requester.email}`}>{requester.email}</a></dd></>}
                <dt>{t('supportDesk.role', 'Role')}</dt><dd>{requester.role}{Number(requester.is_active) ? '' : ` · ${t('supportDesk.inactive', 'inactive')}`}</dd>
              </dl>
            ) : <p className="stk-muted">{ticket.user_name || '·'}</p>}

            {data.order && (
              <>
                <h2><Package width={16} height={16} aria-hidden="true" /> {t('supportDesk.related_order', 'Related order')}</h2>
                <dl><dt>{t('supportDesk.order_number', 'Number')}</dt><dd dir="ltr">{data.order.order_number}</dd><dt>{t('supportDesk.order_status', 'Order status')}</dt><dd>{data.order.status}</dd></dl>
              </>
            )}

            <dl className="stk-times">
              <dt>{t('supportDesk.opened', 'Opened')}</dt><dd>{fmtServerDateTime(ticket.created_at, lang)}</dd>
              <dt>{t('supportDesk.first_response', 'First response')}</dt><dd>{ticket.first_response_at ? fmtServerDateTime(ticket.first_response_at, lang) : '·'}</dd>
              {ticket.resolved_at && <><dt>{t('supportDesk.resolved_at', 'Resolved')}</dt><dd>{fmtServerDateTime(ticket.resolved_at, lang)}</dd></>}
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
