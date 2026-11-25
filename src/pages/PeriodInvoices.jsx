/**
 * PeriodInvoices: Cashflow › Invoices (/invoices, release 2.1e-a; Figma "Simplify · Cashflow" C6 188:1014;
 * docs/simplify-2026-11/INVOICES.md D99 to D107).
 *  - One invoice per merchant per week (or month, set per merchant) groups the order fees of the period; issued by
 *    itself the day after the period ends, due after the company's invoice days (GET /invoices/period issues the
 *    ones due first). New invoice issues a merchant's orders now, with an optional one off charge.
 *  - Its cards (Unpaid, Overdue, Paid this month, Taken from COD instead) moved to Pulse (docs/pulse-2026-11).
 *  - Invoice rules: one per merchant per week, due in N days (Change: the invoice days, admins), the company's VAT.
 *  - The list: invoice and period, merchant and how they pay (COD merchant, Monthly credit, Prepaid orders), orders,
 *    amount, due or paid, status (Issued, Part paid, Overdue N days, Taken at the next payout, Taken from COD, Paid by
 *    bank) and Send, Remind or PDF. A row opens its sheet (components/invoices/PeriodInvoiceSheet.jsx).
 *  - The per order invoices made before (D103) stay on the old page: /invoices?view=orders.
 * Payment links (D105) come later with payment providers; Send emails the PDF.
 * Release 2.1e-b (D104): reminders by email by themselves, 3 days before the due date, on the day, then weekly while
 * overdue (settings key invoice_reminders, on until switched off in the rules); the rules chip says so. The page keeps
 * its PDF and email words for them (PUT /invoices/period/words) when none are kept yet.
 */
import { useState, useEffect, useCallback, useContext, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Download, EditPencil, Xmark, Page, Send, Plus } from 'iconoir-react';
import api from '../lib/api';
import { AuthContext } from '../context/AuthContext';
import Toast, { useToast } from '../components/Toast';
import PeriodInvoiceSheet, { SendDialog } from '../components/invoices/PeriodInvoiceSheet';
import { periodLabel, statusText, merchantLabel, dayText, uiLang, downloadPeriodInvoicePdf, periodInvoiceWords } from '../components/invoices/periodInvoiceDocs';
import { pdfLang } from '../components/reports/reportLabels';
import { CashflowHeader } from './CashflowOverview';
import { formatServerDate } from '../lib/dates';
import useModalA11y from '../hooks/useModalA11y';
import './PeriodInvoices.css';

const FIRST_ROWS = 12;

export default function PeriodInvoices({ fallback = null }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { user, tenant } = useContext(AuthContext) || {};
  const isAdmin = user?.role === 'admin';
  const cur = tenant?.currency || 'AED';
  const money = (v) => `${cur} ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const short = (v) => `${cur} ${(Number(v) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const { toasts, showToast } = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(false); // the server has no period invoices yet: the old page
  const [showAll, setShowAll] = useState(false);
  const [sheet, setSheet] = useState(null);       // a period invoice id
  const [sending, setSending] = useState(null);   // the row being sent or reminded
  const [creating, setCreating] = useState(false);
  const [rules, setRules] = useState(null);       // { days } while changing the invoice days
  const [savingRules, setSavingRules] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/invoices/period');
      if (r?.success) {
        setData(r.data); setFailed(false);
        // The reminders sent by themselves need the words in the company's language: keep this page's when none are kept
        if (!r.data.words_lang) api.put('/invoices/period/words', { labels: periodInvoiceWords(i18n.language), lang: pdfLang(i18n.language) }).catch(() => {});
      }
      // A server without period invoices (rolled back) reads "period" as an invoice id
      else if (r?.message === 'Invoice not found') setMissing(true);
      else setFailed(true);
    } catch { setFailed(true); }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = data?.rows || [];
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);
  const monthly = useMemo(() => rows.some(r => r.cycle === 'month'), [rows]);

  if (missing && fallback) return fallback;

  const pdf = async (id) => {
    const ok = await downloadPeriodInvoicePdf(id, lang).catch(() => false);
    if (!ok) showToast(t('periodInvoices.pdf_failed', 'Couldn’t make the PDF. Try again.'), 'error');
  };

  const exportCsv = () => {
    const head = ['Invoice', 'Period from', 'Period to', 'Shipper', 'Pays', 'Orders', 'Amount', 'Left', 'Due', 'Status'];
    const lines = rows.map(r => [r.number, r.period_from, r.period_to, r.merchant || '', merchantLabel(t, r.label), r.orders, r.amount, r.left, r.due_date, statusText(t, r, money)[1]]);
    const csv = String.fromCharCode(0xFEFF) + [head, ...lines].map(l => l.map(v => (typeof v === 'number' ? String(v) : `"${String(v ?? '').replace(/"/g, '""')}"`)).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `invoices-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const saveRules = async () => {
    const n = Number(String(rules?.days ?? '').trim());
    if (!Number.isInteger(n) || n < 0 || n > 365) return;
    setSavingRules(true);
    try {
      const r = await api.put('/settings', { settings: { invoice_due_days: String(n), invoice_reminders: rules.reminders ? '1' : '0' } });
      if (r?.success) { setRules(null); showToast(t('periodInvoices.rules_saved', 'Invoice rules saved'), 'success'); load(); }
      else showToast(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error');
    } catch { showToast(t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error'); }
    setSavingRules(false);
  };

  const action = (r) => {
    if (['cod', 'cod_next', 'paid'].includes(r.status)) return ['pdf', t('periodInvoices.pdf_button', 'PDF')];
    if (r.status === 'overdue' || r.emailed_at) return ['remind', t('periodInvoices.remind', 'Remind')];
    return ['send', t('periodInvoices.send', 'Send')];
  };
  const dueCell = (r) => {
    if (r.left <= 0.004 && r.last_paid_at) return [t('periodInvoices.paid_on', { date: formatServerDate(r.last_paid_at, { day: 'numeric', month: 'short' }, uiLang(lang)), defaultValue: 'Paid {{date}}' }), ''];
    return [t('periodInvoices.due_on', { date: dayText(r.due_date, lang), defaultValue: 'Due {{date}}' }), r.status === 'overdue' ? 'bad' : ''];
  };
  const firstDay = data?.first_issue_day;
  const beforeFirst = data && !rows.length && firstDay && data.today < firstDay;

  return (
    <div className="cfo piv">
      <Toast toasts={toasts} />
      <CashflowHeader current="/invoices" actions={(<>
        <button type="button" className="piv-btn" onClick={exportCsv} disabled={!rows.length}><Download width={16} height={16} /> {t('cashflowOverview.export', 'Export')}</button>
        <button type="button" className="piv-btn primary" onClick={() => setCreating(true)} disabled={!data}><Plus width={16} height={16} /> {t('periodInvoices.new', 'New invoice')}</button>
      </>)} />

      {data && (
        <section className="piv-rules" aria-label={t('periodInvoices.rules', 'Invoice rules')}>
          <b>{t('periodInvoices.rules', 'Invoice rules')}</b>
          <span className="piv-chip">{monthly ? t('periodInvoices.rule_cycle_mixed', 'One per merchant per week, or per month') : t('periodInvoices.rule_cycle', 'One per merchant per week')}</span>
          <span className="piv-chip">{t('periodInvoices.rule_due', { count: data.rules.due_days, defaultValue: 'Due in {{count}} days' })}</span>
          <span className="piv-chip">{data.rules.vat.enabled && data.rules.vat.rate > 0
            ? t('periodInvoices.rule_vat', { rate: data.rules.vat.rate, defaultValue: 'VAT {{rate}}% on fees' }) : t('periodInvoices.rule_no_vat', 'No VAT on fees')}</span>
          <span className={`piv-chip ${data.rules.reminders ? '' : 'muted'}`}>{data.rules.reminders
            ? t('periodInvoices.rule_reminders', 'Reminder 3 days before and on the day')
            : t('periodInvoices.rule_no_reminders', 'No reminders by email')}</span>
          {isAdmin && <button type="button" className="piv-link" onClick={() => setRules({ days: String(data.rules.due_days), reminders: data.rules.reminders !== false })}><EditPencil width={14} height={14} /> {t('payouts.change', 'Change')}</button>}
        </section>
      )}

      {failed && <div className="piv-error" role="alert">{t('periodInvoices.load_failed', 'Couldn’t load the invoices.')} <button type="button" className="piv-link" onClick={load}>{t('common.retry', 'Retry')}</button></div>}

      {data && (data.pending.lines > 0 || data.earlier.count > 0) && (
        <div className="piv-notes">
          {data.pending.lines > 0 && (
            <p>{t('periodInvoices.pending', { count: data.pending.orders, amount: money(data.pending.amount), defaultValue: '{{amount}} in fees from {{count}} orders goes on the next invoices.' })}</p>
          )}
          {data.earlier.count > 0 && (
            <p>{t('periodInvoices.earlier', { count: data.earlier.count, amount: money(data.earlier.amount), defaultValue: '{{count}} order invoices from before weekly invoices are still open · {{amount}}.' })}{' '}
              <Link to="/invoices?view=orders" className="piv-inline">{t('periodInvoices.open_earlier', 'Open them')}</Link></p>
          )}
        </div>
      )}

      <section className="piv-card">
        {loading ? <div className="piv-muted piv-pad">{t('common.loading', 'Loading…')}</div>
          : !rows.length ? (
            <div className="piv-empty">
              <b>{beforeFirst ? t('periodInvoices.first_title', { date: dayText(firstDay, lang), defaultValue: 'The first weekly invoices come on {{date}}' }) : t('periodInvoices.none_title', 'No invoices yet')}</b>
              <p>{beforeFirst
                ? t('periodInvoices.first_sub', { period: periodLabel(t, { period_from: data.switch_day, period_to: addDays(data.switch_day, 6), period_kind: 'week' }, lang), defaultValue: 'They cover {{period}}. Until then each order has its own invoice. New invoice makes one now.' })
                : t('periodInvoices.none_sub', 'Each merchant gets one invoice for the week’s orders, the day after the week ends.')}</p>
            </div>
          ) : (<>
            <div className="piv-scroll">
              <table className="piv-table">
                <thead>
                  <tr>
                    <th>{t('periodInvoices.col.invoice', 'Invoice')}</th>
                    <th>{t('periodInvoices.col.merchant', 'Merchant')}</th>
                    <th className="num">{t('periodInvoices.col.orders', 'Orders')}</th>
                    <th className="num">{t('periodInvoices.col.amount', 'Amount')}</th>
                    <th>{t('periodInvoices.col.due', 'Due')}</th>
                    <th>{t('periodInvoices.col.status', 'Status')}</th>
                    <th><span className="piv-sr">{t('periodInvoices.col.action', 'Action')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(r => {
                    const [tone, label] = statusText(t, r, money);
                    const [act, actLabel] = action(r);
                    const [due, dueTone] = dueCell(r);
                    return (
                      <tr key={r.id} onClick={() => setSheet(r.id)}>
                        <td>
                          <button type="button" className="piv-name" onClick={(e) => { e.stopPropagation(); setSheet(r.id); }}>{r.number}</button>
                          <div className="piv-muted">{periodLabel(t, r, lang)}</div>
                        </td>
                        <td><b className="piv-merchant">{r.merchant || '—'}</b><div className="piv-muted">{merchantLabel(t, r.label)}</div></td>
                        <td className="num">{r.orders}</td>
                        <td className="num"><b>{short(r.amount)}</b></td>
                        <td className={`piv-due ${dueTone}`}>{due}</td>
                        <td><span className={`piv-status ${tone}`}>{label}</span></td>
                        <td className="piv-act" onClick={e => e.stopPropagation()}>
                          {act === 'pdf'
                            ? <button type="button" className="piv-btn small ghost" onClick={() => pdf(r.id)} aria-label={t('periodInvoices.pdf_of', { number: r.number, defaultValue: 'PDF of {{number}}' })}><Page width={14} height={14} /> {actLabel}</button>
                            : <button type="button" className="piv-btn small" onClick={() => setSending({ row: r, remind: act === 'remind' })}><Send width={14} height={14} /> {actLabel}</button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {rows.length > FIRST_ROWS && (
              <div className="piv-more">
                <span>{showAll ? '' : t('periodInvoices.more', { count: rows.length - FIRST_ROWS, defaultValue: '{{count}} more invoices' })}</span>
                <button type="button" className="piv-link" onClick={() => setShowAll(v => !v)}>{showAll ? t('payouts.show_less', 'Show less') : t('payouts.show_all', 'Show all')}</button>
              </div>
            )}
          </>)}
      </section>

      <p className="piv-foot">{t('periodInvoices.footer', 'Merchants paid from cash on delivery never have to pay an invoice: their fees come out of the payout and the invoice is marked “Taken from COD”. Invoices to pay are for prepaid and credit merchants.')}
        {' '}<Link to="/invoices?view=orders" className="piv-inline">{t('periodInvoices.order_invoices', 'Every order invoice')}</Link></p>

      {sheet && (
        <PeriodInvoiceSheet key={sheet} id={sheet} isAdmin={isAdmin} currency={cur} showToast={showToast}
          onClose={() => setSheet(null)} onChanged={load} />
      )}
      {sending && (
        <SendDialog t={t} lang={lang} row={sending.row} remind={sending.remind} money={money} showToast={showToast}
          onClose={() => setSending(null)} onSent={() => { setSending(null); load(); }} />
      )}
      {creating && (
        <NewInvoiceDialog t={t} money={money} showToast={showToast} onClose={() => setCreating(false)}
          onIssued={(inv) => { setCreating(false); load(); setSheet(inv.id); }} />
      )}
      {rules && (
        <RulesDialog t={t} value={rules} setValue={setRules} saving={savingRules} onCancel={() => !savingRules && setRules(null)} onSave={saveRules} />
      )}
    </div>
  );
}

function addDays(day, n) {
  const [y, m, d] = String(day).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** New invoice (D100): a merchant's orders not invoiced yet, now, and an optional one off charge */
function NewInvoiceDialog({ t, money, showToast, onClose, onIssued }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState('');
  const [clientId, setClientId] = useState('');
  const [include, setInclude] = useState(true);
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const ref = useModalA11y(true, () => !saving && onClose(), { closeOnEsc: !saving });
  useEffect(() => {
    api.get('/invoices/period/merchants').then(r => setList(r?.success ? r.data : [])).catch(() => setList([]));
  }, []);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const all = list || [];
    // Merchants with orders waiting first
    const sorted = [...all].sort((a, b) => (b.waiting.amount > 0) - (a.waiting.amount > 0));
    return s ? sorted.filter(m => `${m.name} ${m.contact || ''}`.toLowerCase().includes(s)) : sorted;
  }, [list, q]);
  const chosen = (list || []).find(m => String(m.client_id) === String(clientId));
  const amt = Number(String(amount).replace(',', '.'));
  const chargeOk = (!desc.trim() && !amount) || (desc.trim() && amt > 0);
  const total = (include && chosen ? chosen.waiting.amount : 0) + (desc.trim() && amt > 0 ? amt : 0);
  const canIssue = chosen && chargeOk && total > 0 && !saving;

  const issue = async () => {
    if (!canIssue) return;
    setSaving(true);
    try {
      const r = await api.post('/invoices/period/new', { client_id: chosen.client_id, include_orders: include,
        ...(desc.trim() && amt > 0 ? { charge: { description: desc.trim(), amount: amt } } : {}) });
      if (r?.success) { showToast(t('periodInvoices.issued_toast', { number: r.data.number, defaultValue: 'Invoice {{number}} issued' }), 'success'); onIssued(r.data); }
      else showToast(r?.message || t('periodInvoices.issue_failed', 'Couldn’t issue the invoice.'), 'error');
    } catch (err) { showToast(err?.response?.data?.message || err?.message || t('periodInvoices.issue_failed', 'Couldn’t issue the invoice.'), 'error'); }
    setSaving(false);
  };

  return (
    <div className="piv-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div ref={ref} className="piv-dialog" role="dialog" aria-modal="true" aria-labelledby="piv-new-title">
        <header><h2 id="piv-new-title">{t('periodInvoices.new', 'New invoice')}</h2>
          <button type="button" className="piv-x" onClick={onClose} disabled={saving} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <p className="piv-note">{t('periodInvoices.new_sub', 'Invoice a merchant now, before the week ends, or bill a one off charge.')}</p>
        <div className="piv-form one">
          <label>{t('periodInvoices.new_merchant', 'Merchant')}
            <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder={t('periodInvoices.new_search', 'Search merchants')} disabled={saving || !list} />
          </label>
          <select size={Math.min(6, Math.max(3, filtered.length))} value={clientId} onChange={e => setClientId(e.target.value)} disabled={saving || !list}
            aria-label={t('periodInvoices.new_merchant', 'Merchant')} className="piv-pick">
            {filtered.map(m => (
              <option key={m.client_id} value={m.client_id}>
                {m.name}{m.waiting.amount > 0 ? ` · ${t('periodInvoices.new_waiting_short', { count: m.waiting.orders, amount: money(m.waiting.amount), defaultValue: '{{count}} orders, {{amount}}' })}` : ''}
              </option>
            ))}
          </select>
          {list && !list.length && <p className="piv-muted">{t('periodInvoices.new_none', 'No active merchants')}</p>}
        </div>
        {chosen && (
          <label className="piv-check">
            <input type="checkbox" checked={include && chosen.waiting.lines > 0} disabled={saving || !chosen.waiting.lines} onChange={e => setInclude(e.target.checked)} />
            <span>{chosen.waiting.lines > 0
              ? t('periodInvoices.new_include', { count: chosen.waiting.orders, amount: money(chosen.waiting.amount), defaultValue: 'Put the {{count}} orders not invoiced yet on it · {{amount}}' })
              : t('periodInvoices.new_nothing', 'No orders waiting to be invoiced')}</span>
          </label>
        )}
        <h3 className="piv-sub">{t('periodInvoices.new_charge', 'A charge, optional')}</h3>
        <div className="piv-form">
          <label>{t('periodInvoices.new_charge_for', 'What it is for')}
            <input value={desc} onChange={e => setDesc(e.target.value)} maxLength={200} placeholder={t('periodInvoices.new_charge_ph', 'For example packing boxes')} disabled={saving} />
          </label>
          <label>{t('periodInvoices.new_charge_amount', 'Amount')}
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} disabled={saving} aria-invalid={!chargeOk} />
          </label>
        </div>
        {!chargeOk && <p className="piv-warn">{t('periodInvoices.new_charge_bad', 'A charge needs what it is for and an amount.')}</p>}
        <p className="piv-note">{t('periodInvoices.new_vat', 'The company’s VAT is added to the charge, as on delivery fees.')}</p>
        <footer>
          <button type="button" className="piv-btn" onClick={onClose} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="piv-btn primary" onClick={issue} disabled={!canIssue} data-modal-primary>
            {saving ? t('periodInvoices.issuing', 'Issuing…') : total > 0 ? t('periodInvoices.issue_amount', { amount: money(total), defaultValue: 'Issue invoice · {{amount}}' }) : t('periodInvoices.issue', 'Issue invoice')}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** The invoice rules: the days to pay (settings key invoice_due_days, 15 until set) */
function RulesDialog({ t, value, setValue, saving, onCancel, onSave }) {
  const ref = useModalA11y(true, onCancel, { closeOnEsc: !saving });
  const n = Number(String(value.days).trim());
  const ok = String(value.days).trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 365;
  return (
    <div className="piv-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={ref} className="piv-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="piv-rules-title">
        <header><h2 id="piv-rules-title">{t('periodInvoices.rules', 'Invoice rules')}</h2>
          <button type="button" className="piv-x" onClick={onCancel} disabled={saving} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <div className="piv-form one">
          <label>{t('periodInvoices.rules_days', 'Days to pay an invoice')}
            <input inputMode="numeric" value={value.days} onChange={e => setValue(v => ({ ...v, days: e.target.value.replace(/\D/g, '') }))} disabled={saving} aria-invalid={!ok} />
          </label>
        </div>
        <label className="piv-check">
          <input type="checkbox" checked={!!value.reminders} onChange={e => setValue(v => ({ ...v, reminders: e.target.checked }))} disabled={saving} />
          <span>{t('periodInvoices.rules_reminders', 'Email reminders by themselves: 3 days before the due date, on the day, then every week while it is overdue')}</span>
        </label>
        <p className="piv-note">{t('periodInvoices.rules_note', 'Invoices are issued the day after the week ends and are due this many days later. Weekly or monthly is set on each merchant’s invoice. VAT follows Settings.')}</p>
        <p className="piv-note">{t('periodInvoices.rules_reminders_note', 'Reminders go from 9 in the morning, with the invoice PDF, to merchants with an email, and never for what cash on delivery covers.')}</p>
        <footer>
          <button type="button" className="piv-btn" onClick={onCancel} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="piv-btn primary" onClick={onSave} disabled={saving || !ok} data-modal-primary>{t('payouts.rules_save', 'Save')}</button>
        </footer>
      </div>
    </div>
  );
}
