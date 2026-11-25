/**
 * InvoicePayDialog: Record payment on one order invoice (the order invoices page, /invoices?view=orders). Velora, Nov 19
 * 2026: "Mark an invoice paid from the merchant's available balance, cash or bank transfer". The amount (what is left by
 * default; a part payment leaves the rest due), how it was paid and a reference. From the shipper's balance shows only
 * when the balance holds something (GET /invoices/:id/balance-room), at most that; the next payout takes it from their
 * cash and their statement shows it (lib/balance-pay.js). POST /invoices/:id/record-payment.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import { INVOICE_PAY_METHODS, payMethodLabel } from './periodInvoiceDocs';
import './InvoicePayDialog.css';

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

export default function InvoicePayDialog({ invoice, currency, showToast, onClose, onDone }) {
  const { t } = useTranslation();
  const money = (v) => `${currency} ${(Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
  const left = round2(Math.max(0, (Number(invoice.total_amount) || 0) - (Number(invoice.amount_paid) || 0)));
  const [amount, setAmount] = useState(String(left));
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [room, setRoom] = useState(null); // what the shipper's balance can pay on it now
  const [saving, setSaving] = useState(false);
  const ref = useModalA11y(true, () => !saving && onClose(), { closeOnEsc: !saving });

  useEffect(() => {
    let live = true;
    if (!invoice.client_id) return undefined;
    api.get(`/invoices/${invoice.id}/balance-room`).then((r) => { if (live && r?.success) setRoom(Number(r.data?.balance_room) || 0); }).catch(() => {});
    return () => { live = false; };
  }, [invoice.id, invoice.client_id]);

  const canBalance = room != null && room > 0.004;
  const fromBalance = method === 'balance';
  const cap = fromBalance ? Math.min(left, room || 0) : left;
  const amt = Number(String(amount).replace(',', '.'));
  const ok = amt > 0 && amt <= cap + 0.004;
  const methods = canBalance ? ['balance', ...INVOICE_PAY_METHODS] : INVOICE_PAY_METHODS;
  const choose = (m) => {
    setMethod(m);
    if (m === 'balance' && room != null && amt > room + 0.004) setAmount(String(round2(Math.min(left, room))));
  };

  const save = async () => {
    if (!ok || saving) return;
    setSaving(true);
    try {
      const r = await api.post(`/invoices/${invoice.id}/record-payment`, { amount: amt, payment_method: method, reference: reference.trim() || undefined });
      if (r?.success) {
        showToast(r.data?.status === 'paid' ? t('periodInvoices.paid_toast', 'Payment recorded · the invoice is paid')
          : t('periodInvoices.part_toast', { amount: money(amt), left: money(left - amt), defaultValue: '{{amount}} recorded · {{left}} left' }), 'success');
        onDone();
      } else showToast(r?.message || t('periodInvoices.pay_failed', 'Couldn’t record the payment.'), 'error');
    } catch (err) { showToast(err?.message || t('periodInvoices.pay_failed', 'Couldn’t record the payment.'), 'error'); }
    setSaving(false);
  };

  const note = amt > left + 0.004 ? t('periodInvoices.pay_too_much', { amount: money(left), defaultValue: 'At most {{amount}} is left to pay.' })
    : fromBalance && amt > cap + 0.004 ? t('periodInvoices.balance_too_much', { amount: money(room), defaultValue: 'At most {{amount}} is in the shipper’s balance.' })
    : fromBalance ? t('periodInvoices.balance_note', { amount: money(room), defaultValue: 'The shipper’s balance holds {{amount}}. Their next payout takes this from their cash, and their statement shows it.' })
    : t('invoicePay.part_note', 'A part payment leaves the rest due.');

  return (
    <div className="ipd-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div ref={ref} className="ipd" role="dialog" aria-modal="true" aria-labelledby="ipd-title">
        <header className="ipd-head">
          <div>
            <h2 id="ipd-title">{t('periodInvoices.record_payment', 'Record payment')}</h2>
            <p><bdi dir="ltr">{invoice.invoice_number}</bdi>{invoice.client_name ? ` · ${invoice.client_name}` : ''} · {t('invoicePay.left', { amount: money(left), defaultValue: '{{amount}} left to pay' })}</p>
          </div>
          <button type="button" className="ipd-x" onClick={onClose} disabled={saving} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button>
        </header>
        <div className="ipd-body">
          <label>{t('periodInvoices.pay_amount', 'Amount')}
            <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} disabled={saving} aria-invalid={!ok} />
          </label>
          <label>{t('cod.merchants.method', 'Paid by')}
            <select value={method} onChange={e => choose(e.target.value)} disabled={saving}>
              {methods.map(m => <option key={m} value={m}>{payMethodLabel(t, m)}</option>)}
            </select>
          </label>
          <label className="wide">{t('cod.merchants.reference', 'Reference, optional')}
            <input value={reference} onChange={e => setReference(e.target.value)} maxLength={100} disabled={saving} />
          </label>
          <p className={`ipd-note wide${(amt > left + 0.004) || (fromBalance && amt > cap + 0.004) ? ' bad' : ''}`}>{note}</p>
        </div>
        <footer className="ipd-foot">
          <button type="button" className="ipd-btn" onClick={onClose} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
          <button type="button" className="ipd-btn primary" onClick={save} disabled={saving || !ok} data-modal-primary>
            {saving ? t('cod.merchants.paying', 'Recording…') : <><Check width={15} height={15} /> {t('periodInvoices.record_amount', { amount: ok ? money(amt) : '', defaultValue: 'Record {{amount}}' })}</>}
          </button>
        </footer>
      </div>
    </div>
  );
}
