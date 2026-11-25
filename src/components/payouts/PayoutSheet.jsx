/**
 * PayoutSheet: a merchant's statement sheet over Merchant payouts (release 1.6b, Figma Cashflow C5 187:827).
 *  - clientId: the next payout, as Pay would make it now (GET /cod/merchants/:id/preview): what it pays from, what
 *    comes off, To pay now, the cash still with drivers, every line. Admins pay it here (POST /cod/merchants/:id/payout);
 *    the sheet then shows the payout made.
 *  - payoutId: a payout made (GET /cod/merchant-payouts/:id).
 * PDF: the payout statement (C9; a draft marked "not paid yet" before paying). Full statement: the account over time.
 * Props: clientId | payoutId, canPay, currency, onClose(), onPaid(payout), showToast(msg, type).
 * Release 2.1d (Figma C5, F9, D18): a payout above the company's amount waits for a second admin (who confirms it here;
 * the one who asked can cancel it); an admin holds a merchant's payouts with a reason, or releases them; Send on
 * WhatsApp opens WhatsApp with the statement's summary for the merchant.
 * Release 1.8f-f (R22): case credits get their own summary row ("Case credits · 3") and lines (the order number in bold,
 * "Case 12: Missing cash on TRS-4688" under it); "Balance from the previous system" stays for the rest. The currency is the
 * company's, or none.
 * Nov 22 2026 (owner: "50" typed in Reference recorded the whole AED 3,025): Pay has an "Amount paid now" box, filled with
 * the whole balance; less is a part payment (the rest stays for the next payout, which takes it off), and a note that looks
 * like an amount offers to pay that instead. A payout made can be undone by an admin, with a reason, saying nothing was paid
 * or only part (recorded in its place); an undone payout shows who, when and why, and the part payment that replaced it.
 * Nov 24 2026 (pay shippers by day, Athar): day = YYYY-MM-DD opens that day's sheet (GET preview?day=): its lines and those of the
 * days carried into it, Pay pays that day only, a day the shipper owes says so and can't be paid; a day's payout says its day.
 * Send on WhatsApp on a day's sheet sends a link to the shipper's statement PDF for that day (POST /clients/statements/links,
 * with its Net amount column). startPay opens the Pay form once the sheet is there.
 */
import { useEffect, useState, useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Xmark, Check, Page } from 'iconoir-react';
import api from '../../lib/api';
import { formatServerDate } from '../../lib/dates';
import useModalA11y from '../../hooks/useModalA11y';
import { PAY_METHODS, methodLabel, downloadPayoutPdf } from './payoutPdf';
import { caseLine } from '../../lib/merchantCases';
import HubPick, { useHubNeeded } from '../warehouses/HubPick';
import { AuthContext } from '../../context/AuthContext';
import { pdfLabels } from '../merchant-statement/MerchantStatement';
import { pdfLang } from '../reports/reportLabels';

const waDigits = (phone) => String(phone || '').trim().replace(/^00/, '').replace(/\D/g, '');
// Pay starts on the merchant's Paid by when the preview gives one (release 1.8e, R21), else a bank transfer
const startMethod = (m) => (PAY_METHODS.includes(m) ? m : 'bank_transfer');
/** The number a note holds when it is only one (3,025.50, 3.025,50, 50, 50,5), else NaN */
export const noteNumber = (note) => {
  const s = String(note || '').trim();
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) return Number(s.replace(/,/g, ''));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  if (/^\d+(?:[.,]\d{1,2})?$/.test(s)) return Number(s.replace(',', '.'));
  return NaN;
};
/**
 * The note typed in the Reference box when it is only a number below the amount (owner, Nov 22 2026: "50" typed there
 * recorded the whole AED 3,025): it reads like an amount, so the sheet warns that Pay records the whole balance.
 */
export const noteLooksLikeAmount = (note, amount) => {
  const n = noteNumber(note);
  return Number.isFinite(n) && n > 0 && n < (Number(amount) || 0) - 0.004;
};

/** The amount typed in "Amount paid now": a number with up to 2 decimals (3,025.50, 3025,5 or 50), else NaN */
export const parseAmount = (v) => {
  const s = String(v ?? '').trim().replace(/\s/g, '');
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) return Number(s.replace(/,/g, ''));
  if (/^\d+(?:[.,]\d{1,2})?$/.test(s)) return Number(s.replace(',', '.'));
  return NaN;
};
const plain = (v) => (Math.round((Number(v) || 0) * 100) / 100).toFixed(2);
// Why an undo was refused, in the reader's words (the server's data names the payout, order, invoice, case or day)
const UNDO_FALLBACK = {
  NEWER_PAYOUT: '{{number}} came after this payout: undo that one first.',
  ORDER_CHANGED: '{{order}} changed since this payout, so it can\u2019t be undone.',
  INVOICE_CHANGED: '{{invoice}} was paid, credited or voided since this payout, so it can\u2019t be undone.',
  CASE_ON_ORDER: 'Case {{case}} is about an order in this payout: finish it first.',
  DAY_CLOSED: 'The hub\u2019s cash for {{day}} is counted and closed, so this payout can\u2019t be undone.',
  ALREADY_UNDONE: 'This payout was undone already.',
  BAD_AMOUNT: 'The amount paid must be more than 0 and less than the payout.',
  TOO_MUCH: 'The amount paid is more than the shipper is owed.',
};

const MAX_LINES = 40;

export default function PayoutSheet({ clientId = null, payoutId: initialPayout = null, day: forDay = null, startPay = false, canPay = false, currency = '', onClose, onPaid, showToast }) {
  const { t, i18n } = useTranslation();
  const [payoutId, setPayoutId] = useState(initialPayout);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null); // { method, reference, hub } while confirming Pay
  const hubNeeded = useHubNeeded();
  const hubMissing = !!form && form.method === 'cash' && hubNeeded && !form.hub; // cash leaves a hub (release 2.1c, D93)
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [holdForm, setHoldForm] = useState(null); // the reason, while holding
  const [undoForm, setUndoForm] = useState(null); // { mode: 'none' | 'part', amount, reason } while undoing a payout made
  const { user, tenant } = useContext(AuthContext) || {};
  const ref = useModalA11y(true, () => !saving && onClose?.(), { closeOnEsc: !saving });
  const amt = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (v) => `${currency || ''} ${amt(v)}`.trim();
  const day = (ts) => (ts ? formatServerDate(Number(ts) * 1000, { day: 'numeric', month: 'short' }, i18n.language) : '');
  const date = (iso) => formatServerDate(iso, { day: 'numeric', month: 'short', year: 'numeric' }, i18n.language) || '';
  // A day key (YYYY-MM-DD) as "Mon, 24 Nov" (pay shippers by day)
  const dayText = (k) => (k ? formatServerDate(`${k}T12:00:00Z`, { weekday: 'short', day: 'numeric', month: 'short' }, i18n.language) || k : '');
  const [waBusy, setWaBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await api.get(payoutId ? `/cod/merchant-payouts/${payoutId}` : `/cod/merchants/${clientId}/preview${forDay ? `?day=${forDay}` : ''}`);
      if (r?.success) setData(r.data);
      else setError(r?.message || t('payouts.load_failed', 'Couldn’t load this statement. Try again.'));
    } catch { setError(t('payouts.load_failed', 'Couldn’t load this statement. Try again.')); }
  }, [payoutId, clientId, forDay, t]);
  useEffect(() => { setData(null); load(); }, [load]);
  // Pay from a day row's Pay button: the form opens once the day's sheet is here
  const [autoPay, setAutoPay] = useState(!!startPay);
  useEffect(() => {
    if (!autoPay || !data || data.status === 'paid') return;
    setAutoPay(false);
    const sm = data.summary;
    if (canPay && sm?.can_pay && sm.to_pay > 0 && !data.controls?.hold && !data.controls?.waiting) {
      setForm({ method: startMethod(data.client?.payout_method), reference: '', amount: plain(sm.to_pay) });
    }
  }, [autoPay, data, canPay]);

  const pay = async () => {
    setSaving(true);
    try {
      // Less than the whole balance: a part payment of that much (Nov 22 2026); the whole: no amount, as before
      const r = await api.post(`/cod/merchants/${clientId}/payout`, { method: form.method, reference: form.reference.trim() || undefined,
        ...(part ? { amount: plain(amountNum) } : {}), ...(forDay ? { day: forDay, ...(part ? {} : { expect: plain(s.to_pay) }) } : {}),
        ...(form.method === 'cash' && form.hub ? { warehouse_id: Number(form.hub) } : {}) });
      if (r?.success && r.waiting) {
        // Above the company's amount (D18): it waits for another admin
        showToast?.(t('payouts.waits_toast', { amount: money(r.data.amount), defaultValue: '{{amount}} waits for a second admin to confirm' }), 'success');
        setForm(null); load(); onPaid?.(null);
      } else if (r?.success) {
        const name = data.client.company_name || data.client.name || '';
        if (r.data.part) showToast?.(t('payouts.part_toast', { amount: money(r.data.amount), name, left: money(r.data.left), defaultValue: 'Recorded {{amount}} to {{name}}. {{left}} stays for the next payout.' }), 'success');
        else showToast?.(t('cod.merchants.paid_toast', { amount: money(r.data.amount), name, fees: money(r.data.fees_applied), defaultValue: 'Paid {{amount}} to {{name}} ({{fees}} in delivery fees settled)' }), 'success');
        setForm(null);
        setPayoutId(r.data.id);
        onPaid?.(r.data);
      } else if (r?.code === 'DAY_CHANGED') {
        // Something of that day came in or went since the sheet opened: show it again before paying (Nov 24 2026)
        showToast?.(t('payouts.byday.changed', { amount: money(r.data?.pay), defaultValue: 'This day comes to {{amount}} now. Look at it again before paying.' }), 'error');
        setForm(null); load(); onPaid?.(null);
      } else showToast?.(r?.message || t('cod.merchants.pay_failed', 'The payout could not be recorded.'), 'error');
    } catch { showToast?.(t('cod.merchants.pay_failed', 'The payout could not be recorded.'), 'error'); }
    setSaving(false);
  };

  // Hold, release, confirm or cancel (release 2.1d); each reloads the sheet and the page
  const act = async (path, body, okText) => {
    setSaving(true);
    try {
      const r = await api.post(path, body || {});
      if (r?.success) {
        showToast?.(okText, 'success'); setHoldForm(null);
        // A confirmed payout opens as paid, as after Pay
        if (path.endsWith('/confirm') && r.data?.id) setPayoutId(r.data.id); else await load();
        onPaid?.(r.data?.amount != null && r.data?.id ? r.data : null);
      } else showToast?.(r?.message || t('cod.merchants.pay_failed', 'The payout could not be recorded.'), 'error');
    } catch { showToast?.(t('cod.merchants.pay_failed', 'The payout could not be recorded.'), 'error'); }
    setSaving(false);
  };
  // Undo a payout made (admins, Nov 22 2026): nothing was paid, or only part (recorded in its place at the same time)
  const undo = async () => {
    setSaving(true);
    try {
      const r = await api.post(`/cod/merchant-payouts/${payoutId}/undo`, { reason: undoForm.reason.trim(), ...(undoForm.mode === 'part' ? { paid_amount: plain(parseAmount(undoForm.amount)) } : {}) });
      if (r?.success) {
        const rep = r.data?.replacement;
        showToast?.(rep
          ? t('payouts.undone_part_toast', { number: r.data.number, amount: money(rep.amount), part: rep.number, defaultValue: '{{number}} undone. {{amount}} recorded as {{part}}.' })
          : t('payouts.undone_toast', { number: r.data.number, defaultValue: '{{number}} undone. What it paid is owed to the shipper again.' }), 'success');
        setUndoForm(null);
        await load();
        onPaid?.(null);
      } else {
        const d = r?.data || {};
        showToast?.(r?.code && UNDO_FALLBACK[r.code]
          ? t(`payouts.undo_err.${r.code}`, { number: d.number || '', order: d.order || '', invoice: d.invoice || '', case: d.case || '', day: d.day || '', defaultValue: UNDO_FALLBACK[r.code] })
          : (r?.message || t('payouts.undo_failed', 'The payout could not be undone. Try again.')), 'error');
      }
    } catch { showToast?.(t('payouts.undo_failed', 'The payout could not be undone. Try again.'), 'error'); }
    setSaving(false);
  };
  const whatsapp = () => {
    if (!data) return;
    const text = t('payouts.wa_text', { name: name || '', company: tenant?.name || '', amount: money(s.to_pay), count: codLines,
      defaultValue: 'Hello {{name}}, your statement from {{company}}: {{count}} orders, to pay now {{amount}}.' });
    window.open(`https://wa.me/${waDigits(data.client?.phone)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };
  // A day's sheet (pay shippers by day): the message carries a link to the shipper's statement PDF for that day (or the days
  // carried into it), with its Net amount column; the window opens first so the browser lets it through
  const whatsappDay = async () => {
    if (!data || waBusy) return;
    const k = data.payout?.day || data.day?.day;
    const from = data.payout?.from || data.day?.from || k;
    const w = window.open('about:blank', '_blank');
    setWaBusy(true);
    try {
      const lang = i18n.language;
      const r = await api.post('/clients/statements/links', { client_ids: [data.client.id], from, to: k, lang: pdfLang(lang), labels: pdfLabels(lang, true) });
      const url = r?.success ? r.data?.[0]?.url : null;
      if (!url) throw new Error('no link');
      const when = from && from < k ? t('merchantStatement.pdf.period', { from: dayText(from), to: dayText(k), defaultValue: '{{from}} to {{to}}' }) : dayText(k);
      const text = paid
        ? t('payouts.byday.wa_paid', { name: name || '', company: tenant?.name || '', amount: money(data.payout.amount), day: when, number: data.payout.number, url,
          defaultValue: 'Hello {{name}}, {{company}} paid you {{amount}} for {{day}} ({{number}}). Your statement: {{url}}' })
        : t('payouts.byday.wa_text', { name: name || '', company: tenant?.name || '', day: when, n: codLines, amount: money(s.to_pay), url,
          defaultValue: 'Hello {{name}}, your statement for {{day}} from {{company}}: orders {{n}}, net amount {{amount}}. {{url}}' });
      const target = `https://wa.me/${waDigits(data.client?.phone)}?text=${encodeURIComponent(text)}`;
      if (w) { w.opener = null; w.location.href = target; } else window.open(target, '_blank', 'noopener,noreferrer');
    } catch {
      if (w) w.close();
      showToast?.(t('payouts.byday.wa_failed', 'Couldn’t make the statement link. Try again.'), 'error');
    }
    setWaBusy(false);
  };

  const pdf = async () => {
    setPdfBusy(true);
    const ok = await downloadPayoutPdf({ payoutId, clientId: payoutId ? null : clientId, lang: i18n.language, day: payoutId ? null : forDay }).catch(() => false);
    if (!ok) showToast?.(t('payouts.pdf_failed', 'Couldn’t make the PDF. Try again.'), 'error');
    setPdfBusy(false);
  };

  const s = data?.summary;
  const paid = data?.status === 'paid';
  const isPart = paid && !!data?.payout?.part;    // a part payment made (Nov 22 2026)
  const undone = paid ? data?.payout?.undone || null : null; // an undone payout: who, when, why
  // "Amount paid now": the whole balance unless less is typed; less is a part payment
  const amountNum = form ? parseAmount(form.amount) : NaN;
  const amountOk = !!form && Number.isFinite(amountNum) && amountNum > 0.004 && amountNum <= (Number(s?.to_pay) || 0) + 0.004;
  const part = amountOk && amountNum < (Number(s?.to_pay) || 0) - 0.004;
  const left = part ? Math.round(((Number(s.to_pay) || 0) - amountNum) * 100) / 100 : 0;
  const undoAmount = undoForm?.mode === 'part' ? parseAmount(undoForm.amount) : NaN;
  const undoOk = !!undoForm && undoForm.reason.trim().length >= 3
    && (undoForm.mode !== 'part' || (Number.isFinite(undoAmount) && undoAmount > 0.004 && undoAmount < (Number(data?.payout?.amount) || 0) - 0.004));
  const ctl = data?.controls || null; // the hold and the payout waiting for a second admin (release 2.1d)
  const mineWaiting = !!ctl?.waiting && Number(ctl.waiting.by_id) === Number(user?.id);
  const name = data ? (data.client.company_name || data.client.name || '') : '';
  const codLines = data ? data.lines.filter(l => l.kind === 'cod').length : 0;
  // Pay shippers by day: the day of this sheet (its row) or of this payout made
  const dayRow = !paid ? data?.day || null : null;
  const paidDay = paid ? data?.payout?.day || null : null;
  const owesDay = !!dayRow && Number(s?.to_pay) < -0.004;
  const dayLabel = (k, from) => (from && from < k ? t('merchantStatement.pdf.period', { from: dayText(from), to: dayText(k), defaultValue: '{{from}} to {{to}}' }) : dayText(k));
  const rows = s ? [
    ['cod', t('payouts.sum.cod', { count: s.cod.orders, defaultValue: 'Cash collected · {{count}} orders' }), s.cod.amount],
    ['fees', t('payouts.sum.fees', { count: s.fees.orders, defaultValue: 'Delivery fees · {{count}}' }), -s.fees.amount],
    ['failed', t('payouts.sum.failed', { count: s.failed.orders, defaultValue: 'Failed delivery charges · {{count}}' }), -s.failed.amount],
    ['returns', t('payouts.sum.returns', { count: s.returns.orders, defaultValue: 'Return trips · {{count}}' }), -s.returns.amount],
    ['refunds', t('payouts.sum.refunds', { count: s.refunds.count, defaultValue: 'Refunds we paid customers · {{count}}' }), -s.refunds.amount],
    ['credits', t('payouts.kind.credit', 'Credit paid back'), s.credits],
    ['cases', t('merchantCases.sum_cases', { count: Number(s.cases?.count) || 0, replace: { count: (Number(s.cases?.count) || 0).toLocaleString('en-US') }, defaultValue: 'Case credits · {{count}}' }), Number(s.cases?.amount) || 0],
    // Invoices paid from the shipper's balance, taken by this payout (Velora, Nov 19 2026)
    ['balance_pay', t('payouts.sum.balance_pay', { count: Number(s.balance_pay?.count) || 0, defaultValue: 'Invoices paid from the balance · {{count}}' }), -(Number(s.balance_pay?.amount) || 0)],
    // Part payments made before, taken off here (Nov 22 2026)
    ['part_paid', t('payouts.sum.part_paid', { count: Number(s.part_paid?.count) || 0, defaultValue: 'Part payments made before · {{count}}' }), -(Number(s.part_paid?.amount) || 0)],
    ['previous', t('payouts.kind.previous', 'Balance from the previous system'), s.previous],
  ].filter(([k, , v]) => k === 'cod' || Math.abs(v) > 0.004) : [];
  const kindText = (l) => ({
    fee: t('payouts.kind.fee', 'Delivery fee'), failed: t('payouts.kind.failed', 'Failed delivery charge'), return: t('payouts.kind.return', 'Return trip'),
    refund: t('payouts.kind.refund', 'Refund we paid a customer'), credit: t('payouts.kind.credit', 'Credit paid back'), previous: t('payouts.kind.previous', 'Balance from the previous system'),
    case: t('merchantCases.kind_case_credit', 'Case credit'), balance_pay: t('payouts.kind.balance_pay', 'Invoice paid from the balance'),
    part_paid: t('payouts.kind.part_paid', 'Part payment made before'),
  }[l.kind] || '');
  const signed = (v) => (v < 0 ? `− ${amt(-v)}` : amt(v));

  return (
    <div className="mpy-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose?.(); }}>
      <aside ref={ref} className="mpy-sheet" role="dialog" aria-modal="true" aria-labelledby="mpy-sheet-title">
        <header className="mpy-sheet-head">
          <div>
            <h2 id="mpy-sheet-title">{name || '…'}</h2>
            {data && (
              <p>{paid
                ? (isPart ? t('payouts.sheet.part_sub', { date: date(data.payout.at), number: data.payout.number, defaultValue: 'Part payment {{date}} · {{number}}' })
                  : t('payouts.sheet.paid_sub', { date: date(data.payout.at), number: data.payout.number, defaultValue: 'Paid {{date}} · {{number}}' }))
                : dayRow ? t('payouts.byday.sheet_sub', { day: dayLabel(dayRow.day, dayRow.from), n: codLines, defaultValue: '{{day}} · Orders: {{n}}' })
                : data.last_payout
                  ? t('payouts.sheet.since', { date: date(data.last_payout.at), count: codLines, defaultValue: 'Since the last payout on {{date}} · {{count}} orders' })
                  : t('payouts.sheet.first', { count: codLines, defaultValue: 'First payout · {{count}} orders' })}</p>
            )}
          </div>
          <button type="button" className="mpy-x" onClick={() => !saving && onClose?.()} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>

        <div className="mpy-sheet-body">
          {error && <div className="mpy-error" role="alert">{error}</div>}
          {!data && !error && <div className="mpy-muted" style={{ padding: 24 }}>{t('common.loading', 'Loading…')}</div>}
          {data && (<>
            <div className="mpy-chips">
              {paid && data.payout.method && <span className="mpy-chip">{[methodLabel(t, data.payout.method), data.payout.reference].filter(Boolean).join(' · ')}</span>}
              {paid && data.payout.by && <span className="mpy-chip muted">{t('payouts.sheet.by', { name: data.payout.by, defaultValue: 'By {{name}}' })}</span>}
              {!paid && ctl?.waiting && <span className="mpy-chip blue">{ctl.waiting.part
                ? t('payouts.chip_waiting_part', { amount: money(ctl.waiting.amount), name: ctl.waiting.by || '', defaultValue: 'Part payment of {{amount}} waits for a second admin · asked by {{name}}' })
                : t('payouts.chip_waiting', { amount: money(ctl.waiting.amount), name: ctl.waiting.by || '', defaultValue: '{{amount}} waits for a second admin · asked by {{name}}' })}</span>}
              {paidDay && <span className="mpy-chip blue">{t('payouts.byday.for_day', { day: dayLabel(paidDay, data.payout.from), defaultValue: 'For {{day}}' })}</span>}
              {isPart && <span className="mpy-chip amber">{t('payouts.chip_part', 'Part payment')}</span>}
              {undone && <span className="mpy-chip red">{t('payouts.chip_undone', 'Undone')}</span>}
              {!paid && ctl?.hold && <span className="mpy-chip amber">{t('payouts.chip_hold', { reason: ctl.hold.reason, defaultValue: 'On hold · {{reason}}' })}</span>}
              {!paid && data.last_payout && <span className="mpy-chip muted">{t('payouts.sheet.last', { amount: money(data.last_payout.amount), date: date(data.last_payout.at), defaultValue: 'Last paid {{amount}} on {{date}}' })}</span>}
            </div>

            {/* An undone payout (Nov 22 2026): who, when, why, and the part payment recorded in its place */}
            {undone && (
              <div className="mpy-undone" role="note">
                <b>{t('payouts.undone_banner', { date: date(undone.at), name: undone.by || '', defaultValue: 'Undone {{date}} by {{name}}' })}</b>
                {undone.reason && <span>{undone.reason}</span>}
                <span>{t('payouts.undone_note', 'Nothing of it counts any more: what it paid or settled is open again.')}</span>
                {data.payout.replaced_by && (
                  <button type="button" className="mpy-link" onClick={() => setPayoutId(data.payout.replaced_by.id)}>
                    {t('payouts.replaced_by', { amount: money(data.payout.replaced_by.amount), number: data.payout.replaced_by.number, defaultValue: 'Only {{amount}} was paid: see {{number}}' })}
                  </button>
                )}
              </div>
            )}
            {isPart && data.payout.replaces && (
              <p className="mpy-note">
                <button type="button" className="mpy-link" onClick={() => setPayoutId(data.payout.replaces.id)}>
                  {t('payouts.replaces', { number: data.payout.replaces.number, defaultValue: 'Recorded in place of {{number}}, which was undone' })}
                </button>
              </p>
            )}
            {isPart ? (
              <section className="mpy-box">
                {data.payout.balance_before != null && <div className="mpy-kv"><span>{t('payouts.sum.ready_before', 'Ready to pay before this payment')}</span><b>{money(data.payout.balance_before)}</b></div>}
                <div className={`mpy-kv total${undone ? ' gone' : ''}`}><span>{t('payouts.sum.paid', 'Paid to the merchant')}</span><b>{money(s.to_pay)}</b></div>
                {data.payout.left != null && !undone && <div className="mpy-kv warn"><span>{t('payouts.sum.left', 'Still owed, paid at the next payout')}</span><b>{money(data.payout.left)}</b></div>}
              </section>
            ) : (
            <section className="mpy-box">
              {rows.map(([k, label, v]) => (
                <div key={k} className="mpy-kv"><span>{label}</span><b className={v < 0 ? 'neg' : k === 'cod' ? 'pos' : ''}>{v < 0 ? `− ${money(-v)}` : `${k === 'cod' ? '+ ' : ''}${money(v)}`}</b></div>
              ))}
              <div className={`mpy-kv total${undone ? ' gone' : ''}${owesDay ? ' owes' : ''}`}>
                <span>{paid ? t('payouts.sum.paid', 'Paid to the merchant') : owesDay ? t('payouts.sum.owes', 'The shipper owes, taken off their next day') : t('payouts.sum.to_pay', 'To pay now')}</span>
                <b>{money(owesDay ? -s.to_pay : s.to_pay)}</b></div>
              {/* A day carries what earlier days of the shipper owed (pay shippers by day): their lines are above, in the sum */}
              {dayRow && dayRow.carried < -0.004 && (
                <p className="mpy-note">{t('payouts.byday.carried_row', { from: dayText(dayRow.from), defaultValue: 'Owed from {{from}}, taken off here' })}</p>
              )}
              {dayRow && dayRow.status !== 'ready' && dayRow.status !== 'drivers' && (
                <p className="mpy-note">{dayRow.carried_to
                  ? t('payouts.byday.carried_to', { day: dayText(dayRow.carried_to), defaultValue: 'This day is paid together with {{day}}.' })
                  : t('payouts.byday.carried_next', 'This day is paid together with the shipper’s next day.')}</p>
              )}
              {!paid && s.with_drivers?.amount > 0 && (
                <div className="mpy-kv warn"><span>{t('payouts.sum.with_drivers', { count: s.with_drivers.orders, defaultValue: 'Still with drivers, paid next time · {{count}} orders' })}</span><b>{money(s.with_drivers.amount)}</b></div>
              )}
              {!paid && s.left_over > 0 && <p className="mpy-note">{t('payouts.sheet.left_over', { amount: money(s.left_over), defaultValue: '{{amount}} in fees, refunds or old balances can’t come off this payout: they wait for the next one.' })}</p>}
            </section>
            )}

            {!isPart && <h3 className="mpy-sub">{t('payouts.lines', 'Every line')}</h3>}
            {isPart ? null : data.lines.length ? (
              <div className="mpy-lines">
                <table>
                  <thead><tr><th>{t('payouts.col.day', 'Day')}</th><th>{t('payouts.col.order', 'Order')}</th><th className="num">{t('payouts.col.cod', 'COD')}</th><th className="num">{t('payouts.col.fee', 'Fee')}</th><th className="num">{t('payouts.col.net', 'Net')}</th></tr></thead>
                  <tbody>
                    {data.lines.slice(0, MAX_LINES).map((l, i) => (
                      <tr key={`${l.kind}-${l.order_id || l.invoice_number || i}-${i}`}>
                        <td className="mpy-muted">{day(l.ts)}</td>
                        <td>
                          <b>{l.order_number ? <bdi dir="ltr">{l.order_number}</bdi> : l.invoice_number || (l.payout_number ? <bdi dir="ltr">{l.payout_number}</bdi> : kindText(l))}</b>
                          <div className="mpy-muted">{l.kind === 'cod'
                            ? [l.reference_id, l.recipient_name, l.planned ? t('merchantStatement.memo.planned', { amount: money(l.planned), defaultValue: 'planned {{amount}}' }) : ''].filter(Boolean).join(' · ')
                            // A case credit (release 1.8f-f): "Case 12: Missing cash on TRS-4688" under its order number
                            : l.kind === 'case' ? (caseLine(t, l) || kindText(l))
                              : (l.order_number || l.invoice_number || l.payout_number ? kindText(l) : l.notes || '')}</div>
                          {/* The extra charges in this fee, named (release 1.6c) */}
                          {l.extras?.length ? <div className="mpy-extras" style={{ marginTop: 2, fontSize: 12, color: '#244066' }}>{l.extras.map(x => `${x.name} + ${money(x.amount)}`).join(' · ')}</div> : null}
                          <div className="mpy-muted mpy-ln-phone">
                            {day(l.ts)} · {t('payouts.col.cod', 'COD')} <bdi dir="ltr">{l.cod ? signed(l.cod) : '0'}</bdi> · {t('payouts.col.fee', 'Fee')} <bdi dir="ltr">{l.fee ? signed(l.fee) : '0'}</bdi>
                          </div>
                        </td>
                        <td className="num">{l.cod ? signed(l.cod) : '0'}</td>
                        <td className="num">{l.fee ? signed(l.fee) : '0'}</td>
                        <td className={`num ${l.net < 0 ? 'neg' : ''}`}>{signed(l.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.lines.length > MAX_LINES && <p className="mpy-muted" style={{ padding: '8px 12px' }}>{t('payouts.more_lines', { count: data.lines.length - MAX_LINES, defaultValue: '{{count}} more lines · download the PDF for all' })}</p>}
              </div>
            ) : <p className="mpy-muted">{t('payouts.empty_lines', 'Nothing to pay')}</p>}

            {form && (
              <div className="mpy-payform">
                {/* The amount paid now (owner, Nov 22 2026): the whole balance unless less is typed; less is a part payment */}
                <label className="mpy-amount">{t('payouts.amount_label', 'Amount paid now')}
                  <input inputMode="decimal" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value.replace(/[^\d.,]/g, '') }))} disabled={saving}
                    aria-invalid={!amountOk} aria-describedby="mpy-amount-hint" />
                  <small id="mpy-amount-hint" className={`mpy-hint${amountOk ? '' : ' bad'}`}>
                    {!amountOk ? t('payouts.amount_bad', { amount: money(s.to_pay), defaultValue: 'Type an amount above 0, up to {{amount}}' })
                      : part ? (dayRow ? t('payouts.byday.part_left_day', { left: money(left), defaultValue: 'A part payment: {{left}} stays open on this day' })
                        : t('payouts.part_left', { left: money(left), defaultValue: 'A part payment: {{left}} stays for the next payout' }))
                        : dayRow ? t('payouts.byday.pays_whole_day', { amount: money(s.to_pay), defaultValue: 'Pays all of this day: {{amount}}' })
                        : t('payouts.pays_whole', { amount: money(s.to_pay), defaultValue: 'Pays the whole balance: {{amount}}' })}
                  </small>
                </label>
                <label>{t('cod.merchants.method', 'Paid by')}
                  <select value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value }))} disabled={saving}>
                    {PAY_METHODS.map(m => <option key={m} value={m}>{methodLabel(t, m)}</option>)}
                  </select>
                </label>
                <label>{t('payouts.ref_label', 'Note or transfer number, optional')}
                  <input value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} maxLength={100} disabled={saving}
                    placeholder={t('payouts.ref_ph', 'For example FT26112201')} aria-describedby="mpy-ref-hint" />
                  <small id="mpy-ref-hint" className="mpy-hint">{t('payouts.ref_hint', 'A note only, never an amount')}</small>
                </label>
                {/* A note that reads like an amount while the whole balance is paid: say so, and offer to pay that instead */}
                {!part && noteLooksLikeAmount(form.reference, s.to_pay) && (
                  <div className="mpy-ref-warn" role="alert">
                    <span>{t('payouts.ref_amount_warn', { typed: form.reference.trim(), amount: money(s.to_pay), defaultValue: '{{typed}} is only a note. This records the whole balance: {{amount}}.' })}</span>
                    <button type="button" className="mpy-btn small" onClick={() => setForm(f => ({ ...f, amount: plain(noteNumber(f.reference)), reference: '' }))} disabled={saving}>
                      {t('payouts.ref_use_amount', { typed: form.reference.trim(), defaultValue: 'Pay {{typed}} instead' })}
                    </button>
                  </div>
                )}
                {form.method === 'cash' && <HubPick t={t} value={form.hub || ''} onChange={v => setForm(f => ({ ...f, hub: v }))} disabled={saving} />}
                <p className="mpy-note">{t('cod.merchants.confirm_text', 'This records the payout; it doesn’t send money. Make the transfer yourself.')}</p>
              </div>
            )}
          </>)}
        </div>

        {data && !paid && canPay && holdForm != null && (
          <div className="mpy-holdform">
            <label>{t('payouts.hold_reason', 'Why are the payouts on hold?')}
              <input value={holdForm} onChange={e => setHoldForm(e.target.value)} maxLength={255} placeholder={t('payouts.hold_ph', 'For example a claim open')} disabled={saving} autoFocus />
            </label>
            <div className="mpy-holdform-btns">
              <button type="button" className="mpy-btn" onClick={() => setHoldForm(null)} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
              <button type="button" className="mpy-btn primary" disabled={saving || !holdForm.trim()}
                onClick={() => act(`/cod/merchants/${clientId}/hold`, { reason: holdForm.trim() }, t('payouts.held_toast', 'Payouts on hold'))}>{t('payouts.hold', 'Hold payouts')}</button>
            </div>
          </div>
        )}
        {data && paid && canPay && !undone && undoForm && (
          <div className="mpy-holdform mpy-undoform">
            <b>{t('payouts.undo_title', { number: data.payout.number, defaultValue: 'Undo {{number}}?' })}</b>
            <p className="mpy-note">{t('payouts.undo_text', 'Its orders, fees and refunds open again, its cash goes back to the hub, and the statement and the shipper\u2019s portal leave it out. Zoho Books or QuickBooks get it reversed.')}</p>
            <div className="mpy-undo-modes" role="radiogroup" aria-label={t('payouts.undo_what', 'What was really paid?')}>
              <label><input type="radio" name="mpy-undo-mode" checked={undoForm.mode === 'none'} onChange={() => setUndoForm(f => ({ ...f, mode: 'none' }))} disabled={saving} /> {t('payouts.undo_none', 'Nothing was paid')}</label>
              <label><input type="radio" name="mpy-undo-mode" checked={undoForm.mode === 'part'} onChange={() => setUndoForm(f => ({ ...f, mode: 'part' }))} disabled={saving} /> {t('payouts.undo_part', 'Only part was paid')}</label>
            </div>
            {undoForm.mode === 'part' && (
              <label>{t('payouts.undo_amount', { amount: money(data.payout.amount), defaultValue: 'Amount really paid (less than {{amount}})' })}
                <input inputMode="decimal" value={undoForm.amount} onChange={e => setUndoForm(f => ({ ...f, amount: e.target.value.replace(/[^\d.,]/g, '') }))} disabled={saving} autoFocus />
                <small className="mpy-hint">{t('payouts.undo_amount_hint', 'Recorded as a part payment at the same time, by the same method, from the same hub.')}</small>
              </label>
            )}
            <label>{t('payouts.undo_reason', 'Why is it undone?')}
              <input value={undoForm.reason} onChange={e => setUndoForm(f => ({ ...f, reason: e.target.value }))} maxLength={300} disabled={saving}
                placeholder={t('payouts.undo_ph', 'For example only AED 50 was paid in cash')} />
            </label>
            <div className="mpy-holdform-btns">
              <button type="button" className="mpy-btn" onClick={() => setUndoForm(null)} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
              <button type="button" className="mpy-btn danger" onClick={undo} disabled={saving || !undoOk}>{saving ? t('cod.merchants.paying', 'Recording…') : t('payouts.undo_button', 'Undo payout')}</button>
            </div>
          </div>
        )}
        {data && !paid && <p className="mpy-note mpy-sheet-note">{t('payouts.portal_note', { name, defaultValue: '{{name}} sees their payouts in their portal.' })}</p>}
        {data && (
          <footer className="mpy-sheet-foot">
            {!paid && canPay && ctl?.hold && (
              <button type="button" className="mpy-btn primary" disabled={saving} onClick={() => act(`/cod/merchants/${clientId}/release`, {}, t('payouts.released_toast', 'Payouts released'))}>
                {t('payouts.release', 'Release payouts')}
              </button>
            )}
            {!paid && canPay && ctl?.waiting && !ctl?.hold && (<>
              {!mineWaiting && (
                <button type="button" className="mpy-btn primary" disabled={saving}
                  onClick={() => act(`/cod/payout-requests/${ctl.waiting.id}/confirm`, {}, t('payouts.confirmed_toast', 'Payout confirmed and recorded'))}>
                  <Check width={15} height={15} /> {t('payouts.confirm_amount', { amount: money(ctl.waiting.part ? ctl.waiting.amount : s.to_pay), defaultValue: 'Confirm {{amount}}' })}
                </button>
              )}
              {mineWaiting && <span className="mpy-wait">{t('payouts.waiting_other', 'Another admin confirms it')}</span>}
              <button type="button" className="mpy-btn" disabled={saving}
                onClick={() => act(`/cod/payout-requests/${ctl.waiting.id}/cancel`, {}, t('payouts.cancelled_toast', 'Payout cancelled'))}>{t('payouts.cancel_request', 'Cancel it')}</button>
            </>)}
            {!paid && canPay && !ctl?.hold && !ctl?.waiting && s.can_pay && s.to_pay > 0 && (form ? (<>
              <button type="button" className="mpy-btn" onClick={() => setForm(null)} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
              <button type="button" className="mpy-btn primary" onClick={pay} disabled={saving || hubMissing || !amountOk} data-modal-primary>
                {saving ? t('cod.merchants.paying', 'Recording…') : <><Check width={15} height={15} /> {part
                  ? t('payouts.record_part', { amount: money(amountNum), defaultValue: 'Record part payment of {{amount}}' })
                  : t('cod.merchants.record', { amount: money(s.to_pay), defaultValue: 'Record payout of {{amount}}' })}</>}
              </button>
            </>) : (
              <button type="button" className="mpy-btn primary" onClick={() => setForm({ method: startMethod(data.client?.payout_method), reference: '', amount: plain(s.to_pay) })}>
                {t('payouts.pay_amount', { amount: money(s.to_pay), defaultValue: 'Pay {{amount}}' })}
              </button>
            ))}
            {/* The statement stays one click away while the payout is being confirmed (owner, Nov 21 2026: the shipper's
                statement should come out before we pay them), named after the shipper and the day */}
            <button type="button" className="mpy-btn" onClick={pdf} disabled={pdfBusy}><Page width={15} height={15} /> {t('payouts.pdf_button', 'PDF')}</button>
            {!form && !paid && !dayRow && data.client?.phone && <button type="button" className="mpy-btn" onClick={whatsapp}>{t('payouts.send_whatsapp', 'Send on WhatsApp')}</button>}
            {!form && (dayRow || (paidDay && !undone)) && data.client?.phone && (
              <button type="button" className="mpy-btn" onClick={whatsappDay} disabled={waBusy}>{t('payouts.send_whatsapp', 'Send on WhatsApp')}</button>
            )}
            {!form && !paid && canPay && !ctl?.hold && holdForm == null && <button type="button" className="mpy-btn ghost" onClick={() => setHoldForm('')} disabled={saving}>{t('payouts.hold', 'Hold payouts')}</button>}
            {!form && data.client.id && <Link className="mpy-btn ghost" to={`/clients/${data.client.id}/statement`}>{t('payouts.full_statement', 'Full statement')}</Link>}
            {/* Undo (admins, Nov 22 2026): a payout recorded wrong, for example the whole balance when 50 was paid */}
            {paid && canPay && !undone && !undoForm && (
              <button type="button" className="mpy-btn ghost danger" onClick={() => setUndoForm({ mode: 'none', amount: '', reason: '' })} disabled={saving}>{t('payouts.undo', 'Undo payout')}</button>
            )}
          </footer>
        )}
      </aside>
    </div>
  );
}
