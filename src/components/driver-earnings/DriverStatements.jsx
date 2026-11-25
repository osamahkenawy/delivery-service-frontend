/*
 * Driver Earnings › Statements: each driver's pickups and deliveries in a period, with the
 * commissions earned (GET /api/driver-earnings/statements…, lib/driver-statement.js on the server).
 * No driver chosen = every driver with work in the period; one driver = their pickup statement and
 * delivery statement, each with CSV and PDF (the PDF gets its words from here, in the user's language).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import i18n from '../../i18n';
import { formatServerDate, getDisplayTimeZone } from '../../lib/dates';
import { pdfLang } from '../reports/reportLabels';
import './DriverStatements.css';
import { nameOf } from '../../lib/downloadName';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const PRESETS = ['today', 'week', 'month', 'last_month', 'custom'];
const OUTCOMES = ['completed', 'pending', 'failed'];
const STEPS = ['pending_pickup', 'pickup_scheduled', 'en_route_to_pickup', 'driver_arrived', 'assigned', 'accepted', 'pickup_assigned', 'picked_up', 'in_transit', 'delivery_assigned', 'out_for_delivery', 'waits_for_pickup'];
const STEP_FALLBACK = {
  pending_pickup: 'Waiting for pickup', pickup_scheduled: 'Scheduled', en_route_to_pickup: 'On the way to the merchant',
  driver_arrived: 'At the merchant', assigned: 'Not accepted yet', accepted: 'Accepted', picked_up: 'Picked up',
  in_transit: 'In transit', out_for_delivery: 'Out for delivery', waits_for_pickup: 'Waiting for the pickup driver',
  pickup_assigned: 'Assigned pickup', delivery_assigned: 'Given to the driver, not out yet',
};
const VEHICLES = ['motorcycle', 'car', 'van', 'truck', 'bicycle'];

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

async function download(path, fallbackName, expectType, body) {
  const token = localStorage.getItem('crm_token');
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) };
  const res = await fetch(`${API_URL}${path}`, body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.includes(expectType)) return false;
  const name = nameOf(res, fallbackName);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

/**
 * A shipment's address on one line, as the PDF and the run sheet print it (Velora, Nov 19 2026): the address, the building
 * when the address doesn't name it, then the floor and the flat unless they already say so (lib/driver-statement.js addressText)
 */
const oneLine = (v) => String(v || '').replace(/\s*[\r\n]+\s*/g, ', ').replace(/\s{2,}/g, ' ').trim();
function addressLine(r, t) {
  const addr = oneLine(r.address).replace(/[\s,;.]+$/, ''); // no comma left hanging before the door
  const parts = [addr];
  const building = oneLine(r.building);
  if (building && !addr.toLowerCase().includes(building.toLowerCase())) parts.push(building);
  const floor = oneLine(r.floor);
  if (floor) parts.push(/floor|flr|طابق|دور/i.test(floor) ? floor : t('runSheet.pdf.floor', { n: floor, defaultValue: 'Floor {{n}}' }));
  const flat = oneLine(r.flat);
  if (flat) parts.push(/flat|apt|apartment|unit|villa|office|شق|فيلا|مكتب/i.test(flat) ? flat : t('runSheet.pdf.flat', { n: flat, defaultValue: 'Flat {{n}}' }));
  return parts.filter(Boolean).join(' · ');
}

/* The words the PDF needs, in the user's language (Hindi, Japanese, Chinese PDFs use English: no font) */
function pdfLabels(lang, activity) {
  const t = i18n.getFixedT(pdfLang(lang));
  const ph = (n) => `{{${n}}}`;
  const pick = (keys, prefix, fallback) => Object.fromEntries(keys.map(k => [k, t(`${prefix}.${k}`, fallback(k))]));
  return {
    title: activity === 'delivery' ? t('driverStatements.pdf.title_delivery', 'Delivery statement') : t('driverStatements.pdf.title_pickup', 'Pickup statement'),
    range_text: t('driverStatements.pdf.range_text', '{{from}} to {{to}}', { from: ph('from'), to: ph('to') }),
    pickups: t('driverStatements.pickups', 'Pickups'),
    deliveries: t('driverStatements.deliveries', 'Deliveries'),
    total: t('driverStatements.total', 'Total commission'),
    filtered: t('driverStatements.pdf.filtered', 'Rows shown: {{filter}}', { filter: ph('filter') }),
    empty: t('driverStatements.pdf.empty', 'Nothing in this period'),
    footer: t('driverStatements.pdf.footer', 'Made {{date}} · Page {{page}} of {{pages}}', { date: ph('date'), page: ph('page'), pages: ph('pages') }),
    rates: {
      delivery: t('driverStatements.rates.delivery', 'Delivery commission'),
      pickup_title: t('driverStatements.rates.pickup', 'Pickup commission'),
      delivery_fixed: t('driverStatements.rates.delivery_fixed', '{{amount}} per delivery', { amount: ph('amount') }),
      delivery_pct: t('driverStatements.rates.delivery_pct', '{{pct}}% of the delivery fee per delivery', { pct: ph('pct') }),
      cod_pct: t('driverStatements.rates.cod_pct', '+ {{pct}}% of the COD collected', { pct: ph('pct') }),
      pickup: t('driverStatements.rates.pickup_amount', '{{amount}} per pickup', { amount: ph('amount') }),
      none: t('driverStatements.rates.none', 'None'),
    },
    kpi: pick(['assigned', 'completed', 'pending', 'failed', 'commission', 'cod'], 'driverStatements.kpi', k => ({ cod: 'COD collected' }[k] || k.charAt(0).toUpperCase() + k.slice(1))),
    col: {
      ...pick(['date', 'order', 'reference', 'merchant', 'recipient', 'status', 'cod', 'commission'], 'driverStatements.col', k => ({ cod: 'COD' }[k] || k.charAt(0).toUpperCase() + k.slice(1))),
      address: t('runSheet.pdf.col.address', 'Address'), // the line under each shipment (the run sheet's words)
      // a delivery's order price and delivery fee (owner, Nov 22 2026: "سعر الطلب + رسوم التوصيل")
      order_price: t('driverStatements.col.order_price', 'Order price'), fee: t('orderDetail.delivery_fee', 'Delivery fee'),
    },
    floor: t('runSheet.pdf.floor', 'Floor {{n}}', { n: ph('n') }),
    flat: t('runSheet.pdf.flat', 'Flat {{n}}', { n: ph('n') }),
    outcome: {
      ...pick(OUTCOMES, 'driverStatements.outcome', k => k.charAt(0).toUpperCase() + k.slice(1)),
      failed_times: t('driverStatements.outcome.failed_times', 'Failed ({{count}} times)', { count: ph('count') }),
    },
    step: pick(STEPS, 'driverStatements.step', k => STEP_FALLBACK[k]),
    vehicle: pick(VEHICLES, 'drivers.vehicle', k => k.charAt(0).toUpperCase() + k.slice(1)),
  };
}

export default function DriverStatements({ drivers = [], initialDriver = '' }) {
  const { t, i18n: inst } = useTranslation();
  const lang = inst.resolvedLanguage || inst.language;
  const tz = getDisplayTimeZone() || 'Asia/Dubai';
  const [preset, setPreset] = useState('month');
  const [range, setRange] = useState(() => presetRange('month', tz));
  const [driverId, setDriverId] = useState(String(initialDriver || ''));
  const [activity, setActivity] = useState('pickup');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');
  const seq = useRef(0);

  const badRange = !range.from || !range.to || range.from > range.to;
  const load = useCallback(async () => {
    if (badRange) return;
    const mine = ++seq.current; // a slower, older answer must not replace a newer one
    setLoading(true);
    setError('');
    const path = driverId ? `/driver-earnings/statements/${driverId}` : '/driver-earnings/statements';
    const res = await api.get(path, { params: { from: range.from, to: range.to } }).catch(() => null);
    if (mine !== seq.current) return;
    if (res?.success) setData({ kind: driverId ? 'driver' : 'overview', ...res.data });
    else { setData(null); setError(res?.message || t('driverStatements.load_failed', 'Couldn’t load the statement. Please try again.')); }
    setLoading(false);
  }, [driverId, range.from, range.to, badRange, t]);
  useEffect(() => { load(); }, [load]);

  const choosePreset = (p) => { setPreset(p); if (p !== 'custom') setRange(presetRange(p, tz)); };
  const openDriver = (id) => { setDriverId(String(id || '')); setStatus(''); setQ(''); };

  const currency = data?.currency || 'AED';
  const money = (v) => `${currency} ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const when = (iso) => (iso ? formatServerDate(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }, lang) : '');

  /* ── Exports ── */
  const exportQuery = () => new URLSearchParams({
    from: range.from, to: range.to,
    ...(driverId ? { activity, ...(status ? { status } : {}), ...(q.trim() ? { q: q.trim() } : {}) } : {}),
  }).toString();
  const exportFailed = () => setError(t('driverStatements.export_failed', 'Couldn’t make the file. Please try again.'));
  const exportCsv = async () => {
    setExporting('csv');
    const base = driverId ? `/driver-earnings/statements/${driverId}` : '/driver-earnings/statements';
    const ok = await download(`${base}?${exportQuery()}&format=csv`, 'statement.csv', 'text/csv').catch(() => false);
    if (!ok) exportFailed();
    setExporting('');
  };
  const exportPdf = async () => {
    setExporting('pdf');
    const ok = await download(`/driver-earnings/statements/${driverId}/pdf?${exportQuery()}`, 'statement.pdf', 'application/pdf',
      { labels: pdfLabels(lang, activity), lang: pdfLang(lang) }).catch(() => false);
    if (!ok) exportFailed();
    setExporting('');
  };

  /* ── Pieces ── */
  const rates = data?.rates;
  const deliveryRate = !rates ? '' : rates.delivery.rate > 0
    ? (rates.delivery.type === 'percentage'
      ? t('driverStatements.rates.delivery_pct', { pct: rates.delivery.rate, defaultValue: '{{pct}}% of the delivery fee per delivery' })
      : t('driverStatements.rates.delivery_fixed', { amount: money(rates.delivery.rate), defaultValue: '{{amount}} per delivery' }))
      + (rates.delivery.cod_pct > 0 ? ` ${t('driverStatements.rates.cod_pct', { pct: rates.delivery.cod_pct, defaultValue: '+ {{pct}}% of the COD collected' })}` : '')
    : t('driverStatements.rates.none', 'None');
  const pickupRate = !rates ? '' : rates.pickup > 0
    ? t('driverStatements.rates.pickup_amount', { amount: money(rates.pickup), defaultValue: '{{amount}} per pickup' })
    : t('driverStatements.rates.none', 'None');
  const outcomeLabel = (row) => {
    if (row.outcome === 'pending') return t(`driverStatements.step.${row.step}`, STEP_FALLBACK[row.step] || row.step);
    if (row.outcome === 'failed' && row.failed_attempts > 1) return t('driverStatements.outcome.failed_times', { count: row.failed_attempts, defaultValue: 'Failed ({{count}} times)' });
    return t(`driverStatements.outcome.${row.outcome}`, row.outcome.charAt(0).toUpperCase() + row.outcome.slice(1));
  };
  const Counts = ({ s }) => (
    <span className="dst-counts">
      <span className="dst-n">{s.assigned}</span>
      <span className="dst-c ok" title={t('driverStatements.kpi.completed', 'Completed')}>{s.completed}</span>
      <span className="dst-c open" title={t('driverStatements.kpi.pending', 'Pending')}>{s.pending}</span>
      <span className="dst-c bad" title={t('driverStatements.kpi.failed', 'Failed')}>{s.failed}</span>
    </span>
  );

  const part = data?.kind === 'driver' ? (activity === 'pickup' ? data.pickups : data.deliveries) : null;
  const needle = q.trim().toLowerCase();
  const rows = part ? part.rows.filter(r => (!status || r.outcome === status)
    && (!needle || [r.order_number, r.awb_number, r.recipient_name, r.merchant].some(v => String(v || '').toLowerCase().includes(needle)))) : [];
  const driverName = (d) => d?.full_name || '';
  const vehicleText = (d) => [d?.vehicle_type ? t(`drivers.vehicle.${d.vehicle_type}`, d.vehicle_type) : '', d?.vehicle_plate, d?.phone].filter(Boolean).join(' · ');

  return (
    <div className="dst">
      {/* Period, driver, exports */}
      <div className="dst-bar">
        <div className="dst-presets" role="group" aria-label={t('driverStatements.period', 'Period')}>
          {PRESETS.map(p => (
            <button key={p} type="button" className={`dst-preset${preset === p ? ' active' : ''}`} aria-pressed={preset === p} onClick={() => choosePreset(p)}>
              {t(`driverStatements.preset.${p}`, { today: 'Today', week: 'This week', month: 'This month', last_month: 'Last month', custom: 'Custom' }[p])}
            </button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="dst-dates">
            <label>
              <span>{t('driverStatements.from', 'From')}</span>
              <input type="date" value={range.from} max={range.to || undefined} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} />
            </label>
            <label>
              <span>{t('driverStatements.to', 'To')}</span>
              <input type="date" value={range.to} min={range.from || undefined} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} />
            </label>
          </div>
        )}
        <label className="dst-driver-pick">
          <span className="dst-sr">{t('driverStatements.driver', 'Driver')}</span>
          <select value={driverId} onChange={e => openDriver(e.target.value)}>
            <option value="">{t('driverStatements.all_drivers', 'All drivers')}</option>
            {drivers.map(d => <option key={d.id} value={String(d.id)}>{d.full_name}</option>)}
          </select>
        </label>
        <div className="dst-exports">
          <button type="button" className="dst-btn" onClick={exportCsv} disabled={!!exporting || loading || !data}>
            {exporting === 'csv' ? t('driverStatements.exporting', 'Preparing…') : t('driverStatements.export_csv', 'Export CSV')}
          </button>
          {driverId && (
            <button type="button" className="dst-btn dst-btn-dark" onClick={exportPdf} disabled={!!exporting || loading || !data}>
              {exporting === 'pdf' ? t('driverStatements.exporting', 'Preparing…') : t('driverStatements.export_pdf', 'Download PDF')}
            </button>
          )}
        </div>
      </div>

      {badRange && <div className="dst-error" role="alert">{t('driverStatements.bad_range', 'Choose a start date on or before the end date.')}</div>}
      {error && <div className="dst-error" role="alert">{error}</div>}

      {loading && !badRange ? (
        <div className="dst-loading"><div className="de-spinner" /></div>
      ) : !data ? null : data.kind === 'overview' ? (
        /* ════════ Every driver with work in the period ════════ */
        <div className="dst-card">
          <div className="dst-card-head">
            <div>
              <h3>{t('driverStatements.overview_title', 'Drivers in this period')}</h3>
              <p>{t('driverStatements.overview_sub', 'Pickups and deliveries per driver, with the commission earned.')}</p>
            </div>
            <div className="dst-legend" aria-hidden="true">
              <span><i className="ok" />{t('driverStatements.kpi.completed', 'Completed')}</span>
              <span><i className="open" />{t('driverStatements.kpi.pending', 'Pending')}</span>
              <span><i className="bad" />{t('driverStatements.kpi.failed', 'Failed')}</span>
            </div>
          </div>
          {data.drivers.length === 0 ? (
            <div className="dst-empty">{t('driverStatements.empty_period', 'No pickups or deliveries in this period.')}</div>
          ) : (
            <div className="dst-scroll">
              <table className="dst-table">
                <thead>
                  <tr>
                    <th>{t('driverStatements.col.driver', 'Driver')}</th>
                    <th>{t('driverStatements.pickups', 'Pickups')}</th>
                    <th className="num">{t('driverStatements.col.pickup_commission', 'Pickup commission')}</th>
                    <th>{t('driverStatements.deliveries', 'Deliveries')}</th>
                    <th className="num">{t('driverStatements.kpi.cod', 'COD collected')}</th>
                    <th className="num">{t('driverStatements.col.delivery_commission', 'Delivery commission')}</th>
                    <th className="num">{t('driverStatements.total', 'Total commission')}</th>
                    <th><span className="dst-sr">{t('driverStatements.view', 'View statement')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {data.drivers.map(d => (
                    <tr key={d.id}>
                      <td><button type="button" className="dst-link" onClick={() => openDriver(d.id)}>{d.full_name}</button></td>
                      <td><Counts s={d.pickups} /></td>
                      <td className="num">{money(d.pickups.commission)}</td>
                      <td><Counts s={d.deliveries} /></td>
                      <td className="num">{money(d.deliveries.cod_collected)}</td>
                      <td className="num">{money(d.deliveries.commission)}</td>
                      <td className="num strong">{money(d.total_commission)}</td>
                      <td><button type="button" className="dst-btn dst-btn-sm" onClick={() => openDriver(d.id)}>{t('driverStatements.view', 'View statement')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* ════════ One driver's statement ════════ */
        <div className="dst-card">
          <div className="dst-driver-head">
            <button type="button" className="dst-back" onClick={() => openDriver('')}>{t('driverStatements.back', 'All drivers')}</button>
            <div className="dst-driver-name">
              <h3>{driverName(data.driver)}</h3>
              {vehicleText(data.driver) && <span>{vehicleText(data.driver)}</span>}
            </div>
            <div className="dst-total">
              <span>{t('driverStatements.total', 'Total commission')}</span>
              <b>{money(data.total_commission)}</b>
            </div>
          </div>
          <p className="dst-rates">
            <span><b>{t('driverStatements.rates.delivery', 'Delivery commission')}:</b> {deliveryRate}</span>
            <span><b>{t('driverStatements.rates.pickup', 'Pickup commission')}:</b> {pickupRate}</span>
          </p>

          <div className="dst-acts" role="tablist" aria-label={t('driverStatements.activity', 'Statement')}>
            {['pickup', 'delivery'].map(a => {
              const s = (a === 'pickup' ? data.pickups : data.deliveries).summary;
              return (
                <button key={a} type="button" role="tab" aria-selected={activity === a} className={`dst-act${activity === a ? ' active' : ''}`}
                  onClick={() => { setActivity(a); setStatus(''); }}>
                  {a === 'pickup' ? t('driverStatements.pickups', 'Pickups') : t('driverStatements.deliveries', 'Deliveries')}
                  <span className="dst-act-n">{s.assigned}</span>
                </button>
              );
            })}
          </div>

          <div className="dst-kpis">
            {[
              ['assigned', part.summary.assigned, ''],
              ['completed', part.summary.completed, 'ok'],
              ['pending', part.summary.pending, 'open'],
              ['failed', part.summary.failed, 'bad'],
              ...(activity === 'delivery' ? [['cod', money(part.summary.cod_collected), '']] : []),
              ['commission', money(part.summary.commission), 'money'],
            ].map(([k, v, tone]) => (
              <div key={k} className={`dst-kpi ${tone}`}>
                <span>{t(`driverStatements.kpi.${k}`, { assigned: 'Assigned', completed: 'Completed', pending: 'Pending', failed: 'Failed', cod: 'COD collected', commission: 'Commission' }[k])}</span>
                <b>{v}</b>
              </div>
            ))}
          </div>

          <div className="dst-rowbar">
            <div className="dst-chips" role="group" aria-label={t('driverStatements.col.status', 'Status')}>
              {['', ...OUTCOMES].map(o => (
                <button key={o || 'all'} type="button" className={`dst-chip${status === o ? ' active' : ''}`} aria-pressed={status === o} onClick={() => setStatus(o)}>
                  {o ? t(`driverStatements.outcome.${o}`, o.charAt(0).toUpperCase() + o.slice(1)) : t('driverStatements.filter_all', 'All')}
                  {o && <span className="dst-chip-n">{part.summary[o]}</span>}
                </button>
              ))}
            </div>
            <input className="dst-search" type="search" value={q} onChange={e => setQ(e.target.value)}
              placeholder={t('driverStatements.search', 'Search order, AWB, merchant or recipient')} aria-label={t('driverStatements.search', 'Search order, AWB, merchant or recipient')} />
          </div>

          {rows.length === 0 ? (
            <div className="dst-empty">{part.rows.length ? t('driverStatements.no_rows', 'No rows match.') : t('driverStatements.empty_period', 'No pickups or deliveries in this period.')}</div>
          ) : (
            <div className="dst-scroll">
              <table className="dst-table">
                <thead>
                  <tr>
                    <th>{t('driverStatements.col.date', 'Date')}</th>
                    <th>{t('driverStatements.col.order', 'Order')}</th>
                    <th>{activity === 'pickup' ? t('driverStatements.col.merchant', 'Merchant') : t('driverStatements.col.recipient', 'Recipient')}</th>
                    <th className="num">{t('driverStatements.col.packages', 'Packages')}</th>
                    <th>{t('driverStatements.col.status', 'Status')}</th>
                    <th>{t('driverStatements.col.picked_up', 'Picked up')}</th>
                    <th>{t('driverStatements.col.delivered', 'Delivered')}</th>
                    {activity === 'delivery' && <th className="num">{t('driverStatements.col.order_price', 'Order price')}</th>}
                    {activity === 'delivery' && <th className="num">{t('orderDetail.delivery_fee', 'Delivery fee')}</th>}
                    {activity === 'delivery' && <th className="num">{t('driverStatements.col.cod', 'COD')}</th>}
                    <th className="num">{t('driverStatements.col.commission', 'Commission')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={`${r.order_id}-${r.outcome}`}>
                      <td className="nowrap">{when(r.date)}</td>
                      <td>
                        <Link className="dst-link" to={`/orders/${r.order_id}`}>{r.order_number}</Link>
                        {r.awb_number && <small className="dst-sub">{r.awb_number}</small>}
                      </td>
                      <td>
                        {activity === 'pickup' ? (r.merchant || '—') : (r.recipient_name || '—')}
                        {activity === 'delivery' && r.area && <small className="dst-sub">{r.area}</small>}
                        {activity === 'delivery' && (() => { const a = addressLine(r, t); return a ? <small className="dst-sub" title={a}>{a}</small> : null; })()}
                        {activity === 'pickup' && r.pickup_address && <small className="dst-sub">{r.pickup_address}</small>}
                      </td>
                      <td className="num">{r.packages}</td>
                      <td>
                        <span className={`dst-badge ${r.outcome}`}>{outcomeLabel(r)}</span>
                        {r.outcome === 'failed' && r.reason && <small className="dst-sub dst-reason" title={r.reason}>{r.reason}</small>}
                      </td>
                      <td className="nowrap">{when(r.picked_up_at) || '—'}</td>
                      <td className="nowrap">{when(r.delivered_at) || '—'}</td>
                      {/* the order's price (the goods) and its delivery fee, so price + fee = what the customer pays (Nov 22 2026) */}
                      {activity === 'delivery' && <td className="num">{r.order_price ? money(r.order_price) : '—'}</td>}
                      {activity === 'delivery' && <td className="num">{r.delivery_fee ? money(r.delivery_fee) : '—'}</td>}
                      {activity === 'delivery' && <td className="num">{r.cod_amount ? money(r.cod_amount) : '—'}</td>}
                      <td className="num strong">{r.commission ? money(r.commission) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="dst-note">{t('driverStatements.note_dates', 'Completed and failed work counts on the day it happened; open work on the day it was given or scheduled.')}</p>
        </div>
      )}
    </div>
  );
}
