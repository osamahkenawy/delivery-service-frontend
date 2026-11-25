/*
 * A driver's statement of account for any dates (lib/driver-account.js on the server; Velora, Nov 19 2026: "Financial
 * statement for driver, similar to the merchant statement"): the opening balance, every money move with the running
 * balance (cash collected and handed in, earnings, bonuses, fines, expenses, advances, pay closings), the closing balance
 * and what makes it up now, with CSV and PDF. Same look as the merchant statement (MerchantStatement.css).
 * + = the company owes the driver.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import i18n from '../../i18n';
import { formatServerDate, getDisplayTimeZone } from '../../lib/dates';
import { pdfLang } from '../reports/reportLabels';
import '../merchant-statement/MerchantStatement.css';
import { nameOf } from '../../lib/downloadName';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const PRESETS = ['month', 'last_month', 'year', 'custom'];
const KINDS = ['cod', 'handed_in', 'delivery', 'pickup', 'bonus', 'incentive', 'extra', 'tip', 'penalty', 'expense', 'advance', 'deduction', 'short', 'credit', 'closing'];
const KIND_FALLBACK = {
  cod: 'Cash collected', handed_in: 'Cash handed in', delivery: 'Delivery', pickup: 'Pickup', bonus: 'Bonus', incentive: 'Incentive',
  extra: 'Extra pay', tip: 'Tip', penalty: 'Fine', expense: 'Expense', advance: 'Advance', deduction: 'Deduction', short: 'Short at the door',
  credit: 'Credit', closing: 'Pay closing',
};
// Driver pay's own words for the kinds it has (the rest are this page's)
const REUSED = { bonus: 'bonus', incentive: 'incentive', extra: 'extra', tip: 'tip', penalty: 'fine', expense: 'expense', advance: 'advance', deduction: 'deduction', short: 'short', credit: 'credit' };
const kindKey = (k) => (REUSED[k] ? `driverPay.kind.${REUSED[k]}` : `driverStatement.kind.${k}`);
const METHODS = ['cash', 'bank_transfer', 'other'];
const METHOD_FALLBACK = { cash: 'Cash', bank_transfer: 'Bank transfer', other: 'Other' };
const CATEGORIES = ['fuel', 'toll', 'parking', 'maintenance', 'other'];

function todayIn(tz) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}
const utcDay = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
function presetRange(preset, tz) {
  const today = todayIn(tz);
  const [y, m] = today.split('-').map(Number);
  if (preset === 'last_month') return { from: utcDay(y, m - 1, 1), to: utcDay(y, m, 0) };
  if (preset === 'year') return { from: utcDay(y, 1, 1), to: today };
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

/* The PDF's words, in the user's language (Hindi, Japanese, Chinese use English: no font) */
function pdfLabels(lang) {
  const t = i18n.getFixedT(pdfLang(lang));
  const ph = (n) => `{{${n}}}`;
  const pick = (keys, prefix, fallback) => Object.fromEntries(keys.map(k => [k, t(`${prefix}.${k}`, fallback(k))]));
  return {
    title: t('driverStatement.title', 'Driver statement of account'),
    period: t('merchantStatement.pdf.period', '{{from}} to {{to}}', { from: ph('from'), to: ph('to') }),
    lines: t('merchantStatement.pdf.lines', 'Transactions'),
    opening_row: t('merchantStatement.opening_row', 'Opening balance'),
    closing_row: t('merchantStatement.closing_row', 'Closing balance'),
    empty: t('merchantStatement.empty', 'Nothing in this period'),
    sign_note: t('driverStatement.sign_note', 'A positive balance is owed to the driver; a negative balance is owed by the driver.'),
    footer: t('merchantStatement.pdf.footer', 'Made {{date}} · Page {{page}} of {{pages}}', { date: ph('date'), page: ph('page'), pages: ph('pages') }),
    box: pick(['opening', 'credit', 'debit', 'closing'], 'merchantStatement.box',
      k => ({ opening: 'Opening balance', credit: 'Credits', debit: 'Debits', closing: 'Closing balance' }[k])),
    col: pick(['date', 'details', 'credit', 'debit', 'balance'], 'merchantStatement.col',
      k => ({ date: 'Date', details: 'Details', credit: 'Credit', debit: 'Debit', balance: 'Balance' }[k])),
    sign: { owed_to_driver: t('driverStatement.owed_to_driver', 'Owed to the driver'), driver_owes: t('driverStatement.driver_owes', 'The driver owes'), settled: t('merchantStatement.settled', 'Settled') },
    kind: Object.fromEntries(KINDS.map(k => [k, t(kindKey(k), KIND_FALLBACK[k])])),
    method: pick(METHODS, 'driverClosing.method', k => METHOD_FALLBACK[k]),
    category: Object.fromEntries(CATEGORIES.map(c => [c, t(`driverClosing.category.${c}`, c)])),
    // the PDF fills {{count}}
    orders_n: t('driverStatement.orders_n', { n: ph('count'), defaultValue: '{{n}} orders' }),
    paid_to_driver: t('driverStatement.paid_to_driver', 'paid to the driver'),
    received_from_driver: t('driverStatement.received_from_driver', 'received from the driver'),
    now: {
      title: t('merchantStatement.now.title', 'What makes up the balance now'),
      carried: t('driverStatement.now.carried', 'Carried from the last closing'),
      cash_held: t('driverStatement.now.cash_held', 'Cash still with the driver'),
      pay_open: t('driverStatement.now.pay_open', 'Pay not closed yet'),
      advances_left: t('driverStatement.now.advances_left', 'Advances still owed'),
      balance: t('merchantStatement.now.balance', 'Balance now'),
    },
  };
}

/** driverId: the driver whose statement this is */
export default function DriverAccountStatement({ driverId }) {
  const { t, i18n: inst } = useTranslation();
  const lang = inst.resolvedLanguage || inst.language;
  const tz = getDisplayTimeZone();
  const [preset, setPreset] = useState('month');
  const [range, setRange] = useState(() => presetRange('month', tz));
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');
  const seq = useRef(0);
  const base = `/driver-settlements/statement/${driverId}`;

  const badRange = !range.from || !range.to || range.from > range.to;
  const load = useCallback(async () => {
    if (badRange) return;
    const mine = ++seq.current; // a slower, older answer must not replace a newer one
    setLoading(true); setError('');
    const res = await api.get(base, { params: { from: range.from, to: range.to } }).catch(() => null);
    if (mine !== seq.current) return;
    if (res?.success) setData(res.data);
    else { setData(null); setError(res?.message || t('merchantStatement.load_failed', 'Couldn’t load the statement. Please try again.')); }
    setLoading(false);
  }, [base, range.from, range.to, badRange, t]);
  useEffect(() => { load(); }, [load]);

  const choosePreset = (p) => { setPreset(p); if (p !== 'custom') setRange(presetRange(p, tz)); };
  const currency = data?.currency || '';
  const money = (v) => `${currency} ${Math.abs(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
  // the left to right mark keeps the minus in front of the amount on right to left pages
  const signed = (v) => (Number(v) < -0.004 ? `‎- ${money(v)}` : money(v));
  const day = (iso) => (iso ? formatServerDate(iso, { day: 'numeric', month: 'short', year: 'numeric' }, lang) : '');
  const kindLabel = (k) => t(kindKey(k), KIND_FALLBACK[k] || k);
  const methodLabel = (m) => (m ? t(`driverClosing.method.${m}`, METHOD_FALLBACK[m] || String(m).replace(/_/g, ' ')) : '');
  const side = (v) => (v > 0.004 ? t('driverStatement.owed_to_driver', 'Owed to the driver')
    : v < -0.004 ? t('driverStatement.driver_owes', 'The driver owes') : t('merchantStatement.settled', 'Settled'));
  const orderLink = (l) => (l.order_id && l.order_number ? <Link className="mst-link" to={`/orders/${l.order_id}`}>{l.order_number}</Link> : (l.order_number || null));

  /* ── Exports ── */
  const query = () => new URLSearchParams({ from: range.from, to: range.to }).toString();
  const exportFailed = () => setError(t('merchantStatement.export_failed', 'Couldn’t make the file. Please try again.'));
  const exportCsv = async () => {
    setExporting('csv');
    const ok = await download(`${base}?${query()}&format=csv`, 'driver-statement.csv', 'text/csv').catch(() => false);
    if (!ok) exportFailed();
    setExporting('');
  };
  const exportPdf = async () => {
    setExporting('pdf');
    const ok = await download(`${base}/pdf?${query()}`, 'driver-statement.pdf', 'application/pdf', { labels: pdfLabels(lang), lang: pdfLang(lang) }).catch(() => false);
    if (!ok) exportFailed();
    setExporting('');
  };

  /* ── One line's details ── */
  const details = (l) => {
    const kind = l.kind === 'deduction' && l.short ? 'short' : l.kind;
    const bits = [];
    if (l.kind === 'handed_in') bits.push(t('driverStatement.orders_n', { n: l.orders, defaultValue: '{{n}} orders' }), l.reference_number);
    else if (l.kind === 'closing') {
      bits.push(l.reference_number, l.amount < 0 ? t('driverStatement.paid_to_driver', 'paid to the driver') : t('driverStatement.received_from_driver', 'received from the driver'),
        methodLabel(l.method), l.reference);
    } else if (l.kind === 'expense') bits.push(l.category ? t(`driverClosing.category.${l.category}`, l.category) : '', l.notes);
    else if (l.kind === 'advance') bits.push(methodLabel(l.method), l.notes);
    else if (l.kind !== 'cod') bits.push(l.notes);
    const order = orderLink(l);
    return (
      <>
        <b>{kindLabel(kind)}</b>
        {order ? <span className="mst-muted"> · {order}</span> : null}
        {l.kind === 'cod' && l.recipient_name ? <span className="mst-muted"> · {l.recipient_name}</span> : null}
        {bits.filter(Boolean).map((b, i) => <span key={i} className="mst-muted"> · {b}</span>)}
      </>
    );
  };

  const now = data?.balance_now;
  const nowItems = now ? [
    ['carried', now.carried, t('driverStatement.now.carried', 'Carried from the last closing')],
    ['cash_held', now.cash_held, t('driverStatement.now.cash_held', 'Cash still with the driver')],
    ['pay_open', now.pay_open, t('driverStatement.now.pay_open', 'Pay not closed yet')],
    ['advances_left', now.advances_left, t('driverStatement.now.advances_left', 'Advances still owed')],
  ].filter(([, v]) => Math.abs(v) > 0.004) : [];

  return (
    <div className="mst">
      <div className="mst-card">
        <div className="mst-bar">
          <div className="mst-presets" role="group" aria-label={t('merchantStatement.period', 'Period')}>
            {PRESETS.map(p => (
              <button key={p} type="button" className={`mst-chip ${preset === p ? 'on' : ''}`} aria-pressed={preset === p} onClick={() => choosePreset(p)}>
                {t(`merchantStatement.preset.${p}`, { month: 'This month', last_month: 'Last month', year: 'This year', custom: 'Custom' }[p])}
              </button>
            ))}
          </div>
          {preset === 'custom' && (
            <div className="mst-range">
              <label><span>{t('merchantStatement.from', 'From')}</span>
                <input type="date" value={range.from} max={range.to || undefined} onChange={e => setRange(r => ({ ...r, from: e.target.value }))} /></label>
              <label><span>{t('merchantStatement.to', 'To')}</span>
                <input type="date" value={range.to} min={range.from || undefined} onChange={e => setRange(r => ({ ...r, to: e.target.value }))} /></label>
            </div>
          )}
          <div className="mst-actions">
            <button type="button" className="mst-btn" onClick={exportCsv} disabled={!data || !!exporting}>
              {exporting === 'csv' ? t('merchantStatement.exporting', 'Preparing…') : t('merchantStatement.export_csv', 'Export CSV')}
            </button>
            <button type="button" className="mst-btn mst-btn-dark" onClick={exportPdf} disabled={!data || !!exporting}>
              {exporting === 'pdf' ? t('merchantStatement.exporting', 'Preparing…') : t('merchantStatement.download_pdf', 'Download PDF')}
            </button>
          </div>
        </div>
        {badRange && <div className="mst-error" role="alert">{t('merchantStatement.bad_range', 'Choose a start date on or before the end date.')}</div>}
        {error && <div className="mst-error" role="alert">{error}</div>}
      </div>

      {loading && !data ? (
        <div className="mst-loading"><div className="de-spinner" /></div>
      ) : data ? (
        <>
          <div className="mst-boxes">
            <div className="mst-box"><span>{t('merchantStatement.box.opening', 'Opening balance')}</span><b>{signed(data.opening_balance)}</b><small>{side(data.opening_balance)}</small></div>
            <div className="mst-box in"><span>{t('merchantStatement.box.credit', 'Credits')}</span><b>{money(data.totals.credit)}</b><small>{t('driverStatement.credit_hint', 'Earnings, expenses, cash handed in')}</small></div>
            <div className="mst-box out"><span>{t('merchantStatement.box.debit', 'Debits')}</span><b>{money(data.totals.debit)}</b><small>{t('driverStatement.debit_hint', 'Cash collected, fines, advances, pay paid')}</small></div>
            <div className={`mst-box total ${data.closing_balance < -0.004 ? 'neg' : ''}`}><span>{t('merchantStatement.box.closing', 'Closing balance')}</span><b>{signed(data.closing_balance)}</b><small>{side(data.closing_balance)}</small></div>
          </div>

          <div className="mst-card">
            <div className="mst-scroll">
              <table className="mst-table">
                <thead>
                  <tr>
                    <th>{t('merchantStatement.col.date', 'Date')}</th>
                    <th>{t('merchantStatement.col.details', 'Details')}</th>
                    <th className="num">{t('merchantStatement.col.credit', 'Credit')}</th>
                    <th className="num">{t('merchantStatement.col.debit', 'Debit')}</th>
                    <th className="num">{t('merchantStatement.col.balance', 'Balance')}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="edge">
                    <td className="nowrap">{day(`${data.period.from}T12:00:00Z`)}</td>
                    <td><b>{t('merchantStatement.opening_row', 'Opening balance')}</b></td>
                    <td /><td />
                    <td className="num">{signed(data.opening_balance)}</td>
                  </tr>
                  {data.lines.map((l, i) => (
                    <tr key={`${l.kind}-${l.id}-${i}`}>
                      <td className="nowrap">{day(l.date)}</td>
                      <td>{details(l)}</td>
                      <td className="num in">{l.amount > 0 ? money(l.amount) : ''}</td>
                      <td className="num out">{l.amount < 0 ? money(l.amount) : ''}</td>
                      <td className={`num ${l.balance < -0.004 ? 'neg' : ''}`}>{signed(l.balance)}</td>
                    </tr>
                  ))}
                  {data.lines.length === 0 && (
                    <tr><td colSpan={5} className="mst-empty">{t('merchantStatement.empty', 'Nothing in this period')}</td></tr>
                  )}
                  <tr className="edge total">
                    <td className="nowrap">{day(`${data.period.to}T12:00:00Z`)}</td>
                    <td><b>{t('merchantStatement.closing_row', 'Closing balance')}</b></td>
                    <td className="num in">{money(data.totals.credit)}</td>
                    <td className="num out">{money(data.totals.debit)}</td>
                    <td className={`num ${data.closing_balance < -0.004 ? 'neg' : ''}`}>{signed(data.closing_balance)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mst-note">{t('driverStatement.sign_note', 'A positive balance is owed to the driver; a negative balance is owed by the driver.')}</p>
          </div>

          {now && (
            <div className="mst-card mst-now">
              <h3>{t('merchantStatement.now.title', 'What makes up the balance now')}</h3>
              {nowItems.length === 0 ? <p className="mst-muted">{t('merchantStatement.now.nothing', 'Nothing is open.')}</p> : (
                <dl>
                  {nowItems.map(([k, v, label]) => (
                    <div key={k} className={v < 0 ? 'neg' : ''}><dt>{label}</dt><dd>{signed(v)}</dd></div>
                  ))}
                </dl>
              )}
              <div className={`mst-now-total ${now.balance < -0.004 ? 'neg' : ''}`}>
                <span>{t('merchantStatement.now.balance', 'Balance now')}</span><b>{signed(now.balance)}</b>
              </div>
              <p className="mst-muted small">{t('driverStatement.now_hint', 'Cash is collected in Cashflow › Driver cash; pay is closed in Cashflow › Driver pay.')}</p>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
