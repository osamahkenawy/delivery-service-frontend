/**
 * SenderPaybacks: Merchant payouts' "Senders" part (release 2.1s-b; SENDERS.md D88, D89; Figma S3 329:11063).
 * People who aren't merchants and sent a parcel with cash to collect at the door: one row per order with the sender,
 * the order, the item price, the delivery fee (who paid it, or what comes off their cash), what to pay back and where
 * the cash is (Ready once the driver handed it in, With the driver before). Admins pay a ready one back
 * (POST /cod/senders/payback): in cash at a hub (out of the cash box) or by bank transfer; then the receipt goes on
 * WhatsApp with the message written. Shown only when something is owed to a sender.
 */
import { useState } from 'react';
import { Check, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import { formatServerDate, fmtServerTime } from '../../lib/dates';
import useModalA11y from '../../hooks/useModalA11y';
import HubPick, { useHubNeeded } from '../warehouses/HubPick';

const METHODS = ['cash', 'bank_transfer'];
const FIRST_ROWS = 8;
// A name in another script keeps its own direction inside the sentence (Unicode first strong isolate)
const iso = (v) => `${String.fromCharCode(0x2068)}${v ?? ''}${String.fromCharCode(0x2069)}`;
const waDigits = (phone) => String(phone || '').trim().replace(/^00/, '').replace(/\D/g, '');

export default function SenderPaybacks({ t, lang, data, money, isAdmin, company, showToast, onPaid, open, setOpen }) {
  const [showAll, setShowAll] = useState(false);
  const rows = data?.rows || [];
  if (!rows.length) return null;
  const s = data.summary || {};
  const shown = showAll ? rows : rows.slice(0, FIRST_ROWS);

  const dayOf = (v) => formatServerDate(v, { year: 'numeric', month: '2-digit', day: '2-digit' }, 'en-CA');
  const delivered = (iso) => {
    if (!iso) return '';
    const d = dayOf(iso);
    if (d === dayOf(new Date())) return t('senders.delivered_today', { time: fmtServerTime(iso, lang), defaultValue: 'Delivered today {{time}}' });
    if (d === dayOf(new Date(Date.now() - 86400000))) return t('senders.delivered_yesterday', 'Delivered yesterday');
    return t('senders.delivered_on', { date: formatServerDate(iso, { day: 'numeric', month: 'short' }, lang), defaultValue: 'Delivered {{date}}' });
  };
  const feeText = (fee) => {
    if (fee.state === 'door') return [t('senders.fee_door', 'Paid by the receiver at the door'), money(fee.amount), ''];
    if (fee.state === 'receiver_short') return [t('senders.fee_receiver_short', 'The receiver didn’t pay it'), `− ${money(fee.from_cash)} ${t('senders.fee_taken', 'taken from the sender’s cash')}`, 'neg'];
    if (fee.state === 'not_paid') return [t('senders.fee_not_paid', 'Not paid yet'), `− ${money(fee.from_cash)} ${t('senders.fee_taken', 'taken from the sender’s cash')}`, 'neg'];
    if (fee.state === 'pickup') return [t('senders.fee_pickup', 'Paid by the sender at pickup'), money(fee.amount), ''];
    return [t('senders.fee_counter', 'Paid by the sender at the hub'), money(fee.amount), ''];
  };
  const parcels = (n) => (n > 1 ? t('senders.parcels_sent', { count: n, defaultValue: '{{count}} parcels sent' }) : t('senders.first_parcel', 'first parcel'));

  return (
    <section className="mpy-card spb" aria-labelledby="spb-title">
      <header className="spb-head">
        <h2 id="spb-title">{t('senders.part_title', 'Senders · people who aren’t merchants')}</h2>
        <p>{t('senders.part_total', { amount: money(s.total), count: s.senders, defaultValue: '{{amount}} to {{count}} senders' })} · {t('senders.part_how', 'paid back at a hub or by bank transfer')}</p>
      </header>
      <div className="mpy-scroll">
        <table className="mpy-table spb-table">
          <thead>
            <tr>
              <th>{t('senders.col_sender', 'Sender')}</th>
              <th>{t('payouts.col.order', 'Order')}</th>
              <th className="num">{t('senders.col_item', 'Item price')}</th>
              <th>{t('senders.col_fee', 'Fee')}</th>
              <th className="num">{t('senders.col_pay_back', 'To pay back')}</th>
              <th>{t('payouts.col.status', 'Status')}</th>
              <th aria-label={t('senders.pay_back', 'Pay back')} />
            </tr>
          </thead>
          <tbody>
            {shown.map(r => {
              const [feeMain, feeSub, feeTone] = feeText(r.fee);
              const ready = r.status === 'ready';
              return (
                <tr key={r.order_id}>
                  <td className="spb-c-sender">
                    <b className="spb-name">{r.sender.name || r.sender.phone || '—'}</b>
                    <div className="mpy-muted"><bdi dir="ltr">{r.sender.phone || ''}</bdi>{r.sender.phone ? ' · ' : ''}{parcels(r.sender.orders)}</div>
                  </td>
                  <td className="spb-order spb-c-order">{r.order_number}<div className="mpy-muted">{delivered(r.delivered_at)}</div></td>
                  <td className="num spb-c-item" data-label={t('senders.col_item', 'Item price')}>{money(r.item_price)}</td>
                  <td className="spb-c-fee">{feeMain}<div className={feeTone === 'neg' ? 'spb-neg' : 'mpy-muted'}>{feeSub}</div></td>
                  <td className="num spb-c-back" data-label={t('senders.col_pay_back', 'To pay back')}><b>{money(r.to_pay_back)}</b></td>
                  <td className="spb-c-status"><span className={`mpy-status ${ready ? 'ready' : 'owes'}`}>{ready ? t('payouts.status.ready', 'Ready') : t('senders.with_driver', 'With the driver')}</span></td>
                  <td className="spb-act spb-c-act">
                    {isAdmin && ready && (
                      <button type="button" className="mpy-btn spb-pay" onClick={() => setOpen(r)}>{t('senders.pay_back', 'Pay back')}</button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > FIRST_ROWS && (
        <div className="mpy-more">
          <span>{showAll ? '' : t('senders.more', { count: rows.length - FIRST_ROWS, defaultValue: '{{count}} more' })}</span>
          <button type="button" className="mpy-link" onClick={() => setShowAll(v => !v)}>{showAll ? t('payouts.show_less', 'Show less') : t('payouts.show_all', 'Show all')}</button>
        </div>
      )}
      <p className="spb-foot">{t('senders.part_note', 'Cash collected at the door for people who sent a parcel. Pay back in cash at a hub or by bank transfer; they get a receipt on WhatsApp. Anyone who sends often can be made a merchant.')}</p>
      {open && (
        <PayBackDialog t={t} row={open} money={money} company={company} showToast={showToast}
          onClose={(paid) => { setOpen(null); if (paid) onPaid(); }} />
      )}
    </section>
  );
}

/** Pay one sender back: what comes off, how it's paid, then the receipt on WhatsApp */
function PayBackDialog({ t, row, money, company, showToast, onClose }) {
  const [form, setForm] = useState({ method: 'cash', reference: '', hub: '' });
  const hubNeeded = useHubNeeded();
  const hubMissing = form.method === 'cash' && hubNeeded && !form.hub; // cash leaves a hub (release 2.1c, D93)
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(null);
  const close = () => { if (!saving) onClose(!!done); };
  const ref = useModalA11y(true, close, { closeOnEsc: !saving });
  const name = row.sender.name || row.sender.phone || '';
  const methodText = (m) => (m === 'cash' ? t('senders.method_cash', 'Cash at a hub') : t('senders.method_bank', 'Bank transfer'));

  const pay = async () => {
    setSaving(true);
    try {
      const r = await api.post('/cod/senders/payback', { order_ids: [row.order_id], method: form.method, reference: form.reference.trim() || undefined,
        ...(form.method === 'cash' && form.hub ? { warehouse_id: Number(form.hub) } : {}) });
      if (r?.success) setDone(r.data);
      else showToast(r?.message || t('senders.pay_failed', 'The pay back could not be recorded.'), 'error');
    } catch (err) {
      showToast(err?.response?.data?.message || err?.message || t('senders.pay_failed', 'The pay back could not be recorded.'), 'error');
    }
    setSaving(false);
  };

  const receipt = () => {
    if (!done) return;
    const text = t('senders.receipt_text', {
      name: done.sender?.name || name, amount: money(done.amount), orders: done.orders.map(o => o.order_number).join(', '),
      how: done.method === 'cash' ? t('senders.receipt_cash', 'in cash at our hub') : t('senders.receipt_bank', 'by bank transfer'),
      number: done.number, company: company || '',
      defaultValue: 'Hello {{name}}, we paid you back {{amount}} for your parcel {{orders}}, {{how}}. Receipt {{number}}. Thank you, {{company}}',
    });
    const phone = waDigits(done.sender?.phone || row.sender.phone);
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="mpy-overlay center" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div ref={ref} className="mpy-dialog" role="dialog" aria-modal="true" aria-labelledby="spb-dialog-title">
        <header><h2 id="spb-dialog-title">{done ? t('senders.paid_title', 'Paid back') : t('senders.pay_title', { name: iso(name), defaultValue: 'Pay back {{name}}' })}</h2>
          <button type="button" className="mpy-x" onClick={close} disabled={saving} aria-label={t('common.close', 'Close')}><Xmark width={18} height={18} /></button></header>
        {done ? (
          <>
            <p className="spb-done"><Check width={18} height={18} aria-hidden="true" />
              {t('senders.paid_line', { amount: money(done.amount), name: iso(done.sender?.name || name), defaultValue: '{{amount}} paid back to {{name}}' })}</p>
            <ul className="mpy-paylist">
              <li><span>{t('senders.receipt_no', 'Receipt')}</span><b>{done.number}</b></li>
              <li><span>{t('cod.merchants.method', 'Paid by')}</span><b>{[methodText(done.method), done.reference].filter(Boolean).join(' · ')}</b></li>
            </ul>
            <footer>
              <button type="button" className="mpy-btn" onClick={close}>{t('senders.done', 'Done')}</button>
              <button type="button" className="mpy-btn primary" onClick={receipt} data-modal-primary>{t('senders.send_receipt', 'Send the receipt on WhatsApp')}</button>
            </footer>
          </>
        ) : (
          <>
            <ul className="mpy-paylist">
              <li><span>{row.order_number} · {t('senders.col_item', 'Item price')}</span><b>{money(row.item_price)}</b></li>
              {row.cash < row.cod_amount - 0.004 && row.cash !== row.item_price && (
                <li><span>{t('senders.cash_taken', 'Cash taken at the door')}</span><b>{money(row.cash)}</b></li>
              )}
              {row.fee.from_cash > 0 && <li><span>{t('senders.fee_off', 'Delivery fee, taken from the cash')}</span><b>− {money(row.fee.from_cash)}</b></li>}
              <li className="total"><span>{t('senders.col_pay_back', 'To pay back')}</span><b>{money(row.to_pay_back)}</b></li>
            </ul>
            <div className="mpy-payform">
              <label>{t('senders.paid_back_by', 'Paid back by')}
                <select value={form.method} onChange={e => setForm(f => ({ ...f, method: e.target.value }))} disabled={saving}>
                  {METHODS.map(m => <option key={m} value={m}>{methodText(m)}</option>)}
                </select>
              </label>
              <label>{t('cod.merchants.reference', 'Reference, optional')}
                <input value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} maxLength={100} disabled={saving} />
              </label>
              {form.method === 'cash' && <HubPick t={t} value={form.hub} onChange={v => setForm(f => ({ ...f, hub: v }))} disabled={saving} />}
            </div>
            <p className="mpy-note">{form.method === 'cash'
              ? t('senders.note_cash', 'This records it and takes the cash out of the cash box. Hand the cash to the sender yourself.')
              : t('senders.note_bank', 'This records it; it doesn’t send money. Make the transfer yourself.')}</p>
            <footer>
              <button type="button" className="mpy-btn" onClick={close} disabled={saving}>{t('cod.cancel', 'Cancel')}</button>
              <button type="button" className="mpy-btn primary" onClick={pay} disabled={saving || hubMissing} data-modal-primary>
                <Check width={15} height={15} /> {t('senders.record', { amount: money(row.to_pay_back), defaultValue: 'Pay back {{amount}}' })}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
