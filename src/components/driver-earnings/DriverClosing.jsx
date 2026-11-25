/*
 * Driver Earnings › Closing: every driver's open balance, one driver's open items (the cash on
 * delivery they hold, commissions, expenses, adjustments), closing them with the money that changes
 * hands, and the statements of past closings (lib/driver-settlements.js on the server).
 * Signs as on the server: + = the driver owes the company. Closing and undoing are admin only.
 */
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import i18n from '../../i18n';
import { AuthContext } from '../../context/AuthContext';
import { formatServerDate } from '../../lib/dates';
import { useConfirm } from '../ConfirmDialog';
import { pdfLang } from '../reports/reportLabels';
import { nameOf } from '../../lib/downloadName';
import './DriverClosing.css';
import { useWarehouses } from '../warehouses/WarehousePicker';

const API_URL = import.meta.env.VITE_API_URL || '/api';
const KIND_FALLBACK = {
  carried: 'Carried from the last closing', cod: 'COD collected', delivery: 'Delivery commission', pickup: 'Pickup commission',
  bonus: 'Bonus', incentive: 'Incentive', extra: 'Extra pay', tip: 'Tip', penalty: 'Penalty', expense: 'Expense paid by the driver',
  advance: 'Advance', deduction: 'Deduction', credit: 'Credit to the driver',
};
const CATEGORIES = ['fuel', 'toll', 'parking', 'maintenance', 'other'];
const CATEGORY_FALLBACK = { fuel: 'Fuel', toll: 'Toll', parking: 'Parking', maintenance: 'Maintenance', other: 'Other' };
const ADJ_KINDS = ['advance', 'deduction', 'credit'];
const METHODS = ['cash', 'bank_transfer', 'other'];
const METHOD_FALLBACK = { cash: 'Cash', bank_transfer: 'Bank transfer', other: 'Other' };
const VEHICLES = ['motorcycle', 'car', 'van', 'truck', 'bicycle'];
const today = () => new Date().toISOString().slice(0, 10);

export async function download(path, fallbackName, expectType, body) {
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

/* The statement PDF's words, in the user's language (Hindi, Japanese, Chinese use English: no font) */
export function closingPdfLabels(lang) {
  const t = i18n.getFixedT(pdfLang(lang));
  const ph = (n) => `{{${n}}}`;
  const pick = (keys, prefix, fallback) => Object.fromEntries(keys.map(k => [k, t(`${prefix}.${k}`, fallback(k))]));
  return {
    title: t('driverClosing.pdf.title', 'Driver closing'),
    since: t('driverClosing.pdf.since', 'Since the closing of {{date}}', { date: ph('date') }),
    first: t('driverClosing.pdf.first', 'First closing'),
    closed_on: t('driverClosing.pdf.closed_on', 'Closed on {{date}}', { date: ph('date') }),
    voided: t('driverClosing.pdf.voided', 'Undone on {{date}}', { date: ph('date') }),
    lines: t('driverClosing.pdf.lines', 'What this closing settles'),
    empty: t('driverClosing.pdf.empty', 'Nothing was open'),
    notes: t('driverClosing.notes', 'Notes'),
    footer: t('driverClosing.pdf.footer', 'Made {{date}} · Page {{page}} of {{pages}}', { date: ph('date'), page: ph('page'), pages: ph('pages') }),
    box: pick(['carried', 'cod', 'earnings', 'expenses', 'adjustments', 'net', 'received', 'carried_forward'], 'driverClosing.box',
      k => ({ carried: 'Carried in', cod: 'COD collected', earnings: 'Commissions', expenses: 'Expenses', adjustments: 'Adjustments', net: 'Net due', received: 'Settled now', carried_forward: 'Carried to the next closing' }[k])),
    net: { driver_pays: t('driverClosing.dir.driver_pays', 'The driver pays the company'), company_pays: t('driverClosing.dir.company_pays', 'The company pays the driver') },
    received: { from_driver: t('driverClosing.received.from_driver', 'Received from the driver'), to_driver: t('driverClosing.received.to_driver', 'Paid to the driver') },
    carried: {
      driver_owes: t('driverClosing.carried.driver_owes', 'The driver still owes this'),
      company_owes: t('driverClosing.carried.company_owes', 'The company still owes this'),
      none: t('driverClosing.carried.none', 'Nothing carried'),
    },
    col: pick(['date', 'line', 'driver_owes', 'owed_to_driver', 'total'], 'driverClosing.col',
      k => ({ date: 'Date', line: 'Line', driver_owes: 'Driver owes', owed_to_driver: 'Owed to driver', total: 'Total' }[k])),
    kind: pick(Object.keys(KIND_FALLBACK), 'driverClosing.kind', k => KIND_FALLBACK[k]),
    method: pick(METHODS, 'driverClosing.method', k => METHOD_FALLBACK[k]),
    category: pick(CATEGORIES, 'driverClosing.category', k => CATEGORY_FALLBACK[k]),
    sign: { driver: t('driverClosing.sign.driver', 'Driver'), received_by: t('driverClosing.sign.received_by', 'For the company') },
    vehicle: pick(VEHICLES, 'drivers.vehicle', k => k.charAt(0).toUpperCase() + k.slice(1)),
    // The rule each line was paid by (release 2.1f-b, D111, D114)
    rule: {
      km: t('driverClosing.rule.km', '{{km}} km × {{rate}}', { km: ph('km'), rate: ph('rate') }),
      pct: t('driverClosing.rule.pct', '{{rate}}% of {{fee}}', { rate: ph('rate'), fee: ph('fee') }),
      week_bonus: t('driverClosing.rule.week_bonus', '{{count}} deliveries in the week', { count: ph('count') }),
      repay: t('driverClosing.rule.repay', '{{now}} of {{total}}, {{left}} left', { now: ph('now'), total: ph('total'), left: ph('left') }),
    },
    // This period, who paid whom, and the expenses with who paid each (Velora, Nov 16 2026)
    summary: {
      title: t('driverClosing.summary.title', 'This period'),
      deliveries: t('driverClosing.summary.deliveries', 'Deliveries'),
      pickups: t('driverClosing.summary.pickups', 'Pickups'),
      failed: t('driverClosing.summary.failed', 'Failed attempts'),
      returned: t('driverClosing.summary.returned', 'Returns'),
      cod: t('driverClosing.summary.cod', 'COD taken'),
      cod_orders: t('driverClosing.summary.cod_orders', 'Orders: {{count}}', { count: ph('count') }),
      handed_in: t('driverClosing.summary.handed_in', 'Handed in'),
      handed_count: t('driverClosing.summary.handed_count', 'Times: {{count}}', { count: ph('count') }),
    },
    settle: {
      driver_paid: t('driverClosing.settle.driver_paid', 'The driver paid the company {{amount}}', { amount: ph('amount') }),
      company_paid: t('driverClosing.settle.company_paid', 'The company paid the driver {{amount}}', { amount: ph('amount') }),
      nothing: t('driverClosing.settle.nothing', 'Nothing was paid in this closing'),
      ref: t('driverClosing.settle.ref', 'Reference {{ref}}', { ref: ph('ref') }),
    },
    expenses: {
      title: t('driverClosing.expenses.title', 'Expenses'),
      what: t('driverClosing.expenses.what', 'What for'),
      paid_by: t('driverClosing.expenses.paid_by', 'Paid by'),
      amount: t('driverClosing.expenses.amount', 'Amount'),
      by_driver: t('driverClosing.expenses.by_driver', 'The driver'),
      by_company: t('driverClosing.expenses.by_company', 'The company'),
      company_note: t('driverClosing.expenses.company_note', 'Expenses the company paid are recorded here and are not in the balance.'),
    },
  };
}

export default function DriverClosing({ initialDriver = '', onChange }) {
  const { t, i18n: inst } = useTranslation();
  const lang = inst.resolvedLanguage || inst.language;
  const { user, tenant } = useContext(AuthContext);
  const isAdmin = user?.role === 'admin';
  const currency = tenant?.currency || 'AED';
  const { confirm, confirmDialog } = useConfirm();

  const [driverId, setDriverId] = useState(String(initialDriver || ''));
  const [statementId, setStatementId] = useState(null);
  const [overview, setOverview] = useState(null);
  const [recent, setRecent] = useState([]);
  const [preview, setPreview] = useState(null);
  const [history, setHistory] = useState([]);
  const [companyExpenses, setCompanyExpenses] = useState([]);
  const [statement, setStatement] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [dialog, setDialog] = useState(null); // expense | adjustment | close | void
  const seq = useRef(0);

  const amount = (v) => `${currency} ${Math.abs(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // the left to right mark keeps the minus in front of the amount on right to left pages
  const signed = (v) => (Number(v) < 0 ? `\u200e- ${amount(v)}` : amount(v));
  const when = (v, time = false) => (v ? formatServerDate(v, time ? { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short', year: 'numeric' }, lang) : '');
  const balanceText = (v) => (Number(v) > 0.004 ? t('driverClosing.owes', { amount: amount(v), defaultValue: 'Owes {{amount}}' })
    : Number(v) < -0.004 ? t('driverClosing.is_owed', { amount: amount(v), defaultValue: 'Is owed {{amount}}' })
      : t('driverClosing.settled', 'Settled'));
  const tone = (v) => (Number(v) > 0.004 ? 'owes' : Number(v) < -0.004 ? 'owed' : 'zero');
  const kindLabel = (k) => t(`driverClosing.kind.${k}`, KIND_FALLBACK[k] || k);
  const say = (msg) => { setFlash(msg); setTimeout(() => setFlash(''), 4000); };

  /* ── Loading ── */
  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true); setError('');
    try {
      if (statementId) {
        const r = await api.get(`/driver-settlements/${statementId}`);
        if (mine !== seq.current) return;
        if (r.success) setStatement(r.data); else setError(r.message);
      } else if (driverId) {
        const [p, h, x] = await Promise.all([
          api.get(`/driver-settlements/open/${driverId}`),
          api.get('/driver-settlements', { params: { driver_id: driverId, limit: 50 } }),
          api.get('/driver-settlements/expenses', { params: { driver_id: driverId, open: 1 } }),
        ]);
        if (mine !== seq.current) return;
        if (p.success) setPreview(p.data); else setError(p.message);
        setHistory(h.success ? h.data : []);
        setCompanyExpenses(x.success ? x.data.filter(e => e.paid_by === 'company') : []);
      } else {
        const [o, c] = await Promise.all([api.get('/driver-settlements/open'), api.get('/driver-settlements', { params: { limit: 15 } })]);
        if (mine !== seq.current) return;
        if (o.success) setOverview(o.data); else setError(o.message);
        setRecent(c.success ? c.data : []);
      }
    } catch {
      if (mine === seq.current) setError(t('driverClosing.load_failed', 'Couldn’t load closings. Please try again.'));
    }
    if (mine === seq.current) setLoading(false);
  }, [driverId, statementId, t]);
  useEffect(() => { load(); }, [load]);

  const openDriver = (id) => { setStatementId(null); setDriverId(String(id || '')); };
  const openStatement = (id) => setStatementId(id);
  const back = () => { if (statementId) setStatementId(null); else setDriverId(''); };

  /* ── Exports ── */
  const exportPdf = async (id) => {
    const ok = await download(`/driver-settlements/${id}/pdf`, 'closing.pdf', 'application/pdf', { labels: closingPdfLabels(lang), lang: pdfLang(lang) }).catch(() => false);
    if (!ok) setError(t('driverClosing.export_failed', 'Couldn’t make the file. Please try again.'));
  };
  const exportCsv = async (id) => {
    const ok = await download(`/driver-settlements/${id}/csv`, 'closing.csv', 'text/csv').catch(() => false);
    if (!ok) setError(t('driverClosing.export_failed', 'Couldn’t make the file. Please try again.'));
  };

  /* ── Removing an open expense or adjustment ── */
  const removeItem = async (kind, id) => {
    const ok = await confirm({
      title: kind === 'expense' ? t('driverClosing.remove_expense', 'Remove this expense?') : t('driverClosing.remove_adjustment', 'Remove this adjustment?'),
      message: kind === 'adjustment' && preview?.adjustments.rows.find(a => a.id === id)?.kind === 'advance'
        ? t('driverClosing.remove_advance_note', 'The advance’s cash goes back into the wallet.')
        : t('driverClosing.remove_note', 'It won’t count in the driver’s balance. It stays in the records as removed.'),
      confirmLabel: t('driverClosing.remove', 'Remove'),
      tone: 'danger',
    });
    if (!ok) return;
    const r = await api.post(`/driver-settlements/${kind === 'expense' ? 'expenses' : 'adjustments'}/${id}/void`, {});
    if (r.success) { say(t('driverClosing.removed', 'Removed')); load(); onChange?.(); } else setError(r.message);
  };

  const pieces = (d) => [
    d.vehicle_type ? t(`drivers.vehicle.${d.vehicle_type}`, d.vehicle_type) : '', d.vehicle_plate, d.phone,
  ].filter(Boolean).join(' · ');

  return (
    <div className="dcl">
      {confirmDialog}
      {flash && <div className="dcl-flash" role="status">{flash}</div>}
      {error && <div className="dcl-error" role="alert">{error}</div>}

      {loading ? (
        <div className="dcl-loading"><div className="de-spinner" /></div>
      ) : statementId && statement ? (
        <Statement c={statement} back={back} t={t} amount={amount} signed={signed} when={when} kindLabel={kindLabel}
          isAdmin={isAdmin} onPdf={() => exportPdf(statement.id)} onCsv={() => exportCsv(statement.id)} onVoid={() => setDialog('void')} />
      ) : driverId && preview ? (
        /* ════════ One driver ════════ */
        <div className="dcl-card">
          <div className="dcl-head">
            <button type="button" className="dcl-back" onClick={back}>{t('driverClosing.back', 'All drivers')}</button>
            <div className="dcl-name">
              <h3>{preview.driver.full_name}</h3>
              <span>{pieces(preview.driver)}</span>
            </div>
            <div className={`dcl-balance ${tone(preview.net)}`}>
              <span>{t('driverClosing.balance_now', 'Balance now')}</span>
              <b>{balanceText(preview.net)}</b>
            </div>
          </div>
          <div className="dcl-actions">
            <button type="button" className="dcl-btn" onClick={() => setDialog('expense')}>{t('driverClosing.add_expense', 'Add expense')}</button>
            <button type="button" className="dcl-btn" onClick={() => setDialog('adjustment')}>{t('driverClosing.add_adjustment', 'Add adjustment')}</button>
            {isAdmin && (
              <button type="button" className="dcl-btn dcl-btn-dark" disabled={preview.empty} onClick={() => setDialog('close')}>
                {t('driverClosing.close_now', 'Close now')}
              </button>
            )}
          </div>
          {preview.earlier_earnings.count > 0 && (
            <p className="dcl-note">{t('driverClosing.earlier_note', { count: preview.earlier_earnings.count, amount: amount(preview.earlier_earnings.total), defaultValue: '{{count}} earnings from before closings started ({{amount}}) are left out. Mark them paid on the Per Driver tab if they were settled.' })}</p>
          )}
          {preview.empty ? (
            <div className="dcl-empty">{t('driverClosing.nothing_open', 'Nothing is open for this driver.')}</div>
          ) : (
            <OpenItems p={preview} t={t} amount={amount} signed={signed} when={when} kindLabel={kindLabel} onRemove={removeItem} />
          )}
          {companyExpenses.length > 0 && (
            <div className="dcl-section">
              <h4>{t('driverClosing.company_expenses', 'Expenses the company paid (recorded only, not in the balance)')}</h4>
              <table className="dcl-table"><tbody>
                {companyExpenses.map(x => (
                  <tr key={x.id}>
                    <td className="nowrap">{when(x.spent_on)}</td>
                    <td>{t(`driverClosing.category.${x.category}`, CATEGORY_FALLBACK[x.category] || x.category)}{x.notes ? ` · ${x.notes}` : ''}</td>
                    <td className="num">{amount(x.amount)}</td>
                    <td className="act"><button type="button" className="dcl-link danger" onClick={() => removeItem('expense', x.id)}>{t('driverClosing.remove', 'Remove')}</button></td>
                  </tr>
                ))}
              </tbody></table>
            </div>
          )}
          <History rows={history} t={t} amount={amount} signed={signed} when={when} onOpen={openStatement} onPdf={exportPdf} onCsv={exportCsv} />
        </div>
      ) : overview ? (
        /* ════════ Every driver ════════ */
        <>
          <div className="dcl-card">
            <div className="dcl-card-head">
              <h3>{t('driverClosing.open_title', 'Open balances')}</h3>
              <p>{t('driverClosing.open_sub', 'What each driver owes the company, or is owed, since their last closing: cash on delivery held, commissions, expenses and adjustments.')}</p>
            </div>
            {overview.length === 0 ? <div className="dcl-empty">{t('driverClosing.no_drivers', 'No drivers yet.')}</div> : (
              <div className="dcl-scroll">
                <table className="dcl-table">
                  <thead>
                    <tr>
                      <th>{t('driverClosing.col.driver', 'Driver')}</th>
                      <th className="num">{t('driverClosing.box.carried', 'Carried in')}</th>
                      <th className="num">{t('driverClosing.col.cod_held', 'COD held')}</th>
                      <th className="num">{t('driverClosing.box.earnings', 'Commissions')}</th>
                      <th className="num">{t('driverClosing.box.expenses', 'Expenses')}</th>
                      <th className="num">{t('driverClosing.box.adjustments', 'Adjustments')}</th>
                      <th>{t('driverClosing.col.balance', 'Balance')}</th>
                      <th>{t('driverClosing.col.last_closing', 'Last closing')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.map(d => (
                      <tr key={d.id}>
                        <td><button type="button" className="dcl-link strong" onClick={() => openDriver(d.id)}>{d.full_name}</button></td>
                        <td className="num">{d.carried ? signed(d.carried) : '—'}</td>
                        <td className="num">{d.cod.count ? <>{amount(d.cod.total)} <small>({d.cod.count})</small></> : '—'}</td>
                        <td className="num">{d.earnings.count ? amount(d.earnings.total) : '—'}</td>
                        <td className="num">{d.expenses.count ? amount(d.expenses.total) : '—'}</td>
                        <td className="num">{d.adjustments.count ? signed(d.adjustments.total) : '—'}</td>
                        <td><span className={`dcl-chip ${tone(d.net)}`}>{balanceText(d.net)}</span></td>
                        <td className="nowrap muted">{d.last_closing ? when(d.last_closing.created_at) : t('driverClosing.never', 'Never')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {recent.length > 0 && (
            <div className="dcl-card">
              <History rows={recent} withDriver title={t('driverClosing.recent', 'Recent closings')} t={t} amount={amount} signed={signed} when={when}
                onOpen={openStatement} onPdf={exportPdf} onCsv={exportCsv} />
            </div>
          )}
        </>
      ) : null}

      {dialog === 'expense' && preview && (
        <ExpenseDialog t={t} driver={preview.driver} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); say(t('driverClosing.expense_added', 'Expense added')); load(); }} />
      )}
      {dialog === 'adjustment' && preview && (
        <AdjustmentDialog t={t} driver={preview.driver} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); say(t('driverClosing.adjustment_added', 'Adjustment added')); load(); }} />
      )}
      {dialog === 'close' && preview && (
        <CloseDialog t={t} p={preview} amount={amount} signed={signed} kindLabel={kindLabel} onClose={() => setDialog(null)}
          onChanged={() => { setDialog(null); load(); }}
          onClosed={(c) => { setDialog(null); say(t('driverClosing.closed', { number: c.number, defaultValue: 'Closing {{number}} recorded' })); setStatementId(c.id); onChange?.(); }} />
      )}
      {dialog === 'void' && statement && (
        <VoidDialog t={t} c={statement} onClose={() => setDialog(null)}
          onDone={() => { setDialog(null); say(t('driverClosing.voided', { number: statement.number, defaultValue: 'Closing {{number}} undone' })); load(); onChange?.(); }} />
      )}
    </div>
  );
}

/* What a closing would settle now */
function OpenItems({ p, t, amount, signed, when, kindLabel, onRemove }) {
  const byType = Object.entries(p.earnings.by_type || {});
  return (
    <div className="dcl-open">
      {p.carried !== 0 && (
        <div className="dcl-section">
          <h4>{kindLabel('carried')}</h4>
          <div className="dcl-row-line"><span>{p.last_closing ? `DS-${p.last_closing.id} · ${when(p.last_closing.created_at)}` : ''}</span><b>{signed(p.carried)}</b></div>
        </div>
      )}
      {p.cod.orders.length > 0 && (
        <div className="dcl-section">
          <h4>{t('driverClosing.cod_title', { count: p.cod.orders.length, defaultValue: 'Cash on delivery held ({{count}})' })}<span>{amount(p.cod.total)}</span></h4>
          <table className="dcl-table"><tbody>
            {p.cod.orders.map(o => (
              <tr key={o.id}>
                <td className="nowrap">{when(o.delivered_at, true)}</td>
                <td><Link className="dcl-link" to={`/orders/${o.id}`}>{o.order_number}</Link> <span className="muted">{o.recipient_name}</span></td>
                <td className="num">{amount(o.amount)}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
      {p.earnings.rows.length > 0 && (
        <div className="dcl-section">
          <h4>{t('driverClosing.earnings_title', { count: p.earnings.rows.length, defaultValue: 'Commissions ({{count}})' })}<span>{amount(p.earnings.total)}</span></h4>
          <div className="dcl-types">
            {byType.map(([k, v]) => <span key={k} className={`dcl-type ${k === 'penalty' ? 'neg' : ''}`}>{kindLabel(k)}: {signed(v)}</span>)}
          </div>
          <details className="dcl-details">
            <summary>{t('driverClosing.show_rows', 'Show each one')}</summary>
            <table className="dcl-table"><tbody>
              {p.earnings.rows.map(e => (
                <tr key={e.id}>
                  <td className="nowrap">{when(e.created_at, true)}</td>
                  <td>{kindLabel(e.earning_type)}{e.order_number ? <> · <Link className="dcl-link" to={`/orders/${e.order_id}`}>{e.order_number}</Link></> : (e.notes ? ` · ${e.notes}` : '')}</td>
                  <td className="num">{signed(e.earning_type === 'penalty' ? -Math.abs(e.net_amount) : e.net_amount)}</td>
                </tr>
              ))}
            </tbody></table>
          </details>
        </div>
      )}
      {p.expenses.rows.length > 0 && (
        <div className="dcl-section">
          <h4>{t('driverClosing.expenses_title', { count: p.expenses.rows.length, defaultValue: 'Expenses paid by the driver ({{count}})' })}<span>{amount(p.expenses.total)}</span></h4>
          <table className="dcl-table"><tbody>
            {p.expenses.rows.map(x => (
              <tr key={x.id}>
                <td className="nowrap">{when(x.spent_on)}</td>
                <td>{t(`driverClosing.category.${x.category}`, CATEGORY_FALLBACK[x.category] || x.category)}{x.notes ? ` · ${x.notes}` : ''}{x.reference ? <span className="muted"> · {x.reference}</span> : null}</td>
                <td className="num">{amount(x.amount)}</td>
                <td className="act"><button type="button" className="dcl-link danger" onClick={() => onRemove('expense', x.id)}>{t('driverClosing.remove', 'Remove')}</button></td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
      {p.adjustments.rows.length > 0 && (
        <div className="dcl-section">
          <h4>{t('driverClosing.adjustments_title', { count: p.adjustments.rows.length, defaultValue: 'Adjustments ({{count}})' })}<span>{signed(p.adjustments.total)}</span></h4>
          <table className="dcl-table"><tbody>
            {p.adjustments.rows.map(a => (
              <tr key={a.id}>
                <td className="nowrap">{when(a.happened_on)}</td>
                <td>{kindLabel(a.kind)}{a.notes ? ` · ${a.notes}` : ''}</td>
                <td className="num">{signed(a.kind === 'credit' ? -a.amount : a.amount)}</td>
                <td className="act"><button type="button" className="dcl-link danger" onClick={() => onRemove('adjustment', a.id)}>{t('driverClosing.remove', 'Remove')}</button></td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
      <p className="dcl-sign-note">{t('driverClosing.balance_note', 'The balance adds the cash on delivery held, the amount carried in and adjustments, then takes off commissions and the expenses the driver paid.')}</p>
    </div>
  );
}

/* Past closings */
function History({ rows, withDriver = false, title, t, amount, signed, when, onOpen, onPdf, onCsv }) {
  return (
    <div className="dcl-section">
      <h4>{title || t('driverClosing.history', 'Past closings')}</h4>
      {rows.length === 0 ? <div className="dcl-empty small">{t('driverClosing.no_history', 'No closings yet.')}</div> : (
        <div className="dcl-scroll">
          <table className="dcl-table">
            <thead>
              <tr>
                <th>{t('driverClosing.col.closing', 'Closing')}</th>
                {withDriver && <th>{t('driverClosing.col.driver', 'Driver')}</th>}
                <th>{t('driverClosing.col.date', 'Date')}</th>
                <th className="num">{t('driverClosing.box.net', 'Net due')}</th>
                <th className="num">{t('driverClosing.box.received', 'Settled now')}</th>
                <th className="num">{t('driverClosing.box.carried_forward', 'Carried to the next closing')}</th>
                <th>{t('driverClosing.col.status', 'Status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id} className={r.status === 'voided' ? 'voided' : ''}>
                  <td><button type="button" className="dcl-link strong" onClick={() => onOpen(r.id)}>{r.number}</button></td>
                  {withDriver && <td>{r.driver_name}</td>}
                  <td className="nowrap">{when(r.created_at, true)}</td>
                  <td className="num">{signed(r.net_due)}</td>
                  <td className="num">{signed(r.amount_received)}</td>
                  <td className="num">{Number(r.carried_forward) ? signed(r.carried_forward) : '—'}</td>
                  <td><span className={`dcl-status ${r.status}`}>{r.status === 'voided' ? t('driverClosing.status.voided', 'Undone') : t('driverClosing.status.closed', 'Closed')}</span></td>
                  <td className="act nowrap">
                    <button type="button" className="dcl-link" onClick={() => onPdf(r.id)}>PDF</button>
                    <button type="button" className="dcl-link" onClick={() => onCsv(r.id)}>CSV</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="dcl-sign-note">{t('driverClosing.history_note', 'Net due and settled amounts with a minus were owed to or paid to the driver.')}</p>
    </div>
  );
}

/* One closing's statement */
function Statement({ c, back, t, amount, signed, when, kindLabel, isAdmin, onPdf, onCsv, onVoid }) {
  let owes = 0, owed = 0;
  for (const l of c.lines) { if (l.amount > 0) owes += l.amount; else owed -= l.amount; }
  return (
    <div className="dcl-card">
      <div className="dcl-head">
        <button type="button" className="dcl-back" onClick={back}>{t('driverClosing.back_driver', 'Back')}</button>
        <div className="dcl-name">
          <h3>{t('driverClosing.statement_title', { number: c.number, defaultValue: 'Closing {{number}}' })} · {c.driver.full_name}</h3>
          <span>
            {t('driverClosing.closed_by', { date: when(c.created_at, true), name: c.created_by_name || '', defaultValue: 'Closed {{date}} by {{name}}' })}
            {c.previous_at ? ` · ${t('driverClosing.since', { date: when(c.previous_at), defaultValue: 'since {{date}}' })}` : ''}
          </span>
        </div>
        <div className="dcl-actions inline">
          <button type="button" className="dcl-btn" onClick={onCsv}>CSV</button>
          <button type="button" className="dcl-btn dcl-btn-dark" onClick={onPdf}>{t('driverClosing.download_pdf', 'Download PDF')}</button>
          {isAdmin && c.can_void && <button type="button" className="dcl-btn danger" onClick={onVoid}>{t('driverClosing.undo', 'Undo')}</button>}
        </div>
      </div>
      {c.status === 'voided' && (
        <div className="dcl-voided">{t('driverClosing.voided_on', { date: when(c.voided_at, true), defaultValue: 'Undone {{date}}' })}{c.void_reason ? `: ${c.void_reason}` : ''}</div>
      )}
      <div className="dcl-boxes">
        {[['carried', signed(c.opening_balance)], ['cod', amount(c.cod_total)], ['earnings', amount(c.earnings_total)], ['expenses', amount(c.expenses_total)], ['adjustments', signed(c.adjustments_total)]].map(([k, v]) => (
          <div key={k} className="dcl-box"><span>{t(`driverClosing.box.${k}`, k)}</span><b>{v}</b></div>
        ))}
      </div>
      <div className="dcl-boxes big">
        <div className="dcl-box net">
          <span>{t('driverClosing.box.net', 'Net due')}</span><b>{amount(c.net_due)}</b>
          <small>{c.net_due >= 0 ? t('driverClosing.dir.driver_pays', 'The driver pays the company') : t('driverClosing.dir.company_pays', 'The company pays the driver')}</small>
        </div>
        <div className="dcl-box ok">
          <span>{t('driverClosing.box.received', 'Settled now')}</span><b>{amount(c.amount_received)}</b>
          <small>{[c.amount_received >= 0 ? t('driverClosing.received.from_driver', 'Received from the driver') : t('driverClosing.received.to_driver', 'Paid to the driver'),
            c.method ? t(`driverClosing.method.${c.method}`, METHOD_FALLBACK[c.method] || c.method) : '', c.reference].filter(Boolean).join(' · ')}</small>
        </div>
        <div className={`dcl-box ${c.carried_forward ? 'warn' : ''}`}>
          <span>{t('driverClosing.box.carried_forward', 'Carried to the next closing')}</span><b>{signed(c.carried_forward)}</b>
          <small>{c.carried_forward > 0 ? t('driverClosing.carried.driver_owes', 'The driver still owes this') : c.carried_forward < 0 ? t('driverClosing.carried.company_owes', 'The company still owes this') : t('driverClosing.carried.none', 'Nothing carried')}</small>
        </div>
      </div>
      <div className="dcl-scroll">
        <table className="dcl-table lines">
          <thead>
            <tr>
              <th>{t('driverClosing.col.date', 'Date')}</th>
              <th>{t('driverClosing.col.line', 'Line')}</th>
              <th className="num">{t('driverClosing.col.driver_owes', 'Driver owes')}</th>
              <th className="num">{t('driverClosing.col.owed_to_driver', 'Owed to driver')}</th>
            </tr>
          </thead>
          <tbody>
            {c.lines.map((l, i) => (
              <tr key={i}>
                <td className="nowrap">{when(l.happened_at)}</td>
                <td>
                  {kindLabel(l.kind)}
                  {l.order_number ? <> · <Link className="dcl-link" to={`/orders/${l.order_id}`}>{l.order_number}</Link></> : null}
                  {l.description && l.kind !== 'cod' ? <span className="muted"> · {l.kind === 'expense' ? l.description.replace(/^(fuel|toll|parking|maintenance|other)(: )?/, (m, cat) => `${t(`driverClosing.category.${cat}`, CATEGORY_FALLBACK[cat])}${m.endsWith(': ') ? ': ' : ''}`) : l.description}</span> : null}
                </td>
                <td className="num">{l.amount > 0 ? amount(l.amount) : ''}</td>
                <td className="num ok">{l.amount < 0 ? amount(l.amount) : ''}</td>
              </tr>
            ))}
            <tr className="total">
              <td />
              <td>{t('driverClosing.col.total', 'Total')}</td>
              <td className="num">{amount(owes)}</td>
              <td className="num ok">{amount(owed)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {c.notes && <p className="dcl-note">{t('driverClosing.notes', 'Notes')}: {c.notes}</p>}
    </div>
  );
}

/* ── Dialogs ── */
function Modal({ title, onClose, children, footer }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="dcl-overlay" onClick={onClose}>
      <div className="dcl-modal" role="dialog" aria-modal="true" aria-label={title} onClick={e => e.stopPropagation()}>
        <div className="dcl-modal-head"><h3>{title}</h3><button type="button" className="dcl-x" onClick={onClose} aria-label="×">×</button></div>
        <div className="dcl-modal-body">{children}</div>
        <div className="dcl-modal-foot">{footer}</div>
      </div>
    </div>
  );
}

function ExpenseDialog({ t, driver, onClose, onSaved }) {
  const [f, setF] = useState({ category: 'fuel', amount: '', spent_on: today(), paid_by: 'driver', reference: '', notes: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const save = async () => {
    if (!(Number(f.amount) > 0)) { setErr(t('driverClosing.amount_needed', 'Enter an amount more than 0.')); return; }
    setBusy(true);
    const r = await api.post('/driver-settlements/expenses', { ...f, driver_id: driver.id, amount: Number(f.amount) }).catch(() => null);
    setBusy(false);
    if (r?.success) onSaved(); else setErr(r?.message || t('driverClosing.save_failed', 'Couldn’t save. Please try again.'));
  };
  return (
    <Modal title={t('driverClosing.add_expense_for', { name: driver.full_name, defaultValue: 'Add expense for {{name}}' })} onClose={onClose}
      footer={<><button type="button" className="dcl-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="dcl-btn dcl-btn-dark" disabled={busy} onClick={save}>{t('driverClosing.add_expense', 'Add expense')}</button></>}>
      {err && <div className="dcl-error" role="alert">{err}</div>}
      <div className="dcl-grid">
        <label><span>{t('driverClosing.f.type', 'Type')}</span>
          <select value={f.category} onChange={e => set('category', e.target.value)}>
            {CATEGORIES.map(c => <option key={c} value={c}>{t(`driverClosing.category.${c}`, CATEGORY_FALLBACK[c])}</option>)}
          </select></label>
        <label><span>{t('driverClosing.f.amount', 'Amount')}</span>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={f.amount} onChange={e => set('amount', e.target.value)} autoFocus /></label>
        <label><span>{t('driverClosing.f.date', 'Date')}</span>
          <input type="date" value={f.spent_on} max={today()} onChange={e => set('spent_on', e.target.value)} /></label>
        <label><span>{t('driverClosing.f.receipt', 'Receipt number')}</span>
          <input type="text" maxLength={100} value={f.reference} onChange={e => set('reference', e.target.value)} /></label>
      </div>
      <fieldset className="dcl-choice">
        <legend>{t('driverClosing.f.paid_by', 'Who paid')}</legend>
        {[['driver', t('driverClosing.paid_by.driver', 'The driver'), t('driverClosing.paid_by.driver_desc', 'Paid from their pocket or the cash they hold: taken off what they owe at closing.')],
          ['company', t('driverClosing.paid_by.company', 'The company'), t('driverClosing.paid_by.company_desc', 'Fuel card or company account: recorded only, not in the driver’s balance.')]].map(([v, l, d]) => (
          <label key={v} className={f.paid_by === v ? 'on' : ''}>
            <input type="radio" name="paid_by" value={v} checked={f.paid_by === v} onChange={() => set('paid_by', v)} />
            <span><b>{l}</b><small>{d}</small></span>
          </label>
        ))}
      </fieldset>
      <label className="dcl-full"><span>{t('driverClosing.notes', 'Notes')}</span>
        <input type="text" maxLength={500} value={f.notes} onChange={e => set('notes', e.target.value)} /></label>
    </Modal>
  );
}

function AdjustmentDialog({ t, driver, onClose, onSaved }) {
  const [f, setF] = useState({ kind: 'advance', amount: '', happened_on: today(), method: 'cash', notes: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const save = async () => {
    if (!(Number(f.amount) > 0)) { setErr(t('driverClosing.amount_needed', 'Enter an amount more than 0.')); return; }
    setBusy(true);
    const r = await api.post('/driver-settlements/adjustments', { ...f, driver_id: driver.id, amount: Number(f.amount), method: f.kind === 'advance' ? f.method : null }).catch(() => null);
    setBusy(false);
    if (r?.success) onSaved(); else setErr(r?.message || t('driverClosing.save_failed', 'Couldn’t save. Please try again.'));
  };
  const DESC = {
    advance: t('driverClosing.adj.advance_desc', 'Cash given to the driver now. It leaves the wallet today and comes back at their next closing.'),
    deduction: t('driverClosing.adj.deduction_desc', 'Money the driver owes, like damage or a fine.'),
    credit: t('driverClosing.adj.credit_desc', 'Money the company owes the driver, like something they paid for the company.'),
  };
  return (
    <Modal title={t('driverClosing.add_adjustment_for', { name: driver.full_name, defaultValue: 'Add adjustment for {{name}}' })} onClose={onClose}
      footer={<><button type="button" className="dcl-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="dcl-btn dcl-btn-dark" disabled={busy} onClick={save}>{t('driverClosing.add_adjustment', 'Add adjustment')}</button></>}>
      {err && <div className="dcl-error" role="alert">{err}</div>}
      <fieldset className="dcl-choice">
        <legend>{t('driverClosing.f.type', 'Type')}</legend>
        {ADJ_KINDS.map(k => (
          <label key={k} className={f.kind === k ? 'on' : ''}>
            <input type="radio" name="kind" value={k} checked={f.kind === k} onChange={() => set('kind', k)} />
            <span><b>{t(`driverClosing.kind.${k}`, KIND_FALLBACK[k])}</b><small>{DESC[k]}</small></span>
          </label>
        ))}
      </fieldset>
      <div className="dcl-grid">
        <label><span>{t('driverClosing.f.amount', 'Amount')}</span>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={f.amount} onChange={e => set('amount', e.target.value)} autoFocus /></label>
        <label><span>{t('driverClosing.f.date', 'Date')}</span>
          <input type="date" value={f.happened_on} max={today()} onChange={e => set('happened_on', e.target.value)} /></label>
        {f.kind === 'advance' && (
          <label><span>{t('driverClosing.f.method', 'Payment method')}</span>
            <select value={f.method} onChange={e => set('method', e.target.value)}>
              {METHODS.map(m => <option key={m} value={m}>{t(`driverClosing.method.${m}`, METHOD_FALLBACK[m])}</option>)}
            </select></label>
        )}
      </div>
      <label className="dcl-full"><span>{t('driverClosing.notes', 'Notes')}</span>
        <input type="text" maxLength={500} value={f.notes} onChange={e => set('notes', e.target.value)} /></label>
    </Modal>
  );
}

function CloseDialog({ t, p, amount, signed, kindLabel, onClose, onClosed, onChanged }) {
  const [dir, setDir] = useState(p.net >= 0 ? 'driver_pays' : 'company_pays');
  const [value, setValue] = useState(Math.abs(p.net).toFixed(2));
  const [method, setMethod] = useState('cash');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Cash paid or received now goes through a hub (release 2.1c, D93): asked when the company has several
  const hubs = useWarehouses();
  const [hub, setHub] = useState('');
  const cashMoves = method === 'cash' && Number(value) > 0;
  const hubNeeded = cashMoves && (hubs?.length || 0) > 1;
  const received = (dir === 'driver_pays' ? 1 : -1) * (Number(value) || 0);
  const carried = Math.round((p.net - received) * 100) / 100;
  const submit = async () => {
    if (value === '' || !Number.isFinite(Number(value)) || Number(value) < 0) { setErr(t('driverClosing.amount_needed_zero', 'Enter the amount settled now (0 or more).')); return; }
    if (hubNeeded && !hub) { setErr(t('hubCash.hub_needed', 'Choose the hub the cash goes through.')); return; }
    setBusy(true); setErr('');
    const r = await api.post(`/driver-settlements/close/${p.driver.id}`, { amount_received: received, method, reference, notes, token: p.token,
      ...(cashMoves && hub ? { warehouse_id: Number(hub) } : {}) }).catch(() => null);
    setBusy(false);
    if (r?.success) onClosed(r.data);
    else if (r?.code === 'CHANGED') { setErr(r.message); setTimeout(onChanged, 1800); }
    else setErr(r?.message || t('driverClosing.save_failed', 'Couldn’t save. Please try again.'));
  };
  const rows = [
    ['carried', p.carried, p.carried !== 0],
    ['cod', p.cod.total, p.cod.orders.length > 0],
    ['earnings', -p.earnings.total, p.earnings.rows.length > 0],
    ['expenses', -p.expenses.total, p.expenses.rows.length > 0],
    ['adjustments', p.adjustments.total, p.adjustments.rows.length > 0],
  ].filter(r => r[2]);
  return (
    <Modal title={t('driverClosing.close_title', { name: p.driver.full_name, defaultValue: 'Close {{name}}' })} onClose={onClose}
      footer={<><button type="button" className="dcl-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="dcl-btn dcl-btn-dark" disabled={busy} onClick={submit}>{t('driverClosing.close_confirm', 'Close and record')}</button></>}>
      {err && <div className="dcl-error" role="alert">{err}</div>}
      <p className="dcl-muted">{t('driverClosing.close_intro', 'Everything open is settled in this closing. The driver and the company each keep a statement.')}</p>
      <table className="dcl-table sums"><tbody>
        {rows.map(([k, v]) => (
          <tr key={k}><td>{k === 'carried' ? kindLabel('carried') : t(`driverClosing.box.${k}`, k)}</td><td className="num">{signed(v)}</td></tr>
        ))}
        <tr className="total"><td>{t('driverClosing.box.net', 'Net due')}</td><td className="num">{signed(p.net)}</td></tr>
      </tbody></table>
      <p className="dcl-muted small">{p.net >= 0 ? t('driverClosing.dir.driver_pays', 'The driver pays the company') : t('driverClosing.dir.company_pays', 'The company pays the driver')}</p>
      <fieldset className="dcl-choice row">
        <legend>{t('driverClosing.f.direction', 'Money that changes hands now')}</legend>
        {[['driver_pays', t('driverClosing.dir.driver_pays', 'The driver pays the company')], ['company_pays', t('driverClosing.dir.company_pays', 'The company pays the driver')]].map(([v, l]) => (
          <label key={v} className={dir === v ? 'on' : ''}>
            <input type="radio" name="dir" value={v} checked={dir === v} onChange={() => setDir(v)} />
            <span><b>{l}</b></span>
          </label>
        ))}
      </fieldset>
      <div className="dcl-grid">
        <label><span>{t('driverClosing.f.settled', 'Amount settled now')}</span>
          <input type="number" min="0" step="0.01" inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} /></label>
        <label><span>{t('driverClosing.f.method', 'Payment method')}</span>
          <select value={method} onChange={e => setMethod(e.target.value)}>
            {METHODS.map(m => <option key={m} value={m}>{t(`driverClosing.method.${m}`, METHOD_FALLBACK[m])}</option>)}
          </select></label>
        {hubNeeded && (
          <label><span>{t('hubCash.which_hub', 'Which hub')}</span>
            <select value={hub} onChange={e => setHub(e.target.value)}>
              <option value="">{t('driverCash.choose_hub', 'Choose the hub')}</option>
              {hubs.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
            </select></label>
        )}
        <label><span>{t('driverClosing.f.reference', 'Reference')}</span>
          <input type="text" maxLength={100} value={reference} onChange={e => setReference(e.target.value)} placeholder={t('driverClosing.f.reference_ph', 'Receipt or transfer number')} /></label>
        <label><span>{t('driverClosing.notes', 'Notes')}</span>
          <input type="text" maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      </div>
      <div className={`dcl-carried ${carried > 0.004 ? 'owes' : carried < -0.004 ? 'owed' : ''}`}>
        <span>{t('driverClosing.box.carried_forward', 'Carried to the next closing')}</span>
        <b>{signed(carried)}</b>
        <small>{carried > 0.004 ? t('driverClosing.carried.driver_owes', 'The driver still owes this') : carried < -0.004 ? t('driverClosing.carried.company_owes', 'The company still owes this') : t('driverClosing.carried.none', 'Nothing carried')}</small>
      </div>
    </Modal>
  );
}

function VoidDialog({ t, c, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const r = await api.post(`/driver-settlements/${c.id}/void`, { reason }).catch(() => null);
    setBusy(false);
    if (r?.success) onDone(); else setErr(r?.message || t('driverClosing.save_failed', 'Couldn’t save. Please try again.'));
  };
  return (
    <Modal title={t('driverClosing.void_title', { number: c.number, defaultValue: 'Undo closing {{number}}?' })} onClose={onClose}
      footer={<><button type="button" className="dcl-btn" onClick={onClose}>{t('common.cancel', 'Cancel')}</button>
        <button type="button" className="dcl-btn danger" disabled={busy} onClick={submit}>{t('driverClosing.undo_confirm', 'Undo closing')}</button></>}>
      {err && <div className="dcl-error" role="alert">{err}</div>}
      <p className="dcl-muted">{t('driverClosing.void_body', 'Its cash on delivery, commissions, expenses and adjustments open again, and the wallet goes back. Only the driver’s latest closing can be undone.')}</p>
      <label className="dcl-full"><span>{t('driverClosing.f.reason', 'Why')}</span>
        <input type="text" maxLength={255} value={reason} onChange={e => setReason(e.target.value)} autoFocus /></label>
    </Modal>
  );
}
