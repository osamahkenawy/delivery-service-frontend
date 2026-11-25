/**
 * PeriodInvoiceSheet: one period invoice (release 2.1e-a, Cashflow › Invoices C6; INVOICES.md D99 to D107), from the
 * end side: its status and due date, the totals (fees, VAT, credit notes, taken from COD, paid, left), every line,
 * the credit notes and payments; Record payment (pays its lines oldest first, part payments allowed, D102), Send or
 * Remind by email with the PDF (D105), the PDF, and the merchant invoiced weekly or monthly (D99, admins).
 * SendDialog: Send or Remind, to the merchant's email or another one.
 * Release 2.1e-b (D104): the reminders by email, the ones sent, a failed one and the next one (or why none goes).
 * From the shipper's balance (Velora, Nov 19 2026): Record payment can take it from what the company holds for the shipper
 * (balance_room, at most), the next payout takes it from their cash (lib/balance-pay.js).
 * Credit note (Velora, Nov 19 2026; admins): on one order line of the invoice, an amount up to what that line can still be
 * credited and a reason (POST /invoices/:lineId/credit-note); the invoice, the merchant statement and Zoho Books follow.
 */
import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Xmark, Page, Send, Check } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import { formatServerDate } from '../../lib/dates';
import {
  INVOICE_PAY_METHODS, payMethodLabel, periodLabel, statusText, merchantLabel, dayText, uiLang, downloadPeriodInvoicePdf, sendPeriodInvoice,
} from './periodInvoiceDocs';

const MAX_LINES = 60;

export default function PeriodInvoiceSheet({ id, isAdmin, currency, showToast, onClose, onChanged }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const money = (v) => `${currency} ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState(null);       // { amount, method, reference } while recording a payment
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(null);  // { remind }
  const [pdfBusy, setPdfBusy] = useState(false);
  const [crediting, setCrediting] = useState(false);
  const ref = useModalA11y(true, () => !saving && onClose(), { closeOnEsc: !saving && !sending && !crediting });

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/invoices/period/${id}`);
      if (r?.success) { setData(r.data); setFailed(false); } else setFailed(true);
    } catch { setFailed(true); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const day = (ts) => (ts ? formatServerDate(ts * 1000, { day: 'numeric', month: 'short' }, uiLang(lang)) : '');
  const at = (v) => formatServerDate(v, { day: 'numeric', month: 'short', year: 'numeric' }, uiLang(lang)) || '';
  const [tone, label] = data ? statusText(t, data, money) : ['', ''];
  const canPay = data && data.left > 0.004;
  const amt = Number(String(form?.amount ?? '').replace(',', '.'));
  // What the shipper's balance can pay on it now (null: not known); the option shows only when it holds something
  const room = data?.balance_room != null ? Number(data.balance_room) : null;
  const canBalance = room != null && room > 0.004;
  const fromBalance = form?.method === 'balance';
  const cap = fromBalance ? Math.min(data?.left || 0, room || 0) : (data?.left || 0);
  const amountOk = form && amt > 0 && amt <= cap + 0.004;
  const payMethods = canBalance ? ['balance', ...INVOICE_PAY_METHODS] : INVOICE_PAY_METHODS;
  const chooseMethod = (m) => setForm(f => {
    // From the balance: the amount fits what it holds
    const a = Number(String(f.amount).replace(',', '.'));
    const fit = m === 'balance' && room != null && a > room + 0.004 ? String(Math.min(data.left, room)) : f.amount;
    return { ...f, method: m, amount: fit };
  });

  const pay = async () => {
    if (!amountOk) return;
    setSaving(true);
    try {
      const r = await api.post(`/invoices/period/${id}/payment`, { amount: amt, method: form.method, reference: form.reference.trim() || undefined });
      if (r?.success) {
        setData(r.data); setForm(null); onChanged?.();
        load(); // the balance it can still pay from
        showToast(r.data.left > 0.004 ? t('periodInvoices.part_toast', { amount: money(amt), left: money(r.data.left), defaultValue: '{{amount}} recorded · {{left}} left' })
          : t('periodInvoices.paid_toast', 'Payment recorded · the invoice is paid'), 'success');
      } else showToast(r?.message || t('periodInvoices.pay_failed', 'Couldn’t record the payment.'), 'error');
    } catch { showToast(t('periodInvoices.pay_failed', 'Couldn’t record the payment.'), 'error'); }
    setSaving(false);
  };

  const setCycle = async (cycle) => {
    setSaving(true);
    try {
      const r = await api.put('/invoices/period/cycle', { client_id: data.client_id, cycle });
      if (r?.success) {
        setData(d => ({ ...d, cycle }));
        showToast(cycle === 'month' ? t('periodInvoices.cycle_month_toast', { name: data.merchant.name, defaultValue: '{{name}} is invoiced monthly from now on' })
          : t('periodInvoices.cycle_week_toast', { name: data.merchant.name, defaultValue: '{{name}} is invoiced weekly from now on' }), 'success');
        onChanged?.();
      } else showToast(r?.message || t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error');
    } catch { showToast(t('settings.save_failed', 'Couldn’t save. Please try again.'), 'error'); }
    setSaving(false);
  };

  const pdf = async () => {
    setPdfBusy(true);
    const ok = await downloadPeriodInvoicePdf(id, lang).catch(() => false);
    if (!ok) showToast(t('periodInvoices.pdf_failed', 'Couldn’t make the PDF. Try again.'), 'error');
    setPdfBusy(false);
  };

  const sums = data ? [
    ['fees', t('periodInvoices.sum.fees', { count: data.orders, defaultValue: 'Delivery fees · {{count}} orders' }), data.fees],
    data.vat > 0.004 ? ['vat', t('periodInvoices.pdf.vat', 'VAT'), data.vat] : null,
    data.credited > 0.004 ? ['credits', t('periodInvoices.pdf.credits', 'Credit notes'), -data.credited] : null,
  ].filter(Boolean) : [];
  const after = data ? [
    data.netted > 0.004 ? ['netted', t('periodInvoices.pdf.netted', 'Taken from COD at payouts'), -data.netted] : null,
    data.paid_other > 0.004 ? ['paid', t('periodInvoices.pdf.paid', 'Paid'), -data.paid_other] : null,
  ].filter(Boolean) : [];
  const signed = (v) => (v < 0 ? `− ${money(-v)}` : money(v));
  const lineKind = (l) => (l.kind === 'failed' ? t('payouts.kind.failed', 'Failed delivery charge') : l.kind === 'charge' ? t('periodInvoices.kind.charge', 'Charge') : '');

  return (
    <div className="piv-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <aside ref={ref} className="piv-sheet" role="dialog" aria-modal="true" aria-labelledby="piv-sheet-title">
        <header className="piv-sheet-head">
          <div>
            <h2 id="piv-sheet-title">{data ? data.number : t('common.loading', 'Loading…')}</h2>
            {data && <p>{[data.merchant.name, merchantLabel(t, data.label)].filter(Boolean).join(' · ')}</p>}
          </div>
          <button type="button" className="piv-x" onClick={onClose} disabled={saving} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>

        <div className="piv-sheet-body">
          {failed && <div className="piv-error" role="alert">{t('periodInvoices.sheet_failed', 'Couldn’t load this invoice.')} <button type="button" className="piv-link" onClick={load}>{t('common.retry', 'Retry')}</button></div>}
          {data && (<>
            <div className="piv-chips">
              <span className={`piv-status ${tone}`}>{label}</span>
              <span className="piv-chip">{periodLabel(t, data, lang)}</span>
              {data.left > 0.004 && data.status !== 'cod_next'
                ? <span className={`piv-chip ${data.status === 'overdue' ? 'bad' : ''}`}>{t('periodInvoices.due_on', { date: dayText(data.due_date, lang), defaultValue: 'Due {{date}}' })}</span>
                : null}
              {data.emailed_at && <span className="piv-chip muted">{t('periodInvoices.sent_to', { email: data.emailed_to || '', date: at(data.emailed_at), defaultValue: 'Sent to {{email}} on {{date}}' })}</span>}
            </div>

            <section className="piv-box">
              {sums.map(([k, l, v]) => <div key={k} className="piv-kv"><span>{l}</span><b className={v < 0 ? 'neg' : ''}>{signed(v)}</b></div>)}
              <div className="piv-kv strong"><span>{t('periodInvoices.pdf.invoice_total', 'Invoice total')}</span><b>{money(data.amount)}</b></div>
              {after.map(([k, l, v]) => <div key={k} className="piv-kv"><span>{l}</span><b className="pos">{signed(v)}</b></div>)}
              <div className="piv-kv total"><span>{data.status === 'cod_next' ? t('periodInvoices.status.cod_next', 'Taken at the next payout') : t('periodInvoices.pdf.left', 'Left to pay')}</span>
                <b className={data.left > 0.004 && data.status !== 'cod_next' ? 'due' : 'pos'}>{money(data.left)}</b></div>
              {data.status === 'cod_next' && <p className="piv-note">{t('periodInvoices.cod_next_note', 'The merchant’s cash on delivery covers it: the next payout takes it, so the invoice asks for nothing.')}</p>}
            </section>

            <h3 className="piv-sub">{t('payouts.lines', 'Every line')}</h3>
            <div className="piv-lines">
              <table>
                <thead><tr><th>{t('payouts.col.day', 'Day')}</th><th>{t('payouts.col.order', 'Order')}</th><th className="num">{t('payouts.col.fee', 'Fee')}</th><th className="num">{t('periodInvoices.pdf.total', 'Total')}</th></tr></thead>
                <tbody>
                  {data.lines.slice(0, MAX_LINES).map(l => (
                    <tr key={l.id}>
                      <td className="piv-muted">{day(l.ts)}</td>
                      <td>
                        {l.order_id ? <Link to={`/orders/${l.order_id}`} className="piv-ln"><b>{l.order_number}</b></Link> : <b>{l.description || l.invoice_number}</b>}
                        <div className="piv-muted"><span className="piv-ln-phone">{day(l.ts)} · </span>{[lineKind(l), l.order_id ? l.recipient_name : null, l.paid > 0.004 && l.left <= 0.004 ? t('periodInvoices.line_paid', 'paid') : null].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="num">{money(l.fee)}</td>
                      <td className="num">{money(l.total)}</td>
                    </tr>
                  ))}
                  {data.credit_notes.map(c => (
                    <tr key={`cn${c.id}`}>
                      <td className="piv-muted">{formatServerDate(c.at, { day: 'numeric', month: 'short' }, uiLang(lang))}</td>
                      <td><b>{c.number}</b><div className="piv-muted"><span className="piv-ln-phone">{formatServerDate(c.at, { day: 'numeric', month: 'short' }, uiLang(lang))} · </span>{[t('periodInvoices.kind.credit', 'Credit note'), c.reason].filter(Boolean).join(' · ')}</div></td>
                      <td className="num" />
                      <td className="num neg">− {money(c.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.lines.length > MAX_LINES && <p className="piv-muted piv-pad-s">{t('payouts.more_lines', { count: data.lines.length - MAX_LINES, defaultValue: '{{count}} more lines · download the PDF for all' })}</p>}
            </div>

            {data.payments.length > 0 && (<>
              <h3 className="piv-sub">{t('periodInvoices.payments', 'Payments')}</h3>
              <ul className="piv-pays">
                {data.payments.map((p, i) => (
                  <li key={i}>
                    <span>{at(p.at)} · {p.source === 'payout' ? t('periodInvoices.pay_payout', { number: p.payout || '', defaultValue: 'Taken from COD in {{number}}' })
                      : <>{[payMethodLabel(t, p.method), p.by].filter(Boolean).join(' · ') || t('periodInvoices.pdf.paid', 'Paid')}{p.reference ? <> · <bdi dir="ltr">{p.reference}</bdi></> : null}</>}</span>
                    <b>{money(p.amount)}</b>
                  </li>
                ))}
              </ul>
            </>)}

            {form && (
              <div className="piv-form piv-payform">
                <label>{t('periodInvoices.pay_amount', 'Amount')}
                  <input inputMode="decimal" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value.replace(/[^\d.,]/g, '') }))} disabled={saving} aria-invalid={!amountOk} autoFocus />
                </label>
                <label>{t('cod.merchants.method', 'Paid by')}
                  <select value={form.method} onChange={e => chooseMethod(e.target.value)} disabled={saving}>
                    {payMethods.map(m => <option key={m} value={m}>{payMethodLabel(t, m)}</option>)}
                  </select>
                </label>
                <label className="wide">{t('cod.merchants.reference', 'Reference, optional')}
                  <input value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} maxLength={100} disabled={saving} />
                </label>
                <p className="piv-note wide">{amt > (data.left + 0.004) ? t('periodInvoices.pay_too_much', { amount: money(data.left), defaultValue: 'At most {{amount}} is left to pay.' })
                  : fromBalance && amt > cap + 0.004 ? t('periodInvoices.balance_too_much', { amount: money(room), defaultValue: 'At most {{amount}} is in the shipper’s balance.' })
                  : fromBalance ? t('periodInvoices.balance_note', { amount: money(room), defaultValue: 'The shipper’s balance holds {{amount}}. Their next payout takes this from their cash, and their statement shows it.' })
                  : t('periodInvoices.pay_note', 'It pays the oldest orders first. A part payment leaves the rest due.')}</p>
              </div>
            )}

            {data.reminders && data.reminders.why !== 'not_asking' && <ReminderLine t={t} lang={lang} r={data.reminders} name={data.merchant.name} />}

            <div className="piv-cycle">
              <span>{data.cycle === 'month' ? t('periodInvoices.cycle_month', { name: data.merchant.name, defaultValue: '{{name}} is invoiced monthly' })
                : t('periodInvoices.cycle_week', { name: data.merchant.name, defaultValue: '{{name}} is invoiced weekly' })}</span>
              {isAdmin && (
                <button type="button" className="piv-link" disabled={saving} onClick={() => setCycle(data.cycle === 'month' ? 'week' : 'month')}>
                  {data.cycle === 'month' ? t('periodInvoices.cycle_to_week', 'Invoice weekly') : t('periodInvoices.cycle_to_month', 'Invoice monthly')}
                </button>
              )}
            </div>
          </>)}
        </div>

        {data && (
          <footer className="piv-sheet-foot">
            {canPay && (form ? (<>
              <button type="button" className="piv-btn" onClick={() => setForm(null)} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
              <button type="button" className="piv-btn primary" onClick={pay} disabled={saving || !amountOk} data-modal-primary>
                {saving ? t('cod.merchants.paying', 'Recording…') : <><Check width={15} height={15} /> {t('periodInvoices.record_amount', { amount: amountOk ? money(amt) : '', defaultValue: 'Record {{amount}}' })}</>}
              </button>
            </>) : (
              <button type="button" className="piv-btn primary" onClick={() => setForm({ amount: String(data.left), method: 'bank_transfer', reference: '' })}>
                {t('periodInvoices.record_payment', 'Record payment')}
              </button>
            ))}
            {!form && canPay && data.status !== 'cod_next' && (
              <button type="button" className="piv-btn" onClick={() => setSending({ remind: data.status === 'overdue' || !!data.emailed_at })}>
                <Send width={15} height={15} /> {data.status === 'overdue' || data.emailed_at ? t('periodInvoices.remind', 'Remind') : t('periodInvoices.send', 'Send')}
              </button>
            )}
            {!form && <button type="button" className="piv-btn" onClick={pdf} disabled={pdfBusy}><Page width={15} height={15} /> {t('periodInvoices.pdf_button', 'PDF')}</button>}
            {!form && isAdmin && data.lines.some(l => creditRoomOf(l) > 0.004) && (
              <button type="button" className="piv-btn" onClick={() => setCrediting(true)}>{t('periodInvoices.credit.button', 'Credit note')}</button>
            )}
            {!form && data.client_id && <Link className="piv-btn ghost" to={`/clients/${data.client_id}/statement`}>{t('payouts.full_statement', 'Full statement')}</Link>}
          </footer>
        )}
      </aside>
      {crediting && data && (
        <CreditDialog t={t} lines={data.lines} number={data.number} money={money} showToast={showToast}
          onClose={() => setCrediting(false)} onDone={() => { setCrediting(false); load(); onChanged?.(); }} />
      )}
      {sending && data && (
        <SendDialog t={t} lang={lang} row={{ ...data, email: data.merchant.email, merchant: data.merchant.name }} remind={sending.remind} money={money} showToast={showToast}
          onClose={() => setSending(null)} onSent={() => { setSending(null); load(); onChanged?.(); }} />
      )}
    </div>
  );
}

/** What an order line can still be credited: its total less the credit notes already on it */
const creditRoomOf = (l) => Math.max(0, Math.round(((Number(l.total) || 0) - (Number(l.credited) || 0)) * 100) / 100);

/**
 * Credit note on one order line (admins): the line, an amount up to what it can still be credited, a reason. It takes the
 * amount off what the merchant owes (the invoice, the statement, the next payout) and goes to Zoho Books when it is connected.
 */
function CreditDialog({ t, lines, number, money, showToast, onClose, onDone }) {
  const open = lines.filter(l => creditRoomOf(l) > 0.004);
  const [lineId, setLineId] = useState(open.length === 1 ? String(open[0].id) : '');
  const line = open.find(l => String(l.id) === lineId) || null;
  const [amount, setAmount] = useState(open.length === 1 ? String(creditRoomOf(open[0])) : '');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useModalA11y(true, () => !busy && onClose(), { closeOnEsc: !busy });
  const amt = Number(String(amount).replace(',', '.'));
  const room = line ? creditRoomOf(line) : 0;
  const amountOk = line && amt > 0 && amt <= room + 0.004;
  const ok = amountOk && reason.trim().length >= 3;
  const pick = (id) => { setLineId(id); const l = open.find(x => String(x.id) === id); setAmount(l ? String(creditRoomOf(l)) : ''); };
  const save = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api.post(`/invoices/${line.id}/credit-note`, { amount: Math.round(amt * 100) / 100, reason: reason.trim() });
      if (r?.success) { showToast(t('periodInvoices.credit.done', { number: r.data?.invoice_number || '', amount: money(amt), defaultValue: 'Credit note {{number}} made · {{amount}}' }), 'success'); onDone(); }
      else showToast(r?.code === 'FULLY_CREDITED' ? t('periodInvoices.credit.full', 'This order is already fully credited.') : (r?.message || t('periodInvoices.credit.failed', 'Couldn’t make the credit note. Try again.')), 'error');
    } catch { showToast(t('periodInvoices.credit.failed', 'Couldn’t make the credit note. Try again.'), 'error'); }
    setBusy(false);
  };
  return (
    <div className="piv-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} className="piv-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="piv-credit-title">
        <header><h2 id="piv-credit-title">{t('periodInvoices.credit.title', { number, defaultValue: 'Credit note on {{number}}' })}</h2>
          <button type="button" className="piv-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <p className="piv-note">{t('periodInvoices.credit.sub', 'Takes the amount off what the merchant owes: on this invoice, their statement and the next payout. It goes to Zoho Books when it is connected.')}</p>
        <div className="piv-form one">
          <label>{t('periodInvoices.credit.order', 'Order')}
            <select value={lineId} onChange={e => pick(e.target.value)} disabled={busy} autoFocus>
              {open.length > 1 && <option value="">{t('periodInvoices.credit.choose', 'Choose the order')}</option>}
              {open.map(l => <option key={l.id} value={l.id}>{`${l.order_number || l.description || l.invoice_number} · ${money(creditRoomOf(l))}`}</option>)}
            </select>
          </label>
          <label>{t('periodInvoices.pay_amount', 'Amount')}
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} disabled={busy || !line} aria-invalid={!!line && !amountOk} />
          </label>
          <label>{t('periodInvoices.credit.reason', 'Reason')}
            <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} disabled={busy} placeholder={t('periodInvoices.credit.reason_ph', 'For example: late delivery, fee charged twice')} aria-invalid={reason.length > 0 && reason.trim().length < 3} />
          </label>
        </div>
        {line && amt > room + 0.004 && <p className="piv-warn">{t('periodInvoices.credit.too_much', { amount: money(room), defaultValue: 'At most {{amount}} can be credited on this order.' })}</p>}
        <footer>
          <button type="button" className="piv-btn" onClick={onClose} disabled={busy}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="piv-btn primary" onClick={save} disabled={busy || !ok} data-modal-primary>
            {busy ? t('periodInvoices.credit.saving', 'Making…') : t('periodInvoices.credit.save', { amount: amountOk ? money(amt) : '', defaultValue: 'Credit {{amount}}' })}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** The reminders by email of an invoice that asks to be paid (D104): the next one or why none goes, the sent and failed ones */
function ReminderLine({ t, lang, r, name }) {
  const sent = (r.sent || []).filter(x => x.status === 'sent');
  const failed = (r.sent || []).filter(x => x.status === 'failed').pop();
  const main = r.why === 'off' ? t('periodInvoices.remind_off', 'Reminders by email are off in the invoice rules')
    : r.why === 'no_email' ? t('periodInvoices.remind_no_email', { name, defaultValue: '{{name}} has no email address, so no reminders go' })
      : r.next ? t('periodInvoices.remind_next', { date: dayText(r.next.day, lang), defaultValue: 'Next reminder by email: {{date}}' }) : null;
  return (
    <div className={`piv-remind ${r.why ? 'muted' : ''}`}>
      {main && <span>{main}</span>}
      {sent.length > 0 && <span className="piv-muted">{t('periodInvoices.remind_sent', { dates: sent.map(x => dayText(x.day, lang)).join(', '), defaultValue: 'Reminded {{dates}}' })}</span>}
      {failed && <span className="piv-warn">{failed.attempts < 3
        ? t('periodInvoices.remind_retry', { date: dayText(failed.day, lang), defaultValue: 'The reminder of {{date}} couldn’t be sent. It is tried again within the hour.' })
        : t('periodInvoices.remind_gave_up', { date: dayText(failed.day, lang), defaultValue: 'The reminder of {{date}} couldn’t be sent. Check Settings › Notifications.' })}</span>}
    </div>
  );
}

/** Send or Remind by email with the PDF (D105, D104 by hand): to the merchant's email or another one */
export function SendDialog({ t, lang, row, remind, money, showToast, onClose, onSent }) {
  const [email, setEmail] = useState(row.email || '');
  const [busy, setBusy] = useState(false);
  const ref = useModalA11y(true, () => !busy && onClose(), { closeOnEsc: !busy });
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const send = async () => {
    if (!ok) return;
    setBusy(true);
    try {
      const r = await sendPeriodInvoice(row.id, { lang, email: email.trim(), remind });
      if (r?.success) { showToast(t('periodInvoices.sent_toast', { email: r.data.email, defaultValue: 'Sent to {{email}}' }), 'success'); onSent(); }
      else showToast(r?.code === 'NOT_SENT' ? t('periodInvoices.not_sent', 'The email couldn’t be sent. Check Settings › Notifications.') : (r?.message || t('periodInvoices.not_sent', 'The email couldn’t be sent. Check Settings › Notifications.')), 'error');
    } catch { showToast(t('periodInvoices.not_sent', 'The email couldn’t be sent. Check Settings › Notifications.'), 'error'); }
    setBusy(false);
  };
  return (
    <div className="piv-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} className="piv-dialog narrow" role="dialog" aria-modal="true" aria-labelledby="piv-send-title">
        <header><h2 id="piv-send-title">{remind ? t('periodInvoices.remind_title', { number: row.number, defaultValue: 'Remind about {{number}}' }) : t('periodInvoices.send_title', { number: row.number, defaultValue: 'Send {{number}}' })}</h2>
          <button type="button" className="piv-x" onClick={onClose} disabled={busy} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        <p className="piv-note">{remind
          ? t('periodInvoices.remind_sub', { name: row.merchant || '', amount: money(row.left), defaultValue: 'An email to {{name}} about the {{amount}} left to pay, with the invoice PDF.' })
          : t('periodInvoices.send_sub', { name: row.merchant || '', defaultValue: 'An email to {{name}} with the invoice PDF and how to pay.' })}</p>
        <div className="piv-form one">
          <label>{t('periodInvoices.send_to', 'Email')}
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} disabled={busy} aria-invalid={!ok} autoFocus={!row.email} />
          </label>
        </div>
        {!row.email && <p className="piv-warn">{t('periodInvoices.no_email', 'This merchant has no email address. Type one to send it to.')}</p>}
        <footer>
          <button type="button" className="piv-btn" onClick={onClose} disabled={busy}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="piv-btn primary" onClick={send} disabled={busy || !ok} data-modal-primary>
            <Send width={15} height={15} /> {busy ? t('periodInvoices.sending', 'Sending…') : remind ? t('periodInvoices.remind_now', 'Send reminder') : t('periodInvoices.send_now', 'Send invoice')}
          </button>
        </footer>
      </div>
    </div>
  );
}
