/*
 * Super admin › Support tickets: every company's tickets, the driver app's, and support's own internal
 * ones. Filters live in the address (?status=&priority=&category=&tenant_id=&assigned=&source=&q=&sort=
 * &page=) so a view can be shared or bookmarked. One ticket: SuperAdminTicketDetail.jsx.
 * Server: routes/support-tickets.js (/api/super-admin/support/...).
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { HeadsetHelp, Plus, Search, ChatBubble, Refresh, NavArrowLeft, NavArrowRight, Xmark, Lock } from 'iconoir-react';
import { useSAToast } from './SAToastContext';
import useModalA11y from '../../hooks/useModalA11y';
import { isRtlLang } from '../../lib/rtl';
import { fmtServerDateTime } from '../../lib/dates';
import { StatusPill, PriorityTag, CategoryTag, sideStatus } from '../../components/support/TicketParts';
import { TICKET_STATUSES, TICKET_PRIORITIES, ALL_CATEGORIES, saFetch, categoryLabel, priorityLabel } from '../../lib/supportTickets';
import './SuperAdmin.css';
import './SuperAdminTickets.css';

const LIMIT = 25;
const SOURCE_EN = { dashboard: 'Dashboard', driver_app: 'Driver app', support: 'Made by support' };
const SORT_EN = { activity: 'Latest activity', priority: 'Priority first', newest: 'Newest first', oldest: 'Oldest first' };
const DEFAULTS = { status: 'active', sort: 'activity' };

function NewTicketModal({ onClose, onCreated, t }) {
  const [tenants, setTenants] = useState([]);
  const [form, setForm] = useState({ tenant_id: '', subject: '', category: 'other', priority: 'medium', description: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ref = useModalA11y(true, onClose, { closeOnEsc: !saving });
  useEffect(() => {
    saFetch('/super-admin/tenants?limit=100&sort_by=name&sort_dir=asc').then(r => setTenants(r.tenants || r.data || []));
  }, []);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));
  const create = async (e) => {
    e.preventDefault();
    if (form.subject.trim().length < 3) { setError(t('supportDesk.new_subject_required', 'Add a subject.')); return; }
    setSaving(true);
    const r = await saFetch('/super-admin/tickets', { method: 'POST', body: { ...form, tenant_id: form.tenant_id || null } });
    setSaving(false);
    if (r.id) onCreated(r.id); else setError(t('supportDesk.save_failed', 'Couldn’t save the change. Try again.'));
  };
  return (
    <div className="sa-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div ref={ref} className="sa-modal stk-modal" role="dialog" aria-modal="true" aria-labelledby="stk-new-title">
        <form onSubmit={create}>
          <div className="sa-modal-header">
            <h2 id="stk-new-title">{t('supportDesk.new_ticket', 'New internal ticket')}</h2>
            <button type="button" className="sa-modal-close" onClick={onClose} aria-label={t('support.close', 'Close')}><Xmark width={18} height={18} /></button>
          </div>
          <div className="sa-modal-body stk-form">
            <p className="stk-muted"><Lock width={14} height={14} aria-hidden="true" /> {t('supportDesk.new_hint', 'For your team only: the company doesn’t see tickets made here.')}</p>
            <label>{t('supportDesk.company', 'Company')}
              <select value={form.tenant_id} onChange={set('tenant_id')}>
                <option value="">{t('supportDesk.new_none', 'No company')}</option>
                {tenants.map(tn => <option key={tn.id} value={tn.id}>{tn.name}</option>)}
              </select>
            </label>
            <label>{t('support.form.subject', 'Subject')}<input value={form.subject} onChange={set('subject')} maxLength={150} data-autofocus /></label>
            <div className="stk-two">
              <label>{t('support.form.category', 'Topic')}
                <select value={form.category} onChange={set('category')}>{ALL_CATEGORIES.map(c => <option key={c} value={c}>{categoryLabel(t, c)}</option>)}</select>
              </label>
              <label>{t('support.form.priority', 'Priority')}
                <select value={form.priority} onChange={set('priority')}>{TICKET_PRIORITIES.map(p => <option key={p} value={p}>{priorityLabel(t, p)}</option>)}</select>
              </label>
            </div>
            <label>{t('supportDesk.details', 'Details')}<textarea rows={5} value={form.description} onChange={set('description')} /></label>
            {error && <p className="stk-error" role="alert">{error}</p>}
          </div>
          <div className="sa-modal-footer">
            <button type="button" className="sa-secondary-btn" onClick={onClose} disabled={saving}>{t('support.form.cancel', 'Cancel')}</button>
            <button type="submit" className="sa-primary-btn" disabled={saving}>{t('supportDesk.create', 'Create ticket')}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function SuperAdminTickets() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const navigate = useNavigate();
  const showToast = useSAToast();
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) ?? DEFAULTS[k] ?? '';
  const filters = { status: get('status'), priority: get('priority'), category: get('category'), tenant_id: get('tenant_id'),
    assigned: get('assigned'), source: get('source'), sort: get('sort'), q: get('q') };
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [search, setSearch] = useState(filters.q);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [companies, setCompanies] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [showNew, setShowNew] = useState(false);
  const key = params.toString();

  const setFilter = (patch) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => { if (v === '' || v === undefined || v === null || v === DEFAULTS[k]) next.delete(k); else next.set(k, v); });
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  const load = useCallback(async (quiet) => {
    if (!quiet) { setLoading(true); setError(''); }
    const qs = new URLSearchParams(Object.entries({ ...filters, page, limit: LIMIT }).filter(([, v]) => v !== '' && v !== undefined));
    const r = await saFetch(`/super-admin/support/tickets?${qs}`);
    if (r.success) setData(r); else if (!quiet) setError(t('supportDesk.load_failed', 'Couldn’t load the tickets. Try again.'));
    if (!quiet) setLoading(false);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(true); }, 45000);
    return () => clearInterval(id);
  }, [load]);
  useEffect(() => {
    saFetch('/super-admin/support/companies').then(r => r.success && setCompanies(r.data));
    saFetch('/super-admin/platform-users').then(r => Array.isArray(r) && setAdmins(r.filter(a => a.is_active)));
  }, []);
  useEffect(() => { setSearch(filters.q); }, [filters.q]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (search === filters.q) return undefined;
    const id = setTimeout(() => setFilter({ q: search.trim() }), 400);
    return () => clearTimeout(id);
  }, [search]); // eslint-disable-line react-hooks/exhaustive-deps

  const stats = data?.stats || {};
  const tickets = data?.data || [];
  const total = data?.pagination?.total || 0;
  const pages = Math.max(1, Math.ceil(total / LIMIT));
  const filtered = Object.entries(filters).some(([k, v]) => v !== (DEFAULTS[k] ?? ''));
  const TILES = [
    { key: 'new', label: t('supportDesk.stats.new_replies', 'New replies'), value: stats.new_replies, on: filters.status === 'new', apply: { status: 'new', assigned: '', priority: '' }, tone: 'coral' },
    { key: 'open', label: t('supportDesk.status.open', 'Open'), value: stats.open, on: filters.status === 'open', apply: { status: 'open', assigned: '', priority: '' }, tone: 'blue' },
    { key: 'in_progress', label: t('supportDesk.status.in_progress', 'In progress'), value: stats.in_progress, on: filters.status === 'in_progress', apply: { status: 'in_progress', assigned: '', priority: '' }, tone: 'orange' },
    { key: 'waiting', label: t('supportDesk.status.waiting', 'Waiting on customer'), value: stats.waiting, on: filters.status === 'waiting', apply: { status: 'waiting', assigned: '', priority: '' }, tone: 'violet' },
    { key: 'unassigned', label: t('supportDesk.stats.unassigned', 'Unassigned'), value: stats.unassigned, on: filters.assigned === 'none' && filters.status === 'active', apply: { status: 'active', assigned: 'none', priority: '' }, tone: 'slate' },
    { key: 'urgent', label: t('supportDesk.stats.urgent', 'Urgent'), value: stats.urgent, on: filters.priority === 'critical' && filters.status === 'active', apply: { status: 'active', priority: 'critical', assigned: '' }, tone: 'red' },
  ];

  return (
    <div className="sa-page stk-page" dir={isRtlLang(lang) ? 'rtl' : 'ltr'}>
      <div className="sa-page-header stk-head">
        <div>
          <h1><HeadsetHelp width={24} height={24} aria-hidden="true" /> {t('supportDesk.title', 'Support tickets')}</h1>
          <p>{t('supportDesk.subtitle', 'Tickets from every company and the driver app. Reply, add internal notes and move them to resolved.')}</p>
        </div>
        <div className="stk-head-actions">
          <button type="button" className="sa-secondary-btn" onClick={() => load()} aria-label={t('supportDesk.refresh', 'Refresh')}><Refresh width={16} height={16} /></button>
          <button type="button" className="sa-primary-btn" onClick={() => setShowNew(true)}><Plus width={16} height={16} /> {t('supportDesk.new_ticket', 'New internal ticket')}</button>
        </div>
      </div>

      <div className="stk-tiles">
        {TILES.map(tile => (
          <button key={tile.key} type="button" className={`stk-tile stk-tone-${tile.tone}${tile.on ? ' is-on' : ''}`} aria-pressed={tile.on}
            onClick={() => setFilter(tile.on ? { status: 'active', assigned: '', priority: '' } : tile.apply)}>
            <span className="stk-tile-value">{tile.value ?? 0}</span>
            <span className="stk-tile-label">{tile.label}</span>
          </button>
        ))}
      </div>

      <div className="sa-card stk-filters">
        <label className="sa-search-input stk-search">
          <Search width={16} height={16} aria-hidden="true" />
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label={t('supportDesk.search_ph', 'Search subject, company, person, #number or order')}
            placeholder={t('supportDesk.search_ph', 'Search subject, company, person, #number or order')} />
        </label>
        <select className="sa-select" value={filters.status} onChange={e => setFilter({ status: e.target.value })} aria-label={t('supportDesk.status_label', 'Status')}>
          <option value="active">{t('supportDesk.filter.active', 'Active tickets')}</option>
          <option value="new">{t('supportDesk.stats.new_replies', 'New replies')}</option>
          {TICKET_STATUSES.map(s => <option key={s} value={s}>{sideStatus(t, s, 'support')}</option>)}
          <option value="">{t('supportDesk.filter.all_statuses', 'All statuses')}</option>
        </select>
        <select className="sa-select" value={filters.priority} onChange={e => setFilter({ priority: e.target.value })} aria-label={t('support.form.priority', 'Priority')}>
          <option value="">{t('supportDesk.filter.all_priorities', 'All priorities')}</option>
          {TICKET_PRIORITIES.map(p => <option key={p} value={p}>{priorityLabel(t, p)}</option>)}
        </select>
        <select className="sa-select" value={filters.category} onChange={e => setFilter({ category: e.target.value })} aria-label={t('support.form.category', 'Topic')}>
          <option value="">{t('supportDesk.filter.all_topics', 'All topics')}</option>
          {ALL_CATEGORIES.map(c => <option key={c} value={c}>{categoryLabel(t, c)}</option>)}
        </select>
        <select className="sa-select" value={filters.tenant_id} onChange={e => setFilter({ tenant_id: e.target.value })} aria-label={t('supportDesk.company', 'Company')}>
          <option value="">{t('supportDesk.filter.all_companies', 'All companies')}</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name || `#${c.id}`} ({c.tickets})</option>)}
        </select>
        <select className="sa-select" value={filters.assigned} onChange={e => setFilter({ assigned: e.target.value })} aria-label={t('supportDesk.assignee', 'Assignee')}>
          <option value="">{t('supportDesk.filter.anyone', 'Anyone')}</option>
          <option value="me">{t('supportDesk.filter.me', 'Assigned to me')}</option>
          <option value="none">{t('supportDesk.unassigned', 'Unassigned')}</option>
          {admins.map(a => <option key={a.id} value={a.id}>{a.full_name || a.username}</option>)}
        </select>
        <select className="sa-select" value={filters.source} onChange={e => setFilter({ source: e.target.value })} aria-label={t('supportDesk.source', 'Source')}>
          <option value="">{t('supportDesk.filter.all_sources', 'All sources')}</option>
          {Object.keys(SOURCE_EN).map(s => <option key={s} value={s}>{t(`supportDesk.source_${s}`, SOURCE_EN[s])}</option>)}
        </select>
        <select className="sa-select" value={filters.sort} onChange={e => setFilter({ sort: e.target.value })} aria-label={t('supportDesk.sort', 'Sort')}>
          {Object.keys(SORT_EN).map(s => <option key={s} value={s}>{t(`supportDesk.sort_${s}`, SORT_EN[s])}</option>)}
        </select>
        {filtered && (
          <button type="button" className="stk-clear" onClick={() => { setSearch(''); setParams(new URLSearchParams(), { replace: true }); }}>
            {t('supportDesk.filter.clear', 'Clear filters')}
          </button>
        )}
      </div>

      {error && <div className="stk-alert" role="alert">{error} <button type="button" onClick={() => load()}>{t('support.retry', 'Try again')}</button></div>}

      <div className="sa-card stk-list-card" aria-busy={loading}>
        {loading && !data ? (
          <div className="sa-loading-page"><div className="loading-spinner" /></div>
        ) : tickets.length === 0 ? (
          <div className="sa-empty-state">
            <HeadsetHelp width={44} height={44} aria-hidden="true" />
            <h3>{t('supportDesk.empty', 'No tickets match these filters')}</h3>
          </div>
        ) : (
          <>
            <div className="stk-row stk-row--head" aria-hidden="true">
              <span>{t('supportDesk.col.ticket', 'Ticket')}</span>
              <span>{t('supportDesk.company', 'Company')}</span>
              <span>{t('support.form.priority', 'Priority')}</span>
              <span>{t('supportDesk.status_label', 'Status')}</span>
              <span>{t('supportDesk.assignee', 'Assignee')}</span>
              <span>{t('supportDesk.col.activity', 'Last activity')}</span>
            </div>
            <ul className="stk-list">
              {tickets.map(tk => (
                <li key={tk.id}>
                  <Link to={`/super-admin/tickets/${tk.id}`} className={`stk-row${tk.has_new ? ' is-new' : ''}`}>
                    <span className="stk-cell-main">
                      <span className="stk-subject-line">
                        {tk.has_new && <span className="stk-dot" title={t('supportDesk.stats.new_replies', 'New replies')} aria-label={t('supportDesk.stats.new_replies', 'New replies')} />}
                        <span className="stk-num">{tk.number}</span>
                        <span className="stk-subject" dir="auto">{tk.subject}</span>
                      </span>
                      <span className="stk-sub">
                        <CategoryTag category={tk.category} t={t} />
                        <span className={`stk-source stk-source--${tk.source}`}>{t(`supportDesk.source_${tk.source}`, SOURCE_EN[tk.source] || tk.source)}</span>
                        {tk.user_name && <span>{tk.user_name}</span>}
                        <span className="stk-replies"><ChatBubble width={12} height={12} aria-hidden="true" /> {tk.reply_count}</span>
                        {tk.note_count > 0 && <span className="stk-replies"><Lock width={12} height={12} aria-hidden="true" /> {tk.note_count}</span>}
                      </span>
                    </span>
                    <span className="stk-cell stk-company" dir="auto">{tk.tenant_name || '·'}</span>
                    <span className="stk-cell"><PriorityTag priority={tk.priority} t={t} /></span>
                    <span className="stk-cell"><StatusPill status={tk.status} side="support" t={t} /></span>
                    <span className="stk-cell stk-assignee">{tk.assigned_name || <em>{t('supportDesk.unassigned', 'Unassigned')}</em>}</span>
                    <span className="stk-cell stk-time">{fmtServerDateTime(tk.last_message_at, lang)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {pages > 1 && (
        <div className="stk-pager">
          <button type="button" className="sa-secondary-btn" disabled={page <= 1} onClick={() => setFilter({ page: page - 1 })} aria-label={t('support.prev', 'Previous page')}>
            <NavArrowLeft width={16} height={16} className="stk-flip" />
          </button>
          <span>{t('support.page', 'Page {{page}} of {{pages}}', { page, pages })}</span>
          <button type="button" className="sa-secondary-btn" disabled={page >= pages} onClick={() => setFilter({ page: page + 1 })} aria-label={t('support.next', 'Next page')}>
            <NavArrowRight width={16} height={16} className="stk-flip" />
          </button>
        </div>
      )}

      {showNew && (
        <NewTicketModal t={t} onClose={() => setShowNew(false)}
          onCreated={(id) => { setShowNew(false); showToast(t('supportDesk.created', 'Ticket created')); navigate(`/super-admin/tickets/${id}`); }} />
      )}
    </div>
  );
}
