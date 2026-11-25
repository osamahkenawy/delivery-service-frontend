/**
 * CreditNotes: Finance › Credit notes (/credit-notes, Nov 22 2026; owner: "add credit note module, nice and catchy, reflect
 * what we have there, and simple"). Every credit note the company made (from an invoice sheet, a merchant case or here) with
 * where it went: taken off the invoice while it was owed, back with the shipper's next payout, or paid back in a payout
 * (MPAY-n), and whether Zoho Books or QuickBooks has it. Three numbers on top (this month, with the next payouts, paid back),
 * four quick filters, a search, Export, and New credit note (admins): a shipper, one of their invoices, an amount up to what
 * is left on it, and a reason (one tap reasons). The invoice step has its own search and filters (Nov 22 2026, owner: "add
 * filter here ... catchy and nice and full"): when it was made, paid or not, failed deliveries, and a sort. GET /invoices/credit-notes, /invoices/credit-notes/options; making one is
 * POST /invoices/:id/credit-note, as on the invoice sheet.
 */
import { useState, useEffect, useCallback, useContext, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Plus, Page, Xmark, Search, PageMinus, Hourglass, HandCash, CheckCircle, WarningCircle, Check, NavArrowRight, SortDown, Calendar, Coins, Undo } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import { CashflowHeader } from './CashflowOverview';
import { formatServerDate } from '../lib/dates';
import { uiLang } from '../components/invoices/periodInvoiceDocs';
import useModalA11y from '../hooks/useModalA11y';
import './PeriodInvoices.css';
import './CreditNotes.css';

const API_BASE = import.meta.env.VITE_API_URL || '/api';
const FIRST_ROWS = 15;
const APP_NAME = { zoho_books: 'Zoho Books', quickbooks: 'QuickBooks' };
const REASONS = [
  ['late', 'Late delivery'], ['twice', 'Fee charged twice'], ['damaged', 'Damaged parcel'], ['price', 'Wrong price'], ['goodwill', 'Goodwill'],
];

export default function CreditNotes() {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { user, tenant } = useContext(AuthContext) || {};
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin';
  const cur = tenant?.currency || 'AED';
  const money = (v) => `${cur} ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const { toasts, showToast } = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/invoices/credit-notes');
      if (r?.success) { setData(r.data); setFailed(false); } else setFailed(true);
    } catch { setFailed(true); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = data?.rows || [];
  const app = data?.app ? APP_NAME[data.app] : null;
  const dateText = (at) => formatServerDate(at, { day: 'numeric', month: 'short', year: 'numeric' }, uiLang(lang));

  // The three numbers: this month (in the viewer's month), what goes back with the next payouts, what payouts paid back
  const sum = useMemo(() => {
    const now = new Date();
    const month = rows.filter(r => r.state !== 'void' && sameMonth(r.created_at, now));
    return {
      monthCount: month.length, monthAmount: month.reduce((s, r) => s + r.amount, 0),
      next: rows.reduce((s, r) => s + (r.state === 'void' ? 0 : r.next), 0), nextCount: rows.filter(r => r.state === 'next').length,
      back: rows.reduce((s, r) => s + (r.state === 'void' ? 0 : r.back), 0),
    };
  }, [rows]);
  const counts = useMemo(() => ({ all: rows.length, off: rows.filter(r => r.state === 'off').length, next: rows.filter(r => r.state === 'next').length, back: rows.filter(r => r.state === 'back').length }), [rows]);
  const shownAll = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(r => (filter === 'all' || r.state === filter)
      && (!s || [r.number, r.merchant, r.on?.number, r.on?.order_number, r.on?.period_number, r.reason].some(v => String(v || '').toLowerCase().includes(s))));
  }, [rows, filter, q]);
  const shown = showAll ? shownAll : shownAll.slice(0, FIRST_ROWS);

  const where = (r) => {
    if (r.state === 'void') return ['muted', t('creditNotes.state.void', 'Void')];
    if (r.state === 'next') return ['part', t('creditNotes.state.next', 'With the next payout')];
    if (r.state === 'back') return ['good', r.payout ? t('creditNotes.state.back', { n: r.payout, defaultValue: 'Paid back · MPAY-{{n}}' }) : t('creditNotes.state.back_plain', 'Paid back')];
    return ['issued', t('creditNotes.state.off', { inv: r.on?.number || '', defaultValue: 'Taken off {{inv}}' })];
  };

  const pdf = async (r) => {
    try {
      const res = await fetch(`${API_BASE}/invoices/${r.id}/pdf`, { headers: { Authorization: `Bearer ${localStorage.getItem('crm_token')}` } });
      if (!res.ok) throw new Error('pdf');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = `${r.number}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch { showToast(t('creditNotes.pdf_failed', 'Couldn’t make the PDF. Try again.'), 'error'); }
  };

  const exportCsv = () => {
    const head = ['Credit note', 'Date', 'Shipper', 'Invoice', 'Order', 'Reason', 'Amount', 'Off the invoice', 'Paid back', 'With the next payout', 'Payout'];
    const lines = shownAll.map(r => [r.number, String(r.created_at || '').slice(0, 10), r.merchant || '', r.on?.number || '', r.on?.order_number || '', r.reason || '', r.amount, r.off, r.back, r.next, r.payout ? `MPAY-${r.payout}` : '']);
    const csv = String.fromCharCode(0xFEFF) + [head, ...lines].map(l => l.map(v => (typeof v === 'number' ? String(v) : `"${String(v ?? '').replace(/"/g, '""')}"`)).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `credit-notes-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="cfo piv cnp">
      <Toast toasts={toasts} />
      <CashflowHeader current="/credit-notes" actions={(<>
        <button type="button" className="piv-btn" onClick={exportCsv} disabled={!shownAll.length}><Download width={16} height={16} /> {t('cashflowOverview.export', 'Export')}</button>
        {isAdmin && <button type="button" className="piv-btn primary" onClick={() => setCreating(true)} disabled={!data}><Plus width={16} height={16} /> {t('creditNotes.new', 'New credit note')}</button>}
      </>)} />

      {failed && <div className="piv-error" role="alert">{t('creditNotes.load_failed', 'Couldn’t load the credit notes.')} <button type="button" className="piv-link" onClick={load}>{t('common.retry', 'Retry')}</button></div>}

      {data && rows.length > 0 && (
        <section className="cnp-sum" aria-label={t('creditNotes.summary', 'Credit notes in short')}>
          <div className="cnp-tile">
            <span className="cnp-ico"><PageMinus width={20} height={20} /></span>
            <div><span className="cnp-k">{t('creditNotes.sum_month', 'This month')}</span>
              <b className="cnp-v">{money(sum.monthAmount)}</b>
              <span className="cnp-s">{t('creditNotes.sum_month_count', { count: sum.monthCount, defaultValue: '{{count}} credit notes' })}</span></div>
          </div>
          <div className={`cnp-tile ${sum.next > 0.004 ? 'warm' : ''}`}>
            <span className="cnp-ico"><Hourglass width={20} height={20} /></span>
            <div><span className="cnp-k">{t('creditNotes.sum_next', 'With the next payouts')}</span>
              <b className="cnp-v">{money(sum.next)}</b>
              <span className="cnp-s">{t('creditNotes.sum_next_sub', 'Goes back to shippers with their payout')}</span></div>
          </div>
          <div className="cnp-tile">
            <span className="cnp-ico good"><HandCash width={20} height={20} /></span>
            <div><span className="cnp-k">{t('creditNotes.sum_back', 'Paid back')}</span>
              <b className="cnp-v">{money(sum.back)}</b>
              <span className="cnp-s">{t('creditNotes.sum_back_sub', 'In payouts so far')}</span></div>
          </div>
        </section>
      )}

      {data && rows.length > 0 && (
        <div className="cnp-bar">
          <div className="cnp-filters" role="tablist" aria-label={t('creditNotes.filter', 'Show')}>
            {[['all', t('creditNotes.filter_all', 'All')], ['next', t('creditNotes.filter_next', 'Next payout')], ['back', t('creditNotes.filter_back', 'Paid back')], ['off', t('creditNotes.filter_off', 'Off invoices')]].map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={filter === k} className={`cnp-filter ${filter === k ? 'on' : ''}`} onClick={() => { setFilter(k); setShowAll(false); }}>
                {label}<span className="cnp-n">{counts[k]}</span>
              </button>
            ))}
          </div>
          <label className="cnp-search">
            <Search width={16} height={16} aria-hidden="true" />
            <input type="search" value={q} onChange={e => { setQ(e.target.value); setShowAll(false); }} placeholder={t('creditNotes.search', 'Search shipper, number or order')} aria-label={t('creditNotes.search', 'Search shipper, number or order')} />
          </label>
        </div>
      )}

      <section className="piv-card">
        {loading ? <div className="piv-muted piv-pad">{t('common.loading', 'Loading…')}</div>
          : !rows.length ? (
            <div className="piv-empty cnp-empty">
              <span className="cnp-empty-ico"><PageMinus width={28} height={28} /></span>
              <b>{t('creditNotes.empty_title', 'No credit notes yet')}</b>
              <p>{t('creditNotes.empty_sub', 'Give a shipper money back for a late delivery or a fee charged twice. It comes off their invoice, or back with their next payout.')}</p>
              {isAdmin && data && <button type="button" className="piv-btn primary" onClick={() => setCreating(true)}><Plus width={16} height={16} /> {t('creditNotes.new', 'New credit note')}</button>}
            </div>
          ) : !shownAll.length ? (
            <div className="piv-empty"><b>{t('creditNotes.none_match', 'Nothing matches')}</b></div>
          ) : (<>
            <div className="piv-scroll">
              <table className="piv-table cnp-table">
                <thead>
                  <tr>
                    <th>{t('creditNotes.col.note', 'Credit note')}</th>
                    <th>{t('creditNotes.col.shipper', 'Shipper')}</th>
                    <th>{t('creditNotes.col.on', 'On')}</th>
                    <th>{t('creditNotes.col.reason', 'Reason')}</th>
                    <th className="num">{t('creditNotes.col.amount', 'Amount')}</th>
                    <th>{t('creditNotes.col.where', 'Where it went')}</th>
                    {app && <th>{app}</th>}
                    <th><span className="piv-sr">{t('creditNotes.col.pdf', 'PDF')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(r => {
                    const [tone, label] = where(r);
                    return (
                      <tr key={r.id} className={r.state === 'void' ? 'cnp-void' : ''}>
                        <td className="cnp-td-note"><b className="cnp-num">{r.number}</b>
                          <div className="piv-muted">{dateText(r.created_at)}{r.made_by ? ` · ${t('creditNotes.by', { name: r.made_by, defaultValue: 'by {{name}}' })}` : ''}</div></td>
                        <td className="cnp-td-shipper"><b className="piv-merchant">{r.merchant || '·'}</b></td>
                        <td className="cnp-td-on"><span className="cnp-on">{r.on?.period_number || r.on?.number}</span>
                          {(r.on?.order_number || r.on?.period_number) && <div className="piv-muted cnp-nowrap">{r.on?.period_number ? r.on?.number : ''}{r.on?.period_number && r.on?.order_number ? ' · ' : ''}{r.on?.order_number || ''}</div>}</td>
                        <td className="cnp-reason cnp-td-reason" title={r.reason || ''}>{r.reason || <span className="piv-muted">·</span>}</td>
                        <td className="num cnp-td-amount"><b>{money(r.amount)}</b></td>
                        <td className="cnp-td-where"><span className={`piv-status ${tone}`}>{label}</span>
                          {r.state === 'next' && r.off > 0.004 && <div className="piv-muted">{t('creditNotes.split_off', { amount: money(r.off), defaultValue: '{{amount}} off the invoice' })}</div>}
                          {r.state === 'next' && r.back > 0.004 && <div className="piv-muted">{t('creditNotes.split_back', { amount: money(r.back), defaultValue: '{{amount}} paid back' })}</div>}</td>
                        {app && <td className="cnp-books cnp-td-books"><span className="cnp-books-app">{app}</span>{r.books === 'sent'
                          ? <span className="cnp-ok"><CheckCircle width={16} height={16} /> {t('creditNotes.books_sent', 'Sent')}</span>
                          : r.books === 'failed' ? <span className="cnp-bad"><WarningCircle width={16} height={16} /> {t('creditNotes.books_failed', 'Didn’t go')}</span>
                            : <span className="piv-muted">{t('creditNotes.books_wait', 'Waiting')}</span>}</td>}
                        <td className="piv-act cnp-td-pdf"><button type="button" className="piv-btn small ghost" onClick={() => pdf(r)} aria-label={t('creditNotes.pdf_of', { number: r.number, defaultValue: 'PDF of {{number}}' })}><Page width={14} height={14} /> {t('creditNotes.col.pdf', 'PDF')}</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {shownAll.length > FIRST_ROWS && (
              <div className="piv-more">
                <span>{showAll ? '' : t('creditNotes.more', { count: shownAll.length - FIRST_ROWS, defaultValue: '{{count}} more credit notes' })}</span>
                <button type="button" className="piv-link" onClick={() => setShowAll(v => !v)}>{showAll ? t('payouts.show_less', 'Show less') : t('payouts.show_all', 'Show all')}</button>
              </div>
            )}
          </>)}
      </section>

      <p className="piv-foot">{app
        ? t('creditNotes.footer_app', { app, defaultValue: 'A credit note comes off what the shipper owes: off the invoice while it is open, or back with their next payout when it was paid. {{app}} gets it by itself.' })
        : t('creditNotes.footer', 'A credit note comes off what the shipper owes: off the invoice while it is open, or back with their next payout when it was paid.')}</p>

      {creating && (
        <NewCreditDialog t={t} money={money} app={app} dateText={dateText} showToast={showToast}
          onClose={() => setCreating(false)} onDone={() => { setCreating(false); setFilter('all'); load(); }} />
      )}
    </div>
  );
}

function sameMonth(at, now) {
  const d = new Date(String(at || '').includes('T') ? at : `${String(at).replace(' ', 'T')}Z`);
  return !Number.isNaN(d.getTime()) && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
}

/** When an invoice was made, in the viewer's clock: 'week' (last 7 days), 'month' (this month), 'earlier' (before this month) */
function toDate(at) {
  const d = new Date(String(at || '').includes('T') ? at : `${String(at).replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}
const WHEN = {
  any: () => true,
  week: (d, now) => !!d && now - d < 7 * 86400000,
  month: (d, now) => !!d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth(),
  earlier: (d, now) => !!d && (d.getFullYear() < now.getFullYear() || (d.getFullYear() === now.getFullYear() && d.getMonth() < now.getMonth())),
};
/** Paid or not, from what the shipper paid on it (null when the server doesn't say) */
const payState = (x) => (x.paid == null ? null : x.paid >= x.total - 0.004 ? 'paid' : x.paid > 0.004 ? 'part' : 'open');
const STATUS = {
  any: () => true,
  owed: (x) => payState(x) === 'open' || payState(x) === 'part',
  paid: (x) => payState(x) === 'paid',
  failed: (x) => x.kind === 'failed_charge',
};
const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();

/** The search words in bold yellow */
function Hi({ text, q }) {
  const s = String(text ?? '');
  const k = q.trim().toLowerCase();
  const at = k ? s.toLowerCase().indexOf(k) : -1;
  if (at < 0) return s;
  return <>{s.slice(0, at)}<mark className="cnp-mark">{s.slice(at, at + k.length)}</mark>{s.slice(at + k.length)}</>;
}

/** Up and down arrows move between the rows of a list */
function arrowKeys(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const rows = [...e.currentTarget.querySelectorAll('[data-row]')];
  const at = rows.indexOf(document.activeElement);
  const next = rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))];
  if (next) { e.preventDefault(); next.focus(); }
}

/**
 * New credit note (admins), three steps: the shipper (search), the invoice (search by invoice, order or customer; when it was made;
 * paid or not, or failed deliveries; sorted newest, oldest or most to credit), then the amount and a reason. Once the invoice is picked
 * its card shows the total, what was paid, what was credited and what is left, and the dialog says where the money goes: off the
 * invoice while the shipper still owes on it, the rest back with their next payout.
 */
function NewCreditDialog({ t, money, app, dateText, showToast, onClose, onDone }) {
  const [shippers, setShippers] = useState(null);
  const [q, setQ] = useState('');
  const [clientId, setClientId] = useState('');
  const [invoices, setInvoices] = useState(null);
  const [invoiceId, setInvoiceId] = useState('');
  const [iq, setIq] = useState('');
  const [when, setWhen] = useState('any');
  const [status, setStatus] = useState('any');
  const [sort, setSort] = useState('new');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useModalA11y(true, () => !busy && onClose(), { closeOnEsc: !busy });
  const invSearch = useRef(null);

  useEffect(() => {
    api.get('/invoices/credit-notes/options').then(r => setShippers(r?.success ? r.data : [])).catch(() => setShippers([]));
  }, []);
  useEffect(() => {
    if (!clientId) { setInvoices(null); return; }
    setInvoices(null); setInvoiceId(''); setAmount(''); setIq(''); setWhen('any'); setStatus('any'); setSort('new');
    api.get(`/invoices/credit-notes/options?client_id=${clientId}`).then(r => {
      const list = r?.success ? r.data : [];
      setInvoices(list);
      if (list.length === 1) { setInvoiceId(String(list[0].id)); setAmount(String(list[0].room)); }
    }).catch(() => setInvoices([]));
  }, [clientId]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (shippers || []).filter(m => !s || String(m.name || '').toLowerCase().includes(s));
  }, [shippers, q]);
  const shipper = (shippers || []).find(m => String(m.id) === String(clientId));

  // The invoice filters: each chip counts what it would show with the other filters on
  const list = invoices || [];
  const hasPay = list.some(x => payState(x));
  const hasFailed = list.some(x => x.kind === 'failed_charge');
  const now = useMemo(() => new Date(), [invoices]); // eslint-disable-line react-hooks/exhaustive-deps
  const matchQ = useCallback((x) => {
    const s = iq.trim().toLowerCase();
    return !s || [x.number, x.order_number, x.period_number, x.customer].some(v => String(v || '').toLowerCase().includes(s));
  }, [iq]);
  const counts = useMemo(() => {
    const base = list.filter(matchQ);
    return {
      when: Object.fromEntries(Object.keys(WHEN).map(k => [k, base.filter(x => STATUS[status](x) && WHEN[k](toDate(x.at), now)).length])),
      status: Object.fromEntries(Object.keys(STATUS).map(k => [k, base.filter(x => WHEN[when](toDate(x.at), now) && STATUS[k](x)).length])),
    };
  }, [list, matchQ, when, status, now]);
  const shownInv = useMemo(() => {
    const out = list.filter(x => matchQ(x) && WHEN[when](toDate(x.at), now) && STATUS[status](x));
    const time = (x) => toDate(x.at)?.getTime() || 0;
    return out.sort(sort === 'old' ? (a, b) => time(a) - time(b) || a.id - b.id : sort === 'big' ? (a, b) => b.room - a.room || time(b) - time(a) : (a, b) => time(b) - time(a) || b.id - a.id);
  }, [list, matchQ, when, status, sort, now]);
  const filtering = !!iq.trim() || when !== 'any' || status !== 'any';
  const clearFilters = () => { setIq(''); setWhen('any'); setStatus('any'); invSearch.current?.focus(); };

  const inv = list.find(x => String(x.id) === String(invoiceId));
  const pickInvoice = (x) => { setInvoiceId(String(x.id)); setAmount(String(x.room)); };
  const amt = Number(String(amount).replace(',', '.'));
  const amountOk = amt > 0 && (!inv || amt <= inv.room + 0.004);
  const reasonOk = reason.trim().length >= 3;
  const canSave = inv && amountOk && reasonOk && !busy;
  // Where the money goes: off the invoice up to what the shipper still owes on it, the rest with their next payout
  const owes = inv && inv.paid != null ? Math.max(0, Math.round((inv.room - inv.paid) * 100) / 100) : null;
  const off = owes == null || !amountOk ? 0 : Math.min(amt, owes);
  const next = owes == null || !amountOk ? 0 : Math.round((amt - off) * 100) / 100;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    try {
      const r = await api.post(`/invoices/${inv.id}/credit-note`, { amount: Math.round(amt * 100) / 100, reason: reason.trim() });
      if (r?.success) { showToast(t('periodInvoices.credit.done', { number: r.data?.invoice_number || '', amount: money(amt), defaultValue: 'Credit note {{number}} made · {{amount}}' }), 'success'); onDone(); }
      else showToast(r?.code === 'FULLY_CREDITED' ? t('periodInvoices.credit.full', 'This order is already fully credited.') : (r?.message || t('periodInvoices.credit.failed', 'Couldn’t make the credit note. Try again.')), 'error');
    } catch (err) { showToast(err?.response?.data?.message || t('periodInvoices.credit.failed', 'Couldn’t make the credit note. Try again.'), 'error'); }
    setBusy(false);
  };

  const pill = (x) => {
    const st = payState(x);
    if (!st) return null;
    const [tone, label] = st === 'paid' ? ['good', t('creditNotes.pill_paid', 'Paid')] : st === 'part' ? ['issued', t('creditNotes.pill_part', 'Part paid')] : ['part', t('creditNotes.pill_open', 'Not paid')];
    return <span className={`piv-status ${tone} cnp-pill`}>{label}</span>;
  };
  const sub = (x, hq = '') => (
    <>{[x.order_number && <span key="o"><Hi text={x.order_number} q={hq} /></span>, x.customer && <span key="c"><Hi text={x.customer} q={hq} /></span>, x.at && <span key="a">{dateText(x.at)}</span>]
      .filter(Boolean).flatMap((v, i) => (i ? [<span key={`d${i}`} className="cnp-dot">·</span>, v] : [v]))}</>
  );
  const step = (n, done, label, extra) => (
    <div className="cnp-step-h">
      <span className={`cnp-step-n ${done ? 'done' : ''}`}>{done ? <Check width={14} height={14} strokeWidth={2.4} /> : n}</span>
      <b>{label}</b>{extra}
    </div>
  );

  return (
    <div className="piv-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} className="piv-dialog cnp-dialog" role="dialog" aria-modal="true" aria-labelledby="cnp-new-title">
        <header><h2 id="cnp-new-title">{t('creditNotes.new', 'New credit note')}</h2>
          <button type="button" className="piv-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <p className="piv-note cnp-lead">{t('creditNotes.dlg_sub', 'Give money back to a shipper. It comes off their invoice, or back with their next payout.')}</p>

        {/* 1. The shipper */}
        <section className="cnp-step">
          {step(1, !!shipper, t('creditNotes.dlg_shipper', 'Shipper'))}
          {shipper ? (
            <div className="cnp-picked">
              <span className="cnp-av">{initials(shipper.name)}</span>
              <div className="cnp-picked-main"><b>{shipper.name}</b>
                <span>{t('creditNotes.dlg_inv_count', { count: shipper.invoices, defaultValue: '{{count}} invoices to credit' })}</span></div>
              <button type="button" className="piv-link cnp-change" onClick={() => { setClientId(''); setInvoiceId(''); }} disabled={busy}>{t('creditNotes.dlg_change', 'Change')}</button>
            </div>
          ) : (<>
            <label className="cnp-search cnp-search-full">
              <Search width={16} height={16} aria-hidden="true" />
              <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('creditNotes.dlg_search', 'Search shippers')} aria-label={t('creditNotes.dlg_search', 'Search shippers')} disabled={busy || !shippers} data-autofocus
                onKeyDown={e => { if (e.key === 'Enter' && filtered.length === 1) { e.preventDefault(); setClientId(String(filtered[0].id)); } }} />
            </label>
            {!shippers ? <div className="cnp-list"><div className="cnp-skel" /><div className="cnp-skel" /><div className="cnp-skel" /></div>
              : !shippers.length ? <p className="piv-muted cnp-none">{t('creditNotes.dlg_no_shippers', 'No invoices left to credit')}</p>
                : !filtered.length ? <p className="piv-muted cnp-none">{t('creditNotes.none_match', 'Nothing matches')}</p>
                  : (
                    <div className="cnp-list cnp-list-ship" onKeyDown={arrowKeys}>
                      {filtered.map(m => (
                        <button key={m.id} type="button" data-row className="cnp-row" onClick={() => setClientId(String(m.id))} disabled={busy}>
                          <span className="cnp-av">{initials(m.name)}</span>
                          <span className="cnp-row-main"><b><Hi text={m.name} q={q} /></b></span>
                          <span className="cnp-count">{m.invoices}</span>
                          <NavArrowRight width={16} height={16} className="cnp-go" aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  )}
          </>)}
        </section>

        {/* 2. The invoice, with its filters */}
        {shipper && (
          <section className="cnp-step">
            {step(2, !!inv, t('creditNotes.dlg_invoice', 'Invoice'), !inv && invoices && invoices.length > 1 && (
              <span className="cnp-step-c">{filtering ? t('creditNotes.showing', { shown: shownInv.length, total: list.length, defaultValue: '{{shown}} of {{total}}' }) : t('creditNotes.dlg_inv_count', { count: list.length, defaultValue: '{{count}} invoices to credit' })}</span>
            ))}
            {inv ? (
              <div className="cnp-card">
                <div className="cnp-card-top">
                  <span className="cnp-ico"><Page width={18} height={18} /></span>
                  <div className="cnp-card-main">
                    <div className="cnp-irow-top"><b className="cnp-inum">{inv.number}</b>{inv.kind === 'failed_charge' && <span className="cnp-tag">{t('creditNotes.tag_failed', 'Failed delivery')}</span>}{pill(inv)}</div>
                    <div className="cnp-irow-sub">{sub(inv)}</div>
                  </div>
                  {list.length > 1 && <button type="button" className="piv-link cnp-change" onClick={() => { setInvoiceId(''); setAmount(''); }} disabled={busy}>{t('creditNotes.dlg_change', 'Change')}</button>}
                </div>
                <dl className="cnp-facts">
                  <div><dt>{t('creditNotes.fact_total', 'Total')}</dt><dd><bdi>{money(inv.total)}</bdi></dd></div>
                  {inv.paid != null && <div><dt>{t('creditNotes.fact_paid', 'Paid')}</dt><dd><bdi>{money(inv.paid)}</bdi></dd></div>}
                  <div><dt>{t('creditNotes.fact_credited', 'Credited')}</dt><dd><bdi>{money(inv.total - inv.room)}</bdi></dd></div>
                  <div className="hl"><dt>{t('creditNotes.dlg_left', 'Left to credit')}</dt><dd><bdi>{money(inv.room)}</bdi></dd></div>
                </dl>
              </div>
            ) : !invoices ? (
              <div className="cnp-list"><div className="cnp-skel" /><div className="cnp-skel" /><div className="cnp-skel" /></div>
            ) : !invoices.length ? (
              <p className="piv-muted cnp-none">{t('creditNotes.dlg_no_invoices', 'Nothing left to credit for this shipper')}</p>
            ) : (<>
              <div className="cnp-tools">
                <label className="cnp-search">
                  <Search width={16} height={16} aria-hidden="true" />
                  <input ref={invSearch} type="search" value={iq} onChange={e => setIq(e.target.value)} placeholder={t('creditNotes.dlg_inv_search', 'Invoice, order or customer')} aria-label={t('creditNotes.dlg_inv_search', 'Invoice, order or customer')} disabled={busy}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && shownInv.length === 1) { e.preventDefault(); pickInvoice(shownInv[0]); }
                      if (e.key === 'ArrowDown') { const first = e.currentTarget.closest('.cnp-step')?.querySelector('[data-row]'); if (first) { e.preventDefault(); first.focus(); } }
                    }} />
                </label>
                <label className="cnp-sort" title={t('creditNotes.dlg_sort', 'Sort')}>
                  <SortDown width={16} height={16} aria-hidden="true" />
                  <select value={sort} onChange={e => setSort(e.target.value)} aria-label={t('creditNotes.dlg_sort', 'Sort')} disabled={busy}>
                    <option value="new">{t('creditNotes.sort_new', 'Newest first')}</option>
                    <option value="old">{t('creditNotes.sort_old', 'Oldest first')}</option>
                    <option value="big">{t('creditNotes.sort_big', 'Most to credit')}</option>
                  </select>
                </label>
              </div>
              <div className="cnp-fchips" role="group" aria-label={t('creditNotes.when', 'When')}>
                <Calendar width={15} height={15} className="cnp-fico" aria-hidden="true" />
                {[['any', t('creditNotes.when_any', 'Any time')], ['week', t('creditNotes.when_week', 'Last 7 days')], ['month', t('creditNotes.when_month', 'This month')], ['earlier', t('creditNotes.when_earlier', 'Earlier')]].map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={when === k} className={`cnp-fchip ${when === k ? 'on' : ''}`} onClick={() => setWhen(k)} disabled={busy || (k !== 'any' && !counts.when[k] && when !== k)}>
                    {label}{k !== 'any' && <span className="cnp-n">{counts.when[k]}</span>}
                  </button>
                ))}
              </div>
              {(hasPay || hasFailed) && (
                <div className="cnp-fchips" role="group" aria-label={t('creditNotes.status', 'Status')}>
                  <Coins width={15} height={15} className="cnp-fico" aria-hidden="true" />
                  {[['any', t('creditNotes.st_any', 'Any status')], ...(hasPay ? [['owed', t('creditNotes.st_owed', 'Not paid yet')], ['paid', t('creditNotes.st_paid', 'Paid')]] : []), ...(hasFailed ? [['failed', t('creditNotes.st_failed', 'Failed deliveries')]] : [])].map(([k, label]) => (
                    <button key={k} type="button" aria-pressed={status === k} className={`cnp-fchip ${status === k ? 'on' : ''}`} onClick={() => setStatus(k)} disabled={busy || (k !== 'any' && !counts.status[k] && status !== k)}>
                      {label}{k !== 'any' && <span className="cnp-n">{counts.status[k]}</span>}
                    </button>
                  ))}
                </div>
              )}
              {!shownInv.length ? (
                <div className="cnp-nomatch">
                  <b>{t('creditNotes.dlg_none_match', 'No invoice matches')}</b>
                  <button type="button" className="piv-link" onClick={clearFilters}>{t('creditNotes.clear_filters', 'Clear filters')}</button>
                </div>
              ) : (
                <div className="cnp-list cnp-list-inv" role="group" onKeyDown={arrowKeys} aria-label={t('creditNotes.dlg_invoice', 'Invoice')}>
                  {shownInv.map(x => (
                    <button key={x.id} type="button" data-row className="cnp-row cnp-irow" onClick={() => pickInvoice(x)} disabled={busy}>
                      <span className="cnp-row-main">
                        <span className="cnp-irow-top"><b className="cnp-inum"><Hi text={x.number} q={iq} /></b>
                          {x.kind === 'failed_charge' && <span className="cnp-tag">{t('creditNotes.tag_failed', 'Failed delivery')}</span>}{pill(x)}</span>
                        <span className="cnp-irow-sub">{sub(x, iq)}</span>
                      </span>
                      <span className="cnp-irow-amt"><b><bdi>{money(x.room)}</bdi></b>
                        <span>{x.room < x.total - 0.004 ? t('creditNotes.of_total', { amount: money(x.total), defaultValue: 'of {{amount}}' }) : t('creditNotes.to_credit', 'to credit')}</span></span>
                    </button>
                  ))}
                </div>
              )}
              {filtering && shownInv.length > 0 && (
                <div className="cnp-list-foot"><span>{t('creditNotes.showing', { shown: shownInv.length, total: list.length, defaultValue: '{{shown}} of {{total}}' })}</span>
                  <button type="button" className="piv-link" onClick={clearFilters}>{t('creditNotes.clear_filters', 'Clear filters')}</button></div>
              )}
            </>)}
          </section>
        )}

        {/* 3. The amount and the reason */}
        {inv && (
          <section className="cnp-step">
            {step(3, false, t('creditNotes.dlg_amount_reason', 'Amount and reason'))}
            <div className="cnp-field">
              <label htmlFor="cnp-amt">{t('creditNotes.dlg_amount', 'Amount')}</label>
              <div className="cnp-amount">
                <input id="cnp-amt" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} disabled={busy} aria-invalid={!amountOk} />
                {Math.abs(amt - inv.room) > 0.004 && <button type="button" className="cnp-all" onClick={() => setAmount(String(inv.room))} disabled={busy}>{t('creditNotes.dlg_all', { amount: money(inv.room), defaultValue: 'All {{amount}}' })}</button>}
              </div>
            </div>
            {!amountOk && amt > 0 && <p className="piv-warn">{t('periodInvoices.credit.too_much', { amount: money(inv.room), defaultValue: 'At most {{amount}} can be credited on this order.' })}</p>}
            {amountOk && owes != null && (
              <div className={`cnp-goes ${next > 0.004 ? 'next' : ''}`}>
                {next > 0.004 ? <Undo width={16} height={16} aria-hidden="true" /> : <CheckCircle width={16} height={16} aria-hidden="true" />}
                <span>{off > 0.004 && next > 0.004
                  ? t('creditNotes.goes_split', { off: money(off), next: money(next), defaultValue: '{{off}} comes off this invoice and {{next}} goes back with their next payout' })
                  : next > 0.004 ? t('creditNotes.goes_next', { amount: money(next), defaultValue: '{{amount}} goes back with their next payout' })
                    : t('creditNotes.goes_off', { amount: money(off), defaultValue: '{{amount}} comes off this invoice' })}</span>
              </div>
            )}
            <div className="piv-form one cnp-tight">
              <label>{t('creditNotes.dlg_reason', 'Reason')}
                <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} disabled={busy} placeholder={t('periodInvoices.credit.reason_ph', 'For example: late delivery, fee charged twice')} aria-invalid={reason.length > 0 && !reasonOk} />
              </label>
            </div>
            <div className="cnp-chips" aria-label={t('creditNotes.dlg_quick', 'Quick reasons')}>
              {REASONS.map(([k, en]) => {
                const label = t(`creditNotes.reason.${k}`, en);
                return <button key={k} type="button" className={`cnp-chip ${reason === label ? 'on' : ''}`} onClick={() => setReason(label)} disabled={busy}>{label}</button>;
              })}
            </div>
            {app && <p className="piv-note cnp-app">{t('creditNotes.dlg_app', { app, defaultValue: '{{app}} gets it by itself.' })}</p>}
          </section>
        )}

        <footer>
          <button type="button" className="piv-btn" onClick={onClose} disabled={busy}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="piv-btn primary" onClick={save} disabled={!canSave} data-modal-primary>
            {busy ? t('periodInvoices.credit.saving', 'Making…') : t('periodInvoices.credit.save', { amount: amountOk && inv ? money(amt) : '', defaultValue: 'Credit {{amount}}' })}
          </button>
        </footer>
      </div>
    </div>
  );
}
