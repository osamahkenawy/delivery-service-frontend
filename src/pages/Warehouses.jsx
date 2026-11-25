/*
 * Logistics › Warehouses: the company's warehouses and what each is for. A hub ("Parcels wait here
 * between pickup and delivery") is where the team puts an order In Transit (Orders asks which once
 * there is one) and Out for Delivery takes it out: the page shows what each hub holds now and what
 * came in, went out for delivery and was delivered in a period, and its shipments (with a CSV).
 * A pickup place ("Orders leave from here") is offered as the sender when the company sends an
 * order itself; it needs a pin. The main address (Settings) is shown first, locked.
 * Server: routes/warehouses.js, lib/warehouses.js.
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Building, Plus, EditPencil, Download, Xmark, Package, DeliveryTruck, CheckCircle, ArrowRight, Lock, MapPin, NavArrowDown } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import { fmtServerDateTime, getDisplayTimeZone } from '../lib/dates';
import { fmtCurrency } from '../utils/currency';
import useModalA11y from '../hooks/useModalA11y';
import { reloadWarehouses } from '../components/warehouses/WarehousePicker';
import { usePickupPlaces, reloadPickupPlaces } from '../components/warehouses/pickupPlaces';
import PlacePicker from '../components/places/PlacePicker';
import { validGPS } from '../components/livemap/geo';
import './Warehouses.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const PRESETS = ['today', 'week', 'month', 'last_month', 'custom'];
const VIEWS = ['now', 'received', 'sent_out'];
// A new warehouse is a hub, not a pickup place (as the server does)
const EMPTY_FORM = { name: '', code: '', city: '', area: '', address: '', phone: '', notes: '', lat: null, lng: null, is_active: true, is_hub: true, is_pickup: false };
const round7 = (v) => Math.round(Number(v) * 1e7) / 1e7;
// Hub: rows from before the uses existed are hubs
const isHub = (w) => w.is_hub !== false;

/* Address parts joined with ", ", a part already in it only once (an address line often holds the area) */
function joinParts(parts) {
  const out = [];
  for (const part of parts) {
    const v = String(part || '').trim();
    const seen = out.join(', ').toLowerCase().split(',').map(x => x.trim());
    if (v && !seen.includes(v.toLowerCase())) out.push(v);
  }
  return out.join(', ');
}

/* Days are the company's: "today" is today where the company is */
function todayIn(tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}
const utcDay = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
function presetRange(preset, tz) {
  const today = todayIn(tz);
  const [y, m, d] = today.split('-').map(Number);
  if (preset === 'today') return { from: today, to: today };
  if (preset === 'week') {
    const back = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // weeks start on Monday
    return { from: utcDay(y, m, d - back), to: today };
  }
  if (preset === 'last_month') return { from: utcDay(y, m - 1, 1), to: utcDay(y, m, 0) };
  return { from: utcDay(y, m, 1), to: today };
}

async function download(path) {
  const token = localStorage.getItem('crm_token');
  const res = await fetch(`${API_URL}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok || !(res.headers.get('content-type') || '').includes('text/csv')) return false;
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'warehouse.csv';
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

export default function Warehouses() {
  const { t, i18n } = useTranslation();
  const { user, tenant } = useContext(AuthContext);
  const isAdmin = user?.role === 'admin';
  const tz = getDisplayTimeZone?.() || tenant?.timezone || 'Asia/Dubai';
  const lang = i18n.language;

  const [preset, setPreset] = useState('today');
  const [range, setRange] = useState(() => presetRange('today', tz));
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(null);        // the warehouse whose shipments are shown
  const [form, setForm] = useState(null);        // { id?, ...fields } while adding / editing
  const main = usePickupPlaces()?.main || null;  // the company address (Settings): the locked first row

  const money = (v) => fmtCurrency(v || 0, report?.company?.currency || tenant?.currency || 'AED');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    const r = await api.get('/warehouses/report', { params: { from: range.from, to: range.to } }).catch(() => null);
    if (r?.success) setReport(r.data);
    else setError(r?.code === 'BAD_PERIOD' ? t('warehouses.bad_period', 'Choose a valid period.') : t('warehouses.load_failed', 'Couldn’t load the warehouses. Please try again.'));
    setLoading(false);
  }, [range.from, range.to, t]);
  useEffect(() => { load(); }, [load]);

  const choosePreset = (p) => {
    setPreset(p);
    if (p !== 'custom') setRange(presetRange(p, tz));
  };

  const list = report?.warehouses || [];
  const totals = report?.totals || { now_count: 0, now_cod: 0, received: 0, sent_out: 0, delivered: 0 };
  // Shipments are a hub's (a warehouse that stopped being one closes them)
  const opened = useMemo(() => list.find(w => w.id === open && isHub(w)) || null, [list, open]);

  const saved = () => { setForm(null); reloadWarehouses(); reloadPickupPlaces(); load(); };

  return (
    <div className="wh-page">
      <div className="module-hero">
        <div className="module-hero-left">
          <div className="module-hero-icon"><Building width={26} height={26} /></div>
          <div>
            <h1 className="module-hero-title">{t('warehouses.title', 'Warehouses')}</h1>
            <p className="module-hero-sub">{t('warehouses.subtitle', 'The places your orders leave from, and the hubs where shipments wait between pickup and delivery. Put an order In Transit at a hub, then send it Out for Delivery.')}</p>
          </div>
        </div>
        {isAdmin && (
          <button type="button" className="wh-btn wh-btn-primary" onClick={() => setForm({ ...EMPTY_FORM })}>
            <Plus width={16} height={16} aria-hidden="true" /> {t('warehouses.add', 'Add warehouse')}
          </button>
        )}
      </div>

      <div className="wh-toolbar">
        <div className="wh-presets" role="group" aria-label={t('warehouses.period', 'Period')}>
          {PRESETS.map(p => (
            <button key={p} type="button" aria-pressed={preset === p} className={`wh-chip${preset === p ? ' is-on' : ''}`} onClick={() => choosePreset(p)}>
              {t(`warehouses.preset.${p}`, { today: 'Today', week: 'This week', month: 'This month', last_month: 'Last month', custom: 'Choose dates' }[p])}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="wh-dates">
            <label>{t('warehouses.from', 'From')}<input type="date" value={range.from} max={range.to} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
            <label>{t('warehouses.to', 'To')}<input type="date" value={range.to} min={range.from} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label>
          </div>
        )}
      </div>

      {error && <div className="wh-alert" role="alert">{error}</div>}

      <div className="wh-tiles">
        <Tile icon={Building} tone="sky" label={t('warehouses.tile.now', 'In your warehouses now')} value={totals.now_count}
          sub={totals.now_cod ? t('warehouses.tile.now_cod', '{{amount}} cash on delivery', { amount: money(totals.now_cod) }) : null} />
        <Tile icon={Package} tone="violet" label={t('warehouses.tile.received', 'Came in')} value={totals.received} sub={t('warehouses.tile.in_period', 'in this period')} />
        <Tile icon={DeliveryTruck} tone="orange" label={t('warehouses.tile.sent_out', 'Out for delivery')} value={totals.sent_out} sub={t('warehouses.tile.in_period', 'in this period')} />
        <Tile icon={CheckCircle} tone="green" label={t('warehouses.tile.delivered', 'Delivered')} value={totals.delivered} sub={t('warehouses.tile.delivered_sub', 'after being in a warehouse')} />
      </div>

      {loading && !report ? (
        <div className="wh-card wh-empty">{t('common.loading', 'Loading…')}</div>
      ) : (
        <div className="wh-card">
          {(main || list.length > 0) && (
            <table className="wh-table">
              <thead>
                <tr>
                  <th scope="col">{t('warehouses.col.warehouse', 'Warehouse')}</th>
                  <th scope="col" className="num">{t('warehouses.col.now', 'In it now')}</th>
                  <th scope="col" className="num">{t('warehouses.col.received', 'Came in')}</th>
                  <th scope="col" className="num">{t('warehouses.col.sent_out', 'Out for delivery')}</th>
                  <th scope="col" className="num">{t('warehouses.col.delivered', 'Delivered')}</th>
                  <th scope="col"><span className="sr-only">{t('warehouses.col.actions', 'Actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {main && (
                  <tr className="wh-main-row">
                    <td className="wh-first">
                      <div className="wh-name">
                        <Lock width={14} height={14} aria-hidden="true" className="wh-lock" />
                        {t('warehouses.main.name', 'Main address')}
                      </div>
                      <div className="wh-badges">
                        <span className="wh-badge is-pickup">{t('warehouses.badge.pickup', 'Orders leave from here')}</span>
                      </div>
                      <div className="wh-place">{main.address || t('warehouses.main.no_address', 'No address yet')}</div>
                    </td>
                    <HubBlanks />
                    <td className="wh-actions-cell">
                      <div className="wh-actions">
                        {isAdmin
                          ? <Link to="/settings?tab=general" className="wh-btn wh-btn-light">{t('warehouses.main.change', 'Change it in Settings')}</Link>
                          : <span className="wh-muted">{t('warehouses.main.admin_only', 'An admin can change it in Settings')}</span>}
                      </div>
                    </td>
                  </tr>
                )}
                {list.map(w => {
                  const hub = isHub(w);
                  const place = [w.area, w.city].filter(Boolean).join(', ');
                  const days = w.oldest_at ? Math.floor((Date.now() - new Date(w.oldest_at).getTime()) / 86400000) : null;
                  return (
                    <tr key={w.id} className={`${w.is_active ? '' : 'is-off'}${open === w.id && hub ? ' is-open' : ''}`}>
                      <td className="wh-first">
                        <div className="wh-name">{w.name}{w.code && <span className="wh-code">{w.code}</span>}{!w.is_active && <span className="wh-off">{t('warehouses.switched_off', 'Switched off')}</span>}</div>
                        <div className="wh-badges">
                          {w.is_pickup && <span className="wh-badge is-pickup">{t('warehouses.badge.pickup', 'Orders leave from here')}</span>}
                          {hub && <span className="wh-badge is-hub">{t('warehouses.badge.hub', 'Hub')}</span>}
                          {w.is_pickup && !validGPS(w.lat, w.lng) && <span className="wh-badge is-warn">{t('warehouses.badge.no_pin', 'No pin')}</span>}
                        </div>
                        {place && <div className="wh-place">{place}</div>}
                      </td>
                      {hub ? (
                        <>
                          <td className="num" data-label={t('warehouses.col.now', 'In it now')}>
                            <div>
                              <strong>{w.now_count}</strong>
                              {w.now_cod > 0 && <div className="wh-sub">{t('warehouses.cod_short', '{{amount}} COD', { amount: money(w.now_cod) })}</div>}
                              {days >= 1 && w.now_count > 0 && <div className={`wh-sub${days >= 3 ? ' is-warn' : ''}`}>{t('warehouses.oldest', 'oldest {{count}} days', { count: days })}</div>}
                            </div>
                          </td>
                          <td className="num" data-label={t('warehouses.col.received', 'Came in')}>{w.received}</td>
                          <td className="num" data-label={t('warehouses.col.sent_out', 'Out for delivery')}>{w.sent_out}</td>
                          <td className="num" data-label={t('warehouses.col.delivered', 'Delivered')}>{w.delivered}</td>
                        </>
                      ) : <HubBlanks />}
                      <td className="wh-actions-cell">
                        <div className="wh-actions">
                          {hub && (
                            <button type="button" className="wh-btn wh-btn-light" aria-expanded={open === w.id} onClick={() => setOpen(o => (o === w.id ? null : w.id))}>
                              {t('warehouses.shipments', 'Shipments')} <ArrowRight width={14} height={14} aria-hidden="true" className="wh-flip" />
                            </button>
                          )}
                          {isAdmin && (
                            <button type="button" className="wh-icon-btn" onClick={() => setForm({ ...EMPTY_FORM, ...w })}
                              aria-label={t('warehouses.edit_named', 'Edit {{name}}', { name: w.name })} title={t('warehouses.edit', 'Edit')}>
                              <EditPencil width={15} height={15} aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {!list.length && (
            <div className="wh-empty">
              <Building width={34} height={34} aria-hidden="true" />
              <h2>{t('warehouses.empty_title', 'No warehouses yet')}</h2>
              <p>{t('warehouses.empty_text', 'Add the places your orders leave from, or where shipments wait between pickup and delivery. Once you have a hub, choosing In Transit asks which one the order is in.')}</p>
              {isAdmin
                ? <button type="button" className="wh-btn wh-btn-primary" onClick={() => setForm({ ...EMPTY_FORM })}><Plus width={16} height={16} aria-hidden="true" /> {t('warehouses.add', 'Add warehouse')}</button>
                : <p className="wh-muted">{t('warehouses.ask_admin', 'Ask an admin of your account to add them.')}</p>}
            </div>
          )}
        </div>
      )}

      {opened && <Shipments warehouse={opened} range={range} money={money} lang={lang} onClose={() => setOpen(null)} />}
      {form && <WarehouseForm initial={form} names={list.filter(w => w.id !== form.id).map(w => w.name)} onClose={() => setForm(null)} onSaved={saved} />}
    </div>
  );
}

/* The hub columns of a row that is not a hub (the main address, a pickup place only): nothing in them */
function HubBlanks() {
  return (
    <>
      <td className="num wh-na" />
      <td className="num wh-na" />
      <td className="num wh-na" />
      <td className="num wh-na" />
    </>
  );
}

function Tile({ icon: Icon, tone, label, value, sub }) {
  return (
    <div className={`wh-tile tone-${tone}`}>
      <div className="wh-tile-icon" aria-hidden="true"><Icon width={18} height={18} /></div>
      <div>
        <div className="wh-tile-label">{label}</div>
        <div className="wh-tile-value">{value}</div>
        {sub && <div className="wh-tile-sub">{sub}</div>}
      </div>
    </div>
  );
}

/* One warehouse's shipments: in it now, came in or went out for delivery in the period */
function Shipments({ warehouse, range, money, lang, onClose }) {
  const { t } = useTranslation();
  const [view, setView] = useState('now');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const query = useCallback(() => {
    const p = new URLSearchParams({ view });
    if (view !== 'now') { p.set('from', range.from); p.set('to', range.to); }
    return p.toString();
  }, [view, range.from, range.to]);

  useEffect(() => {
    let alive = true;
    setData(null); setError('');
    api.get(`/warehouses/${warehouse.id}/shipments?${query()}`).then(r => {
      if (!alive) return;
      if (r?.success) setData(r.data);
      else setError(t('warehouses.load_failed', 'Couldn’t load the warehouses. Please try again.'));
    }).catch(() => alive && setError(t('warehouses.load_failed', 'Couldn’t load the warehouses. Please try again.')));
    return () => { alive = false; };
  }, [warehouse.id, query, t]);

  const csv = async () => {
    setBusy(true);
    const ok = await download(`/warehouses/${warehouse.id}/shipments?${query()}&format=csv`).catch(() => false);
    if (!ok) setError(t('warehouses.export_failed', 'Couldn’t make the file. Please try again.'));
    setBusy(false);
  };
  const viewLabel = (v) => t(`warehouses.view.${v}`, { now: 'In it now', received: 'Came in', sent_out: 'Out for delivery' }[v]);
  const rows = data?.rows || [];

  return (
    <section className="wh-card wh-ship" aria-labelledby="wh-ship-title">
      <div className="wh-ship-head">
        <div>
          <h2 id="wh-ship-title">{warehouse.name}</h2>
          <p className="wh-muted">{view === 'now'
            ? t('warehouses.view_now_sub', 'Shipments waiting here now, the oldest first.')
            : t('warehouses.view_period_sub', '{{from}} to {{to}}', { from: range.from, to: range.to })}</p>
        </div>
        <div className="wh-ship-tools">
          <button type="button" className="wh-btn wh-btn-light" onClick={csv} disabled={busy || !rows.length}>
            <Download width={15} height={15} aria-hidden="true" /> {t('warehouses.csv', 'Download CSV')}
          </button>
          <button type="button" className="wh-icon-btn" onClick={onClose} aria-label={t('common.close', 'Close')} title={t('common.close', 'Close')}>
            <Xmark width={16} height={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="wh-tabs" role="tablist" aria-label={warehouse.name}>
        {VIEWS.map(v => (
          <button key={v} type="button" role="tab" aria-selected={view === v} className={`wh-tab${view === v ? ' is-on' : ''}`} onClick={() => setView(v)}>
            {viewLabel(v)}
          </button>
        ))}
      </div>
      {error && <div className="wh-alert" role="alert">{error}</div>}
      {!data && !error ? <p className="wh-muted wh-pad">{t('common.loading', 'Loading…')}</p>
        : !rows.length ? <p className="wh-muted wh-pad">{t('warehouses.no_shipments', 'No shipments here.')}</p>
        : (
          <div className="wh-scroll">
            <table className="wh-table wh-table-ship">
              <thead>
                <tr>
                  <th scope="col">{t('warehouses.ship.order', 'Order')}</th>
                  <th scope="col">{t('warehouses.ship.merchant', 'Merchant')}</th>
                  <th scope="col">{t('warehouses.ship.recipient', 'Recipient')}</th>
                  <th scope="col" className="num">{t('warehouses.ship.packages', 'Packages')}</th>
                  <th scope="col" className="num">{t('warehouses.ship.cod', 'Cash on delivery')}</th>
                  <th scope="col">{view === 'now' ? t('warehouses.ship.since', 'Here since') : view === 'received' ? t('warehouses.ship.came_in', 'Came in') : t('warehouses.ship.went_out', 'Went out')}</th>
                  <th scope="col">{t('warehouses.ship.driver', 'Driver')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td data-label={t('warehouses.ship.order', 'Order')}>
                      <div>
                        <Link to={`/orders/${r.id}`} className="wh-link" dir="ltr">{r.order_number}</Link>
                        {r.reference_id && <div className="wh-sub" dir="ltr">{r.reference_id}</div>}
                        {view !== 'now' && <div className="wh-sub">{t(`orders.status.${r.status}`, r.status)}</div>}
                      </div>
                    </td>
                    <td data-label={t('warehouses.ship.merchant', 'Merchant')}>{r.merchant || '—'}</td>
                    <td data-label={t('warehouses.ship.recipient', 'Recipient')}>
                      <div>
                        {r.recipient_name}
                        {r.area && <div className="wh-sub">{r.area}</div>}
                      </div>
                    </td>
                    <td className="num" data-label={t('warehouses.ship.packages', 'Packages')}>{r.packages}</td>
                    <td className="num" data-label={t('warehouses.ship.cod', 'Cash on delivery')}>{r.cod_amount ? money(r.cod_amount) : '—'}</td>
                    <td data-label={view === 'now' ? t('warehouses.ship.since', 'Here since') : view === 'received' ? t('warehouses.ship.came_in', 'Came in') : t('warehouses.ship.went_out', 'Went out')}>
                      <div>
                        {fmtServerDateTime(view === 'now' ? r.arrived_at : r.moved_at, lang) || '—'}
                        {view === 'now' && r.days_in >= 1 && <div className={`wh-sub${r.days_in >= 3 ? ' is-warn' : ''}`}>{t('warehouses.days_in', '{{count}} days here', { count: r.days_in })}</div>}
                      </div>
                    </td>
                    <td data-label={t('warehouses.ship.driver', 'Driver')}>{r.driver || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  );
}

/* One on/off switch with its line of explanation (a checkbox with role switch, the label beside it) */
function Switch({ id, checked, onChange, title, hint, warn = false }) {
  return (
    <div className="wh-use">
      <span className="wh-toggle">
        <input id={id} type="checkbox" role="switch" checked={checked} onChange={onChange} aria-describedby={hint ? `${id}-hint` : undefined} />
        <span className="wh-toggle-track" aria-hidden="true" />
      </span>
      <div className="wh-use-text">
        <label htmlFor={id} className="wh-use-title">{title}</label>
        {hint && <p id={`${id}-hint`} className={`wh-use-hint${warn ? ' is-warn' : ''}`}>{hint}</p>}
      </div>
    </div>
  );
}

/* The area a point is in ("Al Quoz"), in the dashboard language, for a new warehouse's name. '' when none */
async function areaNameAt(lat, lng, lang) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&addressdetails=1&zoom=14`,
      { headers: { 'Accept-Language': lang } });
    const a = (await r.json())?.address;
    return a ? String(a.suburb || a.neighbourhood || a.quarter || a.city_district || a.residential || a.village || a.town || a.city || '').trim() : '';
  } catch { return ''; }
}

/* Add or change a warehouse (admin), simplest first (Nov 18 2026): 1 where it is (search or pin; the address fills in
   and folds behind Change), 2 its name (a new one is named after the area), 3 what it is for. Code, phone and notes fold
   under More details. */
function WarehouseForm({ initial, names = [], onClose, onSaved }) {
  const { t, i18n } = useTranslation();
  const { tenant } = useContext(AuthContext) || {};
  const [f, setF] = useState(initial);
  // The point and the address the picker shows; the free text fields below stay the ones saved
  const [pick, setPick] = useState(() => ({
    lat: initial.lat ?? null, lng: initial.lng ?? null,
    address: joinParts([initial.address, initial.area, initial.city]),
    line: initial.address || '', city: initial.city || '', area: initial.area || '',
  }));
  const pickedAddress = useRef(pick.address);
  const [resolving, setResolving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [addrOpen, setAddrOpen] = useState(false);   // City, area and address shown ("Change")
  const editing = !!initial.id;
  // More details opens by itself when editing a warehouse that has any of them
  const [moreOpen, setMoreOpen] = useState(() => editing && !!(initial.code || initial.phone || initial.notes));
  const autoName = useRef('');                        // the name the map gave; replaced on the next pick until the user types one
  const nameSeq = useRef(0);
  const ref = useModalA11y(true, onClose);
  const downOnOverlay = useRef(false);
  const searchId = 'wh-place-search';
  const hasPin = validGPS(pick.lat, pick.lng);
  const set = (k) => (e) => setF(p => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const lang = String(i18n.language || 'en').split('-')[0];

  // A new warehouse is named after its area ("Al Quoz warehouse"), with a number when that name is taken
  const nameFrom = async (next) => {
    if (editing || !validGPS(next.lat, next.lng)) return;
    const seq = ++nameSeq.current;
    const area = lang === 'en' ? (next.area || next.city) : ((await areaNameAt(next.lat, next.lng, lang)) || next.area || next.city);
    if (seq !== nameSeq.current || !String(area || '').trim()) return;
    const base = t('warehouses.f.auto_name', { area: String(area).trim(), defaultValue: '{{area}} warehouse' }).slice(0, 115);
    const taken = new Set(names.map(n => String(n || '').trim().toLowerCase()));
    let n = base;
    for (let i = 2; taken.has(n.toLowerCase()) && i < 100; i++) n = `${base} ${i}`;
    setF(p => {
      if (String(p.name || '').trim() && p.name !== autoName.current) return p;
      autoName.current = n;
      return { ...p, name: n };
    });
  };

  // A picked result or a looked up point fills address, area and city (still editable). The first
  // call for a clicked or dragged point has the old address: only the pin moves then. A point with
  // no address found leaves the typed fields as they are.
  const onPlace = (next) => {
    setPick(next);
    if (next.address === pickedAddress.current) return;
    pickedAddress.current = next.address;
    if (!next.line && !next.area && !next.city) return;
    setF(p => ({ ...p, address: next.line || next.address, area: next.area || '', city: next.city || '' }));
    nameFrom(next);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (resolving) return; // the address of the pin is not in yet
    if (!String(f.name || '').trim()) { setError(t('warehouses.err.NAME_REQUIRED', 'The warehouse needs a name.')); document.getElementById('wh-name')?.focus(); return; }
    if (!f.is_pickup && !f.is_hub) { setError(t('warehouses.err.NO_USE', 'Choose at least one use for this warehouse.')); return; }
    if (f.is_pickup && !hasPin) {
      setError(t('warehouses.err.PIN_REQUIRED', 'Put the warehouse on the map to send orders from it.'));
      document.getElementById(searchId)?.focus();
      return;
    }
    setBusy(true); setError('');
    const body = {
      name: f.name, code: f.code, city: f.city, area: f.area, address: f.address, phone: f.phone, notes: f.notes,
      lat: hasPin ? round7(pick.lat) : null, lng: hasPin ? round7(pick.lng) : null,
      is_pickup: !!f.is_pickup, is_hub: !!f.is_hub,
    };
    if (editing) body.is_active = !!f.is_active;
    const r = editing ? await api.put(`/warehouses/${initial.id}`, body) : await api.post('/warehouses', body);
    setBusy(false);
    if (r?.success) { onSaved(); return; }
    setError(r?.code ? t(`warehouses.err.${r.code}`, r.message) : (r?.message || t('warehouses.save_failed', 'Couldn’t save. Please try again.')));
  };

  const addressLine = joinParts([f.address, f.area, f.city]);
  const hasAddress = !!addressLine;
  const showAddr = addrOpen || (!hasAddress && hasPin && !resolving);
  const moreSummary = [f.code, f.phone].map(v => String(v || '').trim()).filter(Boolean).join(' · ')
    || t('warehouses.f.more_sub', 'Short code, phone, notes');

  // Closes on a click on the backdrop only: dragging the pin or the map and letting go outside the
  // form does not close it
  return (
    <div className="wh-overlay" onPointerDownCapture={e => { downOnOverlay.current = e.target === e.currentTarget; }}
      onClick={e => { if (e.target === e.currentTarget && downOnOverlay.current) onClose(); }}>
      <form ref={ref} className="wh-modal" role="dialog" aria-modal="true" aria-labelledby="wh-form-title" onClick={e => e.stopPropagation()} onSubmit={submit} noValidate>
        <div className="wh-modal-head">
          <div>
            <h2 id="wh-form-title">{editing ? t('warehouses.edit_title', 'Edit warehouse') : t('warehouses.add', 'Add warehouse')}</h2>
            {!editing && <p className="wh-modal-sub">{t('warehouses.f.subtitle', 'Find it on the map. We fill in the address and name for you.')}</p>}
          </div>
          <button type="button" className="wh-icon-btn" onClick={onClose} aria-label={t('common.close', 'Close')}><Xmark width={16} height={16} aria-hidden="true" /></button>
        </div>
        <div className="wh-form">
          {/* 1 · Where it is */}
          <section className="wh-step">
            <h3 className="wh-step-title"><span className="wh-num" aria-hidden="true">1</span><label htmlFor={searchId}>{t('warehouses.f.where', 'Where is it?')}</label></h3>
            <PlacePicker value={pick} onChange={onPlace} country={tenant?.country || ''} inputId={searchId} height={220} onResolving={setResolving} autoFocus={!editing} />
            {hasAddress ? (
              <div className="wh-addr">
                <MapPin width={16} height={16} aria-hidden="true" />
                <div className="wh-addr-text">
                  <strong>{resolving ? t('warehouses.f.finding', 'Finding the address...') : addressLine}</strong>
                  <small>{t('warehouses.f.addr_move', 'Click the map or drag the pin to move it')}</small>
                </div>
                <button type="button" className="wh-addr-edit" aria-expanded={showAddr} onClick={() => setAddrOpen(o => !o)} disabled={resolving}>
                  {t('warehouses.f.change', 'Change')}
                </button>
              </div>
            ) : null}
            {showAddr && (
              <div className="wh-grid">
                <label>{t('warehouses.f.city', 'City')}<input value={f.city || ''} onChange={set('city')} maxLength={100} /></label>
                <label>{t('warehouses.f.area', 'Area')}<input value={f.area || ''} onChange={set('area')} maxLength={100} /></label>
                <label className="wide">{t('warehouses.f.address', 'Address')}<input value={f.address || ''} onChange={set('address')} maxLength={500} /></label>
              </div>
            )}
          </section>

          {/* 2 · Name */}
          <section className="wh-step">
            <h3 className="wh-step-title"><span className="wh-num" aria-hidden="true">2</span><label htmlFor="wh-name">{t('warehouses.f.name', 'Name')}</label></h3>
            <input id="wh-name" value={f.name || ''} onChange={set('name')} maxLength={120} required
              placeholder={t('warehouses.f.name_ph', 'e.g. Al Quoz warehouse')} />
            {!editing && f.name && f.name === autoName.current && (
              <p className="wh-hint">{t('warehouses.f.name_auto', 'Named after the area. You can change it.')}</p>
            )}
          </section>

          {/* 3 · What it is for */}
          <fieldset className="wh-step wh-uses">
            <legend className="wh-step-title"><span className="wh-num" aria-hidden="true">3</span>{t('warehouses.f.uses', 'What is it for?')}</legend>
            <Switch id="wh-use-hub" checked={!!f.is_hub} onChange={set('is_hub')}
              title={t('warehouses.f.use_hub', 'Parcels wait here between pickup and delivery')}
              hint={t('warehouses.f.use_hub_hint', 'Offered when an order goes In Transit, and counted in the totals on this page.')} />
            <Switch id="wh-use-pickup" checked={!!f.is_pickup} onChange={set('is_pickup')}
              title={t('warehouses.f.use_pickup', 'Orders leave from here')}
              hint={t('warehouses.f.use_pickup_hint', 'Offered in the order form when your company sends an order itself. It needs a pin on the map.')}
              warn={!!f.is_pickup && !hasPin} />
            {editing && (
              <Switch id="wh-active" checked={!!f.is_active} onChange={set('is_active')}
                title={t('warehouses.f.active', 'In use')}
                hint={t('warehouses.f.active_hint', 'Switched off, it is not offered in the order form or for In Transit.')} />
            )}
          </fieldset>

          {/* More details: folded, what is set shows on the bar */}
          <section className={`wh-more${moreOpen ? ' is-open' : ''}`}>
            <button type="button" className="wh-more-head" aria-expanded={moreOpen} onClick={() => setMoreOpen(o => !o)}>
              <span className="wh-more-title">{t('warehouses.f.more', 'More details')}</span>
              <small>{moreSummary}</small>
              <NavArrowDown width={18} height={18} className="wh-more-arrow" aria-hidden="true" />
            </button>
            {moreOpen && (
              <div className="wh-grid wh-more-body">
                <label>{t('warehouses.f.code', 'Short code')}<input value={f.code || ''} onChange={set('code')} maxLength={30} dir="ltr" /></label>
                <label>{t('warehouses.f.phone', 'Phone')}<input value={f.phone || ''} onChange={set('phone')} maxLength={50} dir="ltr" inputMode="tel" /></label>
                <label className="wide">{t('warehouses.f.notes', 'Notes for your team')}<textarea rows={2} value={f.notes || ''} onChange={set('notes')} maxLength={500} /></label>
              </div>
            )}
          </section>
        </div>
        {error && <div className="wh-alert" role="alert">{error}</div>}
        <div className="wh-modal-foot">
          <button type="button" className="wh-btn wh-btn-light" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
          <button type="submit" className="wh-btn wh-btn-primary" disabled={busy || resolving}>{busy ? t('warehouses.saving', 'Saving…') : t('warehouses.save', 'Save')}</button>
        </div>
      </form>
    </div>
  );
}
