/**
 * Settings › Integrations (release I1, Figma 07 · as built `517:17`; docs/integrations-2026-11/PLAN.md). The catalogue a
 * company connects from: stores (Shopify, WooCommerce; Salla by link code when the server offers it, I5; Zid coming), messages (WhatsApp), sheets and
 * automation, developers (the API keys and webhooks page at /api-keys, unchanged), accounting (Zoho Books, ZB1, and QuickBooks,
 * QB1: one accounting app per company, not in the plan's store count; their way back lands here with ?zoho_error= or ?qb_error=
 * when it did not finish). Search,
 * category tabs with counts, the plan's store integrations (D12) and Request an integration.
 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Search, Plus, ArrowUpRight, Page } from 'iconoir-react';
import api from '../lib/api';
import Toast, { useToast } from '../components/Toast';
import { CATALOG, CATEGORIES, ONE_PER_COMPANY, kindOf } from '../components/integrations/catalog';
import { BooksConnectDialog, BooksTile } from '../components/integrations/BooksPage';
import { booksError } from '../components/integrations/integrationText';
import ConnectStoreDialog from '../components/integrations/ConnectStoreDialog';
import SallaLinkDialog from '../components/integrations/SallaLink';
import SheetsConnectDialog from '../components/integrations/SheetsConnect';
import { AuthContext } from '../context/AuthContext';
import RequestDialog from '../components/integrations/RequestDialog';
import '../components/integrations/Integrations.css';

const catLabel = (t, c) => ({
  all: t('integ.tab.all', 'All'), stores: t('integ.tab.stores', 'Stores'), messages: t('integ.tab.messages', 'Messages'), accounting: t('integ.tab.accounting', 'Accounting'),
  sheets: t('integ.tab.sheets', 'Sheets and automation'), developers: t('integ.tab.developers', 'Developers'),
}[c]);

export function stateChip(t, s) {
  if (s === 'active') return <span className="ig-chip ok">{t('integ.state.connected', 'Connected')}</span>;
  if (s === 'paused') return <span className="ig-chip warn">{t('integ.state.paused', 'Paused')}</span>;
  if (s === 'error') return <span className="ig-chip bad">{t('integ.state.problem', 'Needs attention')}</span>;
  if (s === 'pending') return <span className="ig-chip warn">{t('integ.state.pending', 'Waiting for the store')}</span>;
  if (s === 'setup') return <span className="ig-chip warn">{t('integ.state.setup', 'Finish the setup')}</span>;
  return null;
}

export default function IntegrationsHub() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { toasts, showToast } = useToast();
  const { user, tenant } = useContext(AuthContext);
  const [stores, setStores] = useState(null);
  const [providers, setProviders] = useState([]);
  const [sheetsEmail, setSheetsEmail] = useState(null);
  const [usage, setUsage] = useState(null);
  const [wa, setWa] = useState(null);
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const [connect, setConnect] = useState(null);
  const [request, setRequest] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [params, setParams] = useSearchParams();
  const zohoError = params.get('zoho_error');
  // Intuit's way back when QuickBooks did not finish (routes/quickbooks-callback.js ?qb_error=)
  const qbError = params.get('qb_error');

  const load = useCallback(async () => {
    const r = await api.get('/store-integrations').catch(() => null);
    if (r?.success) { setStores(r.data); setUsage(r.usage); setProviders(r.providers || []); setSheetsEmail(r.sheets_email || null); setLoadError(''); }
    else { setStores([]); setLoadError(t('integ.hub.load_failed', 'Your connected stores did not load. Try again.')); }
  }, [t]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.get('/whatsapp/status?refresh=0').then((r) => setWa(r?.success ? r.data : null)).catch(() => setWa(null));
  }, []);

  const name = (c) => (c.nameKey ? t(c.nameKey, c.name) : c.name);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return CATALOG.filter((c) => (cat === 'all' || c.cat === cat)
      && (!s || name(c).toLowerCase().includes(s) || t(c.descKey, c.desc).toLowerCase().includes(s)));
  }, [cat, q, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => Object.fromEntries(CATEGORIES.map((c) => [c, c === 'all' ? CATALOG.length : CATALOG.filter((x) => x.cat === c).length])), []);
  const full = usage && usage.limit != null && usage.used >= usage.limit;

  const openConnect = (provider) => {
    if (full && !ONE_PER_COMPANY.includes(provider)) { showToast(t('integ.err.plan_limit', 'Your plan has no free store integration. Upgrade or disconnect one.'), 'error'); return; }
    setConnect(provider);
  };

  const card = (c0) => {
    const c = { ...c0, kind: kindOf(c0, providers) };
    const mine = c.kind === 'store' ? (stores || []).filter((s) => s.provider === c.id) : [];
    const waOn = c.id === 'whatsapp' && wa?.connected;
    let chip = null;
    if (c.kind === 'store' && mine.length) {
      chip = stateChip(t, mine.some((s) => s.state === 'error') ? 'error' : mine.some((s) => s.state === 'active') ? 'active'
        : mine.every((s) => s.state === 'pending') ? 'pending' : mine.every((s) => s.state === 'setup') ? 'setup' : 'paused');
    }
    if (waOn) chip = stateChip(t, 'active');
    if (c.kind === 'soon') {
      chip = <span className="ig-chip muted">{c.contact ? t('integ.chip.contact', 'On request') : c.next ? t('integ.chip.next', 'Coming next') : t('integ.chip.soon', 'Coming soon')}</span>;
    }
    return (
      <article key={c.id} className="ig-card">
        <div className="ig-card-top">
          {c.logo ? <img className="ig-logo" src={c.logo} alt="" /> : c.icon === 'books' ? <BooksTile />
            : <span className="ig-logo ig-logo-icon" aria-hidden="true"><Page width={24} height={24} /></span>}
          {chip}
        </div>
        <div>
          <h3>{name(c)}</h3>
          <p>{t(c.descKey, c.desc)}</p>
        </div>
        {mine.length > 0 && (
          <div className="ig-stores">
            {mine.map((s) => (
              <Link key={s.id} to={`/integrations/${s.id}`} className="ig-store">
                <span style={{ minWidth: 0 }}><b dir="auto">{s.state === 'pending'
                  ? t('integ.salla.waiting_code', { code: s.link_code || '', defaultValue: 'Waiting for the store: {{code}}' })
                  : s.provider === 'sheets' ? (s.sheet?.tab || s.name)
                    : s.name || (s.provider === 'salla' ? t('integ.salla.store_id', { id: s.shop, defaultValue: 'Salla store {{id}}' }) : s.shop)}</b>
                  <small>{s.provider === 'zoho_books'
                    ? (s.state === 'setup' ? t('integ.state.setup', 'Finish the setup') : t('integ.books.hub_line', 'Invoices and payments go to Zoho Books'))
                    : s.provider === 'quickbooks'
                    ? (s.state === 'setup' ? t('integ.state.setup', 'Finish the setup') : t('integ.acc.hub_line', { app: 'QuickBooks', defaultValue: 'Invoices and payments go to {{app}}' }))
                    : s.client_name ? t('integ.hub.for_merchant', { name: s.client_name, defaultValue: 'For {{name}}' })
                    : t('integ.hub.today', { n: s.numbers?.today || 0, defaultValue: '{{n}} orders today' })}</small></span>
                <ArrowUpRight width={16} height={16} aria-hidden="true" />
              </Link>
            ))}
          </div>
        )}
        <div className="ig-card-foot">
          {c.kind === 'store' && ONE_PER_COMPANY.includes(c.id) && !mine.length && (
            <button type="button" className="ig-btn" onClick={() => openConnect(c.id)}><Plus width={16} height={16} />{t('integ.hub.connect', 'Connect')}</button>
          )}
          {c.kind === 'store' && !ONE_PER_COMPANY.includes(c.id) && (mine.length
            ? <button type="button" className="ig-btn small quiet" onClick={() => openConnect(c.id)}><Plus width={14} height={14} />
              {c.id === 'salla' ? t('integ.salla.another', 'Link another store') : t('integ.hub.another', 'Connect another')}</button>
            : <button type="button" className="ig-btn" onClick={() => openConnect(c.id)}><Plus width={16} height={16} />
              {c.id === 'salla' ? t('integ.salla.link', 'Link a store') : t('integ.hub.connect', 'Connect')}</button>)}
          {c.id === 'whatsapp' && (
            <>
              {waOn && wa?.display_phone && <small dir="ltr">{wa.display_phone}</small>}
              <Link className="ig-btn" to={c.to}>{waOn ? t('integ.hub.manage', 'Manage') : t('integ.hub.connect', 'Connect')}</Link>
            </>
          )}
          {c.kind === 'link' && c.id !== 'whatsapp' && <Link className="ig-btn" to={c.to}><ArrowUpRight width={16} height={16} />{t('integ.hub.open', 'Open')}</Link>}
          {c.kind === 'soon' && (
            <button type="button" className={`ig-btn${c.contact ? ' primary' : ''}`} onClick={() => setRequest(c.contact ? { name: c.name, contact: true } : c.name)}>
              {c.contact ? t('integ.hub.contact', 'Contact us') : t('integ.hub.request', 'Request')}</button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="page-container ig">
      <div className="ig-head">
        <div>
          <h1>{t('integ.hub.title', 'Integrations')}</h1>
          <p>{t('integ.hub.sub_all', 'Connect your stores, Google Sheets, Zoho Books and WhatsApp. Orders come in by themselves, and statuses, invoices and payments go out.')}</p>
          {usage && (
            <div className="ig-plan">
              {usage.limit == null
                ? t('integ.hub.plan_unlimited', { used: usage.used, defaultValue: 'Your plan: {{used}} store integrations, no limit' })
                : <>
                  <span className="ig-plan-bar" aria-hidden="true">{Array.from({ length: usage.limit }, (_, i) => <i key={i} className={i < usage.used ? 'on' : ''} />)}</span>
                  {t('integ.hub.plan', { used: usage.used, limit: usage.limit, defaultValue: 'Your plan: {{used}} of {{limit}} store integrations used' })}
                  {full && <Link to="/settings?tab=subscription">{t('integ.hub.see_plans', 'See plans')}</Link>}
                </>}
            </div>
          )}
        </div>
        <label className="ig-search">
          <Search width={16} height={16} aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('integ.hub.search', 'Search integrations')} aria-label={t('integ.hub.search', 'Search integrations')} />
        </label>
      </div>

      <div className="ig-tabs" role="tablist">
        {CATEGORIES.map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} className={`ig-tab${cat === c ? ' on' : ''}`} onClick={() => setCat(c)}>
            {catLabel(t, c)} <small>{counts[c]}</small>
          </button>
        ))}
      </div>

      {loadError && <p className="ig-error" role="alert">{loadError}</p>}
      {zohoError && (
        <div className="ig-banner" role="alert"><span><b>{t('integ.books.not_connected', 'Zoho Books is not connected.')}</b> {booksError(t, zohoError)}</span>
          <button type="button" className="ig-btn small" onClick={() => { params.delete('zoho_error'); setParams(params, { replace: true }); }}>{t('common.close', 'Close')}</button>
        </div>
      )}
      {qbError && (
        <div className="ig-banner" role="alert"><span><b>{t('integ.acc.not_connected', { app: 'QuickBooks', defaultValue: '{{app}} is not connected.' })}</b> {booksError(t, qbError, null, 'quickbooks')}</span>
          <button type="button" className="ig-btn small" onClick={() => { params.delete('qb_error'); setParams(params, { replace: true }); }}>{t('common.close', 'Close')}</button>
        </div>
      )}
      {shown.length ? <div className="ig-grid">{shown.map(card)}</div>
        : <p className="ig-empty">{t('integ.hub.none', 'Nothing matches. Ask us for it below.')}</p>}

      <div className="ig-request">
        <div>
          <b>{t('integ.hub.missing', 'Missing one?')}</b>
          <span>{t('integ.hub.missing_sub', 'Tell us what you use. Payments, SMS and ZATCA invoices are next.')}</span>
        </div>
        <button type="button" className="ig-btn" onClick={() => setRequest('')}><Plus width={16} height={16} />{t('integ.request.title', 'Request an integration')}</button>
      </div>

      {connect === 'salla' && (
        <SallaLinkDialog usage={usage} company={user?.tenant_name || tenant?.name || ''} onClose={() => { setConnect(null); load(); }}
          onDone={(row) => { setConnect(null); navigate(`/integrations/${row.id}`); }} />
      )}
      {connect === 'sheets' && (
        <SheetsConnectDialog email={sheetsEmail} usage={usage} onClose={() => setConnect(null)}
          onConnected={(row) => { setConnect(null); navigate(`/integrations/${row.id}`); }} />
      )}
      {(connect === 'zoho_books' || connect === 'quickbooks') && <BooksConnectDialog provider={connect} onClose={() => setConnect(null)} />}
      {connect && connect !== 'salla' && connect !== 'sheets' && connect !== 'zoho_books' && connect !== 'quickbooks' && (
        <ConnectStoreDialog provider={connect} usage={usage} onClose={() => setConnect(null)}
          onConnected={(row) => { setConnect(null); navigate(`/integrations/${row.id}`); }} />
      )}
      {request !== null && (
        <RequestDialog name={typeof request === 'object' ? request.name : request} contact={typeof request === 'object' && !!request.contact} onClose={() => setRequest(null)}
          onSent={() => { setRequest(null); showToast(t('integ.request.sent', 'Request sent. We reply in Support.')); }} />
      )}
      <Toast toasts={toasts} />
    </div>
  );
}
