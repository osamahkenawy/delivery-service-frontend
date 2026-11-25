/**
 * One connected store (release I1, Figma 07c `519:850`, 07d `519:1229`, Arabic 07e `521:1062`;
 * docs/integrations-2026-11/PLAN.md). Header with the state, Check now, Pause and Disconnect; the numbers; a banner when
 * the store stops answering (with Change key); tabs Activity (with Retry, and the settings in short beside it),
 * Waiting (store orders to accept or skip, and the ones the rules refused) and Settings.
 * Salla (I5): before the store links, the page shows the link code to send; a store that removed the app gets New code;
 * Salla has no key, and every status goes back to it. Zoho Books (ZB1) has its own page (components/integrations/BooksPage.jsx).
 */
import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { NavArrowRight, NavArrowLeft, Refresh, Clock, Download, SendDiagonal, CheckCircle, WarningTriangle, EditPencil, Xmark } from 'iconoir-react';
import api from '../lib/api';
import Toast, { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { isRtlLang } from '../lib/rtl';
import { usePickupPlaces } from '../components/warehouses/pickupPlaces';
import { providerOf } from '../components/integrations/catalog';
import { errorText, eventText } from '../components/integrations/integrationText';
import { stateChip } from './IntegrationsHub';
import { SallaCodeBox } from '../components/integrations/SallaLink';
import { SheetColumns } from '../components/integrations/SheetsConnect';
import BooksPage from '../components/integrations/BooksPage';
import { AuthContext } from '../context/AuthContext';
import '../components/integrations/Integrations.css';

const parseAt = (v) => (v ? new Date(String(v).includes('T') ? v : `${String(v).replace(' ', 'T')}Z`) : null);

function ago(t, v) {
  const d = parseAt(v);
  if (!d || Number.isNaN(d.getTime())) return '';
  const m = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  if (m < 1) return t('integ.time.now', 'just now');
  if (m < 60) return t('integ.time.min', { n: m, defaultValue: '{{n}} min ago' });
  const h = Math.round(m / 60);
  if (h < 24) return t('integ.time.hour', { n: h, defaultValue: '{{n}} h ago' });
  return t('integ.time.day', { n: Math.round(h / 24), defaultValue: '{{n}} days ago' });
}

const TONE_ICON = { in: Download, out: SendDiagonal, ok: CheckCircle, wait: Clock, bad: WarningTriangle, muted: EditPencil };

function SettingsTab({ integ, onSaved }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState(integ.mode);
  const [place, setPlace] = useState(integ.pickup_warehouse_id ? String(integ.pickup_warehouse_id) : '');
  const [statuses, setStatuses] = useState(integ.statuses || ['processing']);
  const [sb, setSb] = useState(integ.status_back);
  const [token, setToken] = useState('');
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const places = usePickupPlaces(!integ.client_id);
  const shopify = integ.provider === 'shopify';
  const salla = integ.provider === 'salla';
  const sheets = integ.provider === 'sheets';
  const [cols, setCols] = useState(integ.sheet?.columns || {});
  const [lang, setLang] = useState(integ.sheet?.lang || 'en');
  const [sheetRead, setSheetRead] = useState(null);
  useEffect(() => {
    if (!sheets) return;
    api.post('/store-integrations/sheets/check', { url: integ.sheet?.link, tab: integ.sheet?.tab }).then((r) => setSheetRead(r?.success ? r.data : { error: r?.code })).catch(() => setSheetRead({ error: 'NETWORK' }));
  }, [sheets, integ.sheet?.link, integ.sheet?.tab]);
  const save = async () => {
    setBusy(true); setError('');
    const body = { mode, ...(salla || sheets ? {} : { status_back: sb }), ...(integ.client_id ? {} : { pickup_warehouse_id: place ? Number(place) : null }),
      ...(shopify || salla || sheets ? {} : { statuses }), ...(sheets ? { lang, ...(sheetRead?.headers ? { columns: cols } : {}) } : {}) };
    if (shopify && token.trim()) body.token = token.trim();
    if (!shopify && !salla && !sheets && key.trim() && secret.trim()) { body.key = key.trim(); body.secret = secret.trim(); }
    const r = await api.put(`/store-integrations/${integ.id}`, body).catch(() => null);
    setBusy(false);
    if (!r?.success) { setError(errorText(t, r?.code, r?.message)); return; }
    setToken(''); setKey(''); setSecret('');
    onSaved(r.data);
  };
  const sw = (k) => (
    <button type="button" role="switch" aria-checked={!!sb[k]} className={`ig-switch${sb[k] ? ' on' : ''}`} onClick={() => setSb((v) => ({ ...v, [k]: !v[k] }))}><i /></button>
  );
  const toggleStatus = (s) => setStatuses((prev) => (prev.includes(s) ? (prev.length > 1 ? prev.filter((x) => x !== s) : prev) : [...prev, s]));
  return (
    <div className="ig-panel"><div className="ig-settings">
      <h3>{t('integ.set.orders', 'Orders')}</h3>
      <div className="ig-kv"><small>{t('integ.connect.belongs', 'Orders belong to')}</small>
        <b dir="auto">{integ.client_name ? t('integ.set.merchant', { name: integ.client_name, defaultValue: '{{name}} (merchant)' }) : t('integ.connect.our_company', 'Our company')}</b></div>
      {!integ.client_id && (
        <div className="ig-field">
          <label htmlFor="ig-set-place">{t('integ.connect.send_from', 'Send from')}</label>
          <div className="ig-input"><select id="ig-set-place" value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">{t('integ.connect.main_address', 'Your main address')}</option>
            {(places?.places || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></div>
        </div>
      )}
      <div className="ig-field">
        <span className="ig-label">{t('integ.connect.new_orders', 'New orders')}</span>
        <div className="ig-seg" role="radiogroup" style={{ maxWidth: 420 }}>
          <button type="button" role="radio" aria-checked={mode === 'auto'} className={mode === 'auto' ? 'on' : ''} onClick={() => setMode('auto')}>{t('integ.connect.auto', 'Create automatically')}</button>
          <button type="button" role="radio" aria-checked={mode === 'review'} className={mode === 'review' ? 'on' : ''} onClick={() => setMode('review')}>{t('integ.connect.review', 'Wait for my review')}</button>
        </div>
      </div>
      {sheets && (
        <>
          <div className="ig-field">
            <span className="ig-label">{t('integ.sheets.lang', 'Status words in the sheet')}</span>
            <div className="ig-seg" role="radiogroup" style={{ maxWidth: 300 }}>
              <button type="button" role="radio" aria-checked={lang === 'en'} className={lang === 'en' ? 'on' : ''} onClick={() => setLang('en')}>English</button>
              <button type="button" role="radio" aria-checked={lang === 'ar'} className={lang === 'ar' ? 'on' : ''} onClick={() => setLang('ar')}>العربية</button>
            </div>
          </div>
          <h3>{t('integ.sheets.columns', 'Columns')}</h3>
          {!sheetRead ? <p className="ig-note">{t('common.loading', 'Loading…')}</p>
            : sheetRead.error ? <p className="ig-error">{errorText(t, sheetRead.error)}</p>
              : <SheetColumns headers={sheetRead.headers} sample={sheetRead.sample} value={cols} onChange={setCols} />}
        </>
      )}
      {!shopify && !salla && !sheets && (
        <div className="ig-field">
          <span className="ig-label">{t('integ.connect.which', 'Which orders come in')}</span>
          <div className="ig-chips">
            {[['processing', t('integ.wc.processing', 'Processing')], ['on-hold', t('integ.wc.on_hold', 'On hold')]].map(([s, l]) => (
              <button key={s} type="button" aria-pressed={statuses.includes(s)} className={statuses.includes(s) ? 'on' : ''} onClick={() => toggleStatus(s)}>{l}</button>
            ))}
          </div>
        </div>
      )}
      <h3>{t('integ.set.back', 'Status back to the store')}</h3>
      {sheets ? (
        <p className="ig-note">{t('integ.sheets.back_all', 'Traseallo writes the order number, every status and the tracking link in the last 3 columns of the sheet: Traseallo order, Traseallo status, Tracking link.')}</p>
      ) : salla ? (
        <p className="ig-note">{t('integ.salla.back_all', 'Every status goes back to Salla: our order number and tracking link first, then picked up, on the way, out for delivery, delivered, not delivered or returning. The merchant and the customer follow the shipment in Salla.')}</p>
      ) : <>
      <div className="ig-switch-row"><span>{t('integ.set.back_picked', 'Picked up: send the tracking link')}</span>{sw('picked_up')}</div>
      <div className="ig-switch-row"><span>{shopify ? t('integ.set.back_delivered_sh', 'Delivered: mark it delivered in Shopify') : t('integ.set.back_delivered_wc', 'Delivered: mark the order Completed')}</span>{sw('delivered')}</div>
      {!shopify && <div className="ig-switch-row"><span>{t('integ.set.back_problems', 'Not delivered or returning: add a note')}</span>{sw('problems')}</div>}
      <div className="ig-switch-row"><span>{shopify ? t('integ.set.notify_sh', 'Let Shopify email the customer too') : t('integ.set.notify_wc', 'Show the tracking note to the customer')}
        <small>{t('integ.set.notify_hint', 'Off by default: your WhatsApp messages tell the customer.')}</small></span>{sw('notify_customer')}</div>
      </>}
      {!salla && !sheets && <h3>{t('integ.set.key', 'Change the key')}</h3>}
      {salla || sheets ? null : shopify ? (
        <div className="ig-field"><label htmlFor="ig-set-token">{t('integ.connect.token', 'Admin API access token')}</label>
          <div className="ig-input"><input id="ig-set-token" className="ig-ltr" dir="ltr" type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off"
            placeholder={integ.key_hint ? t('integ.set.ends', { hint: integ.key_hint, defaultValue: 'Saved, ends in {{hint}}' }) : ''} /></div></div>
      ) : (
        <div className="ig-row2">
          <div className="ig-field"><label htmlFor="ig-set-key">{t('integ.connect.ck', 'Consumer key')}</label>
            <div className="ig-input"><input id="ig-set-key" className="ig-ltr" dir="ltr" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off"
              placeholder={integ.key_hint ? t('integ.set.ends', { hint: integ.key_hint, defaultValue: 'Saved, ends in {{hint}}' }) : ''} /></div></div>
          <div className="ig-field"><label htmlFor="ig-set-secret">{t('integ.connect.cs', 'Consumer secret')}</label>
            <div className="ig-input"><input id="ig-set-secret" className="ig-ltr" dir="ltr" type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" /></div></div>
        </div>
      )}
      {error && <p className="ig-error" role="alert">{error}</p>}
      <div className="ig-dlg-foot"><button type="button" className="ig-btn primary" onClick={save} disabled={busy}>{busy ? t('integ.set.saving', 'Saving…') : t('common.save', 'Save')}</button></div>
    </div></div>
  );
}

export default function IntegrationPage() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const rtl = isRtlLang(i18n.language);
  const { toasts, showToast } = useToast();
  const { confirm, confirmDialog } = useConfirm();
  const { user, tenant } = useContext(AuthContext);
  const [integ, setInteg] = useState(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState('activity');
  const [events, setEvents] = useState(null);
  const [moreEvents, setMoreEvents] = useState(false);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [waiting, setWaiting] = useState(null);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const r = await api.get(`/store-integrations/${id}`).catch(() => null);
    if (r?.success) setInteg(r.data); else setMissing(true);
  }, [id]);
  const loadEvents = useCallback(async (before = null) => {
    const r = await api.get(`/store-integrations/${id}/events`, { params: { before, problems: problemsOnly ? 1 : undefined } }).catch(() => null);
    const rows = r?.success ? r.data : [];
    setEvents((prev) => (before ? [...(prev || []), ...rows] : rows));
    setMoreEvents(rows.length === 50);
  }, [id, problemsOnly]);
  const loadWaiting = useCallback(async () => {
    const r = await api.get(`/store-integrations/${id}/waiting`).catch(() => null);
    setWaiting(r?.success ? r.data : []);
  }, [id]);
  useEffect(() => { load(); loadWaiting(); }, [load, loadWaiting]);
  useEffect(() => { loadEvents(); }, [loadEvents]);

  const refreshAll = () => { load(); loadEvents(); loadWaiting(); };
  const act = async (key, fn, okText) => {
    setBusy(key);
    const r = await fn().catch(() => null);
    setBusy('');
    if (!r?.success) { showToast(errorText(t, r?.code, r?.message), 'error'); refreshAll(); return null; }
    if (okText) showToast(okText);
    refreshAll();
    return r;
  };

  const checkNow = () => act('check', () => api.post(`/store-integrations/${id}/check-now`), null).then((r) => {
    if (r?.data) showToast(t('integ.page.checked', { a: r.data.created || 0, b: r.data.waiting || 0, defaultValue: 'Checked: {{a}} new, {{b}} waiting' }));
  });
  const pauseOrResume = () => act('pause', () => api.post(`/store-integrations/${id}/${integ.state === 'paused' ? 'resume' : 'pause'}`),
    integ.state === 'paused' ? t('integ.page.resumed', 'New orders are on again') : t('integ.page.paused', 'New orders are paused'));
  const disconnect = async () => {
    const ok = await confirm({
      title: t('integ.page.disc_title', 'Disconnect this store?'),
      message: t('integ.page.disc_msg', 'New orders stop coming in and nothing goes back to the store. Orders already made stay, and so does the activity.'),
      confirmLabel: t('integ.page.disconnect', 'Disconnect'), tone: 'danger',
    });
    if (!ok) return;
    const r = await act('disc', () => api.delete(`/store-integrations/${id}`), t('integ.page.disconnected', 'Disconnected'));
    if (r) navigate('/integrations');
  };

  const newCode = async () => {
    if (integ.state === 'pending') {
      const ok = await confirm({
        title: t('integ.salla.new_title', 'Make a new code?'),
        message: t('integ.salla.new_msg', 'The code you sent stops working. Send the new one to the merchant.'),
        confirmLabel: t('integ.salla.new_code', 'New code'),
      });
      if (!ok) return;
    }
    await act('code', () => api.post(`/store-integrations/${id}/salla-code`), t('integ.salla.new_done', 'New code ready'));
  };

  const meta = providerOf(integ?.provider);
  const days = useMemo(() => {
    const out = [];
    const fmtDay = (d) => {
      const today = new Date(); const y = new Date(Date.now() - 86400000);
      if (d.toDateString() === today.toDateString()) return t('integ.time.today', 'Today');
      if (d.toDateString() === y.toDateString()) return t('integ.time.yesterday', 'Yesterday');
      return d.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' });
    };
    for (const e of events || []) {
      const d = parseAt(e.created_at);
      const label = d ? fmtDay(d) : '';
      if (!out.length || out[out.length - 1].label !== label) out.push({ label, items: [] });
      out[out.length - 1].items.push({ ...e, at: d });
    }
    return out;
  }, [events, t, i18n.language]);

  if (missing) return (
    <div className="page-container ig"><p className="ig-empty">{t('integ.page.missing', 'This integration is not here any more.')} <Link to="/integrations">{t('integ.hub.title', 'Integrations')}</Link></p></div>
  );
  if (!integ) return <div className="page-container ig"><p className="ig-empty">{t('common.loading', 'Loading…')}</p></div>;
  // Zoho Books (ZB1) and QuickBooks (QB1) are accounting, not stores: their own page
  if (integ.provider === 'zoho_books' || integ.provider === 'quickbooks') return <BooksPage integ={integ} reload={load} />;

  const n = integ.numbers || {};
  const salla = integ.provider === 'salla';
  const pending = integ.state === 'pending';
  const sallaLost = salla && integ.state === 'error' && ['UNINSTALLED', 'AUTH'].includes(integ.last_error_code);
  const sheets = integ.provider === 'sheets';
  const storeLine = salla
    ? (integ.shop ? t('integ.salla.store_id', { id: integ.shop, defaultValue: 'Salla store {{id}}' }) : '')
    : sheets ? '' : integ.shop.replace(/^https:\/\//, '');
  const Arrow = rtl ? NavArrowLeft : NavArrowRight;
  const waitingCount = (waiting || []).filter((w) => w.state === 'waiting').length;
  const failedCount = (waiting || []).filter((w) => w.state === 'failed').length;
  const fmtTime = (d) => (d ? d.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }) : '');

  return (
    <div className="page-container ig">
      <nav className="ig-crumbs" aria-label={t('integ.hub.title', 'Integrations')}>
        <Link to="/integrations">{t('integ.hub.title', 'Integrations')}</Link><Arrow width={14} height={14} aria-hidden="true" /><span>{meta?.name}</span>
      </nav>
      <div className="ig-store-head">
        <img className="ig-logo" src={meta?.logo} alt="" />
        <div style={{ minWidth: 0 }}>
          <h1 dir="auto">{integ.name || (pending ? t('integ.salla.pending_title', 'Salla store, waiting to link') : storeLine || integ.shop)}</h1>
          <div className="ig-store-meta">
            {stateChip(t, integ.state)}
            {integ.last_check_at && !pending && <span>{t('integ.page.checked_ago', { when: ago(t, integ.last_check_at), defaultValue: 'Checked {{when}}' })}</span>}
            {storeLine && <span dir="auto">{storeLine}</span>}
            {sheets && integ.sheet?.link && <a href={integ.sheet.link} target="_blank" rel="noopener noreferrer">{t('integ.sheets.open', 'Open the sheet')}</a>}
          </div>
        </div>
        <div className="ig-store-actions">
          {!pending && <button type="button" className="ig-btn" onClick={checkNow} disabled={!!busy || integ.state === 'paused'}><Refresh width={16} height={16} />{busy === 'check' ? t('integ.page.checking', 'Checking…') : t('integ.page.check_now', 'Check now')}</button>}
          {!pending && <button type="button" className="ig-btn" onClick={pauseOrResume} disabled={!!busy}>{integ.state === 'paused' ? t('integ.page.resume', 'Turn on') : t('integ.page.pause', 'Pause')}</button>}
          <button type="button" className="ig-btn quiet danger" onClick={disconnect} disabled={!!busy}>{t('integ.page.disconnect', 'Disconnect')}</button>
        </div>
      </div>

      {integ.state === 'error' && (
        <div className="ig-banner" role="alert"><WarningTriangle width={18} height={18} />
          <span><b>{salla ? t('integ.salla.problem', 'Salla stopped answering for this store.') : sheets ? t('integ.sheets.problem', 'Traseallo cannot read the sheet.') : t('integ.page.problem', 'The store stopped answering.')}</b> {errorText(t, integ.last_error_code, integ.last_error)}</span>
          {sallaLost
            ? <button type="button" className="ig-btn small" onClick={newCode} disabled={!!busy}>{t('integ.salla.new_code', 'New code')}</button>
            : sheets ? <button type="button" className="ig-btn small" onClick={checkNow} disabled={!!busy}>{t('integ.page.check_now', 'Check now')}</button>
              : !salla && <button type="button" className="ig-btn small" onClick={() => setTab('settings')}>{t('integ.page.change_key', 'Change key')}</button>}
        </div>
      )}
      {pending && (
        <section className="ig-panel ig-salla-wait">
          <div className="ig-panel-head">
            <h2>{t('integ.salla.wait_title', 'Waiting for the merchant to install Traseallo in Salla')}</h2>
            <button type="button" className="ig-btn small quiet" onClick={newCode} disabled={!!busy}>{t('integ.salla.new_code', 'New code')}</button>
          </div>
          <p className="ig-note">{integ.client_name
            ? t('integ.salla.wait_for', { name: integ.client_name, defaultValue: 'Send this code to {{name}}. The store links once they install the app and type it.' })
            : t('integ.salla.wait_own', 'Install Traseallo in your own Salla store and type this code. The store links by itself.')}</p>
          {integ.link_code && <SallaCodeBox code={integ.link_code} company={user?.tenant_name || tenant?.name || ''} />}
        </section>
      )}
      {integ.state === 'paused' && (
        <div className="ig-banner" style={{ background: '#fff7e6', color: '#b45309' }}><Clock width={18} height={18} />
          <span>{t('integ.page.paused_note', 'New orders are paused. Orders already made still send their status to the store.')}</span>
        </div>
      )}

      <div className="ig-stats">
        <div className="ig-stat"><small>{t('integ.page.today', 'Orders today')}</small><b>{n.today || 0}</b></div>
        <div className="ig-stat"><small>{t('integ.page.week', 'This week')}</small><b>{n.week || 0}</b></div>
        <div className="ig-stat"><small>{t('integ.page.waiting', 'Waiting for review')}</small><b className={n.waiting ? 'warn' : ''}>{n.waiting || 0}</b></div>
        <div className="ig-stat"><small>{t('integ.page.problems', 'Could not be made')}</small><b className={n.failed ? 'bad' : 'ok'}>{n.failed ? n.failed : t('integ.page.none', 'None')}</b></div>
      </div>

      <div className="ig-tabs" role="tablist">
        {[['activity', t('integ.page.tab_activity', 'Activity')], ['waiting', t('integ.page.tab_waiting', 'Waiting'), waitingCount + failedCount], ['settings', t('integ.page.tab_settings', 'Settings')]].map(([k, l, c]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={`ig-tab${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>
            {l}{c ? <small>{c}</small> : null}
          </button>
        ))}
      </div>

      {tab === 'activity' && (
        <div className="ig-cols">
          <section className="ig-panel">
            <div className="ig-panel-head">
              <h2>{t('integ.page.tab_activity', 'Activity')}</h2><span>{t('integ.page.last_day', 'Last 24 hours, newest first')}</span>
              <div className="ig-chips">
                <button type="button" aria-pressed={!problemsOnly} className={!problemsOnly ? 'on' : ''} onClick={() => setProblemsOnly(false)}>{t('integ.page.all_events', 'All events')}</button>
                <button type="button" aria-pressed={problemsOnly} className={problemsOnly ? 'on' : ''} onClick={() => setProblemsOnly(true)}>{t('integ.page.problems_only', 'Problems')}</button>
              </div>
            </div>
            {events === null ? <p className="ig-empty">{t('common.loading', 'Loading…')}</p>
              : !events.length ? <p className="ig-empty">{sheets ? t('integ.sheets.no_events', 'Nothing yet. New rows in the sheet show here within 2 minutes.') : salla ? t('integ.salla.no_events', 'Nothing yet. Shipments the merchant creates with Traseallo show here at once.') : t('integ.page.no_events', 'Nothing yet. New store orders show here within 2 minutes.')}</p>
                : days.map((day) => (
                  <div key={day.label}>
                    <div className="ig-day">{day.label}</div>
                    {day.items.map((e) => {
                      const w = eventText(t, e);
                      const Icon = TONE_ICON[w.tone] || EditPencil;
                      return (
                        <div key={e.id} className={`ig-ev tone-${w.tone}`}>
                          <time dateTime={e.at?.toISOString()}>{fmtTime(e.at)}</time>
                          <span className="ig-ev-icon" aria-hidden="true"><Icon width={15} height={15} /></span>
                          <p dir="auto">{w.text}</p>
                          {e.can_retry && <button type="button" className="ig-btn small" disabled={!!busy}
                            onClick={() => act(`retry${e.id}`, () => api.post(`/store-integrations/${id}/events/${e.id}/retry`), t('integ.page.retried', 'Done'))}>{t('integ.page.retry', 'Retry')}</button>}
                          {!e.can_retry && e.order_id && e.order_number && e.kind !== 'store_cancelled' && <Link to={`/orders/${e.order_id}`}>{t('integ.page.open_order', 'Open order')}</Link>}
                          {e.kind === 'order_waiting' && <button type="button" className="ig-btn small quiet" onClick={() => setTab('waiting')}>{t('integ.page.review', 'Review')}</button>}
                        </div>
                      );
                    })}
                  </div>
                ))}
            {moreEvents && <div className="ig-more"><button type="button" className="ig-btn quiet" onClick={() => loadEvents(events[events.length - 1]?.id)}>{t('integ.page.older', 'Show older activity')}</button></div>}
          </section>
          <aside className="ig-side">
            <div className="ig-panel">
              <h3>{t('integ.page.in_short', 'Settings in short')}</h3>
              <div className="ig-kv"><small>{t('integ.connect.belongs', 'Orders belong to')}</small><b dir="auto">{integ.client_name ? t('integ.set.merchant', { name: integ.client_name, defaultValue: '{{name}} (merchant)' }) : t('integ.connect.our_company', 'Our company')}</b></div>
              {!integ.client_id && <div className="ig-kv"><small>{t('integ.connect.send_from', 'Send from')}</small><b dir="auto">{integ.pickup_name || t('integ.connect.main_address', 'Your main address')}</b></div>}
              <div className="ig-kv"><small>{t('integ.connect.new_orders', 'New orders')}</small><b>{integ.mode === 'review' ? t('integ.connect.review', 'Wait for my review') : t('integ.connect.auto', 'Create automatically')}</b></div>
              <div className="ig-kv"><small>{t('integ.set.back', 'Status back to the store')}</small><b>{salla || sheets ? t('integ.salla.back_short', 'Every status') : [integ.status_back?.picked_up && t('integ.step.picked_up', 'picked up'), integ.status_back?.delivered && t('integ.step.delivered', 'delivered')].filter(Boolean).join(', ') || t('integ.set.off', 'Off')}</b></div>
              <button type="button" className="ig-btn" style={{ width: '100%' }} onClick={() => setTab('settings')}>{t('integ.page.change_settings', 'Change settings')}</button>
            </div>
            <div className="ig-panel">
              <h3>{t('integ.page.store', 'Store')}</h3>
              {sheets ? <>
                <div className="ig-kv"><small>{t('integ.sheets.sheet', 'Sheet')}</small><b dir="auto">{integ.sheet?.title || integ.name}</b></div>
                <div className="ig-kv"><small>{t('integ.sheets.tab', 'Tab')}</small><b dir="auto">{integ.sheet?.tab}</b></div>
                <div className="ig-kv"><small>{t('integ.sheets.lang', 'Status words in the sheet')}</small><b>{integ.sheet?.lang === 'ar' ? 'العربية' : 'English'}</b></div>
                {integ.sheet?.link && <a className="ig-btn" style={{ width: '100%', justifyContent: 'center' }} href={integ.sheet.link} target="_blank" rel="noopener noreferrer">{t('integ.sheets.open', 'Open the sheet')}</a>}
              </> : salla ? <>
                <div className="ig-kv"><small>{t('integ.salla.store', 'Salla store')}</small><b dir="ltr">{integ.shop || '…'}</b></div>
                {integ.link_code && <div className="ig-kv"><small>{t('integ.salla.code_label', 'Link code for the merchant')}</small><b dir="ltr">{integ.link_code}</b></div>}
              </> : <>
                <div className="ig-kv"><small>{t('integ.connect.address', 'Store address')}</small><b dir="ltr">{integ.shop.replace(/^https:\/\//, '')}</b></div>
                <div className="ig-kv"><small>{integ.provider === 'shopify' ? t('integ.connect.token', 'Admin API access token') : t('integ.connect.ck', 'Consumer key')}</small>
                  <b>{integ.key_hint ? t('integ.set.ends', { hint: integ.key_hint, defaultValue: 'Saved, ends in {{hint}}' }) : '…'}</b></div>
              </>}
              <div className="ig-kv"><small>{t('integ.page.connected_on', 'Connected')}</small><b>{parseAt(integ.created_at)?.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })}</b></div>
            </div>
          </aside>
        </div>
      )}

      {tab === 'waiting' && (
        <section className="ig-panel">
          {waitingCount > 1 && (
            <div className="ig-bulk"><span>{t('integ.page.waiting_n', { n: waitingCount, defaultValue: '{{n}} store orders wait for your review' })}</span>
              <button type="button" className="ig-btn primary small" disabled={!!busy}
                onClick={() => act('all', () => api.post(`/store-integrations/${id}/waiting/accept-all`), null).then((r) => r && showToast(t('integ.page.accepted_n', { n: r.data?.created || 0, defaultValue: '{{n}} orders made' })))}>
                {t('integ.page.accept_all', { n: waitingCount, defaultValue: 'Accept all {{n}}' })}</button></div>
          )}
          {waiting === null ? <p className="ig-empty">{t('common.loading', 'Loading…')}</p>
            : !waiting.length ? <p className="ig-empty">{integ.mode === 'review' ? t('integ.page.no_waiting', 'Nothing waiting. New store orders show here for your review.') : t('integ.page.no_waiting_auto', 'Nothing waiting. New store orders are made automatically.')}</p>
              : (
                <table className="ig-table">
                  <thead><tr>
                    <th>{t('integ.page.col_order', 'Store order')}</th><th>{t('integ.page.col_customer', 'Customer')}</th><th>{t('integ.page.col_area', 'Area')}</th>
                    <th>{t('integ.page.col_cash', 'Cash to collect')}</th><th>{t('integ.page.col_items', 'Items')}</th><th><span className="sr-only">{t('common.actions', 'Actions')}</span></th>
                  </tr></thead>
                  <tbody>
                    {waiting.map((w) => (
                      <tr key={w.id}>
                        <td className="num" dir="ltr">{w.external_number}{w.state === 'failed' && <span className="ig-fail" dir="auto">{errorText(t, w.error_code, w.error)}</span>}</td>
                        <td dir="auto">{w.summary?.name}</td>
                        <td dir="auto">{w.summary?.area || '…'}</td>
                        <td className="num">{Number(w.summary?.cod) > 0 ? `${w.summary?.currency || ''} ${Number(w.summary.cod).toFixed(2)}`.trim() : t('integ.page.paid', 'Paid')}</td>
                        <td>{w.summary?.items || 0}</td>
                        <td className="ig-acts-cell"><div className="ig-acts">
                          <button type="button" className="ig-btn primary small" disabled={!!busy}
                            onClick={() => act(`a${w.id}`, () => api.post(`/store-integrations/${id}/waiting/${w.id}/accept`), t('integ.page.accepted', 'Order made'))}>
                            {w.state === 'failed' ? t('integ.page.try_again', 'Try again') : t('integ.page.accept', 'Accept')}</button>
                          <button type="button" className="ig-btn small" disabled={!!busy}
                            onClick={() => act(`s${w.id}`, () => api.post(`/store-integrations/${id}/waiting/${w.id}/skip`), t('integ.page.skipped', 'Skipped'))}>
                            <Xmark width={14} height={14} />{t('integ.page.skip', 'Skip')}</button>
                        </div></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
        </section>
      )}

      {tab === 'settings' && <SettingsTab key={integ.id} integ={integ} onSaved={() => { showToast(t('integ.set.saved', 'Saved')); load(); loadEvents(); }} />}

      {confirmDialog}
      <Toast toasts={toasts} />
    </div>
  );
}
