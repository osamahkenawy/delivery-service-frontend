/**
 * CorrectDelivery: an admin corrects a delivered order (owner, Nov 23 2026: change the driver of an order already delivered,
 * and take it back to an earlier step). The server (lib/delivered-change.js) moves or undoes the money, and takes it out of
 * Zoho Books or QuickBooks too (lib/integrations/books-fix.js); it refuses when the money has moved on. This shows what will
 * happen, asks why (it goes on the timeline), and says why a correction is closed.
 *  - useCorrectDelivery({ order, drivers, money, showToast, onChanged, enabled }): one per order panel. GET
 *    /orders/:id/after-delivery; openDriver() (the driver picker, then the confirm), openBack(); ui: the picker and the dialog.
 *  - CorrectDeliveryCard({ fix }): the panel's "Correct this delivery" with Change driver and Back to an earlier step. The
 *    Driver card's own Change driver (owner, Nov 23: "add edit here") uses the same fix.openDriver.
 *  - CorrectDeliveryDialog: the confirm with the reason, for one order or a selection (BulkOrderBar.jsx sends
 *    POST /orders/bulk-delivered-driver and /bulk-undo-delivery).
 *  - lockText(t, { code, data }): why a correction can't be made, in the user's language.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { User, Undo, WarningTriangle } from 'iconoir-react';
import api from '../../lib/api';
import useModalA11y from '../../hooks/useModalA11y';
import DriverPickerModal from './DriverPickerModal';
import './CorrectDelivery.css';

export const BACK_STEPS = ['out_for_delivery', 'picked_up'];
export const DELIVERED_STATUSES = ['delivered', 'completed'];
const LOCKS = {
  NOT_DELIVERED: 'Only a delivered order can be corrected here',
  CLOSED: 'The order is Closed, so its delivery can’t change',
  MULTI_STOP: 'A multi stop order can’t be corrected here',
  RETURN_ORDER: 'A return’s pickup order can’t be corrected here',
  CASH_HANDED_IN: 'The driver handed this order’s cash in already, so its delivery can’t change',
  PAY_CLOSED: 'The driver’s pay for it is in closing {{number}}. Undo that closing first',
  BOOKS_START: 'Its cash is in the accounting app’s start, so its delivery can’t be undone here',
  PAID_OUT: 'It is in a shipper payout, so its delivery can’t be undone',
  FEE_AT_DOOR: 'Its delivery fee was paid at the door with the cash, so its delivery can’t be undone',
  PAID_TO_SHIPPER: 'It is marked paid to the shipper, so its delivery can’t be undone',
  SAME_DRIVER: 'It is with this driver already',
  ORDER_CHANGED: 'The order changed meanwhile. Reload and try again.',
  REASON_REQUIRED: 'Write why, for the timeline',
};
/** Why a correction can't be made ({ code, data, message }), in the user's language; null for another answer */
export function lockText(t, l) {
  if (!l?.code || !LOCKS[l.code]) return null;
  return t(`afterDelivery.lock.${l.code}`, { number: l.data?.number || '', defaultValue: LOCKS[l.code] });
}

/** The confirm with the reason. mode 'driver' (driver: { id, full_name }) or 'back' (steps to choose from, or status chosen) */
export function CorrectDeliveryDialog({ mode, count = 1, number = '', view = null, driver = null, status = null, money, busy = false, error = '', onClose, onConfirm }) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const [step, setStep] = useState(status || BACK_STEPS[0]);
  const [tried, setTried] = useState(false);
  const ref = useModalA11y(true, () => !busy && onClose(), { closeOnEsc: !busy });
  const short = reason.trim().length < 3;
  const many = count > 1;
  const from = view?.driver?.name || '';
  const lines = [];
  if (mode === 'driver') {
    if (many) lines.push(t('afterDelivery.bulk_driver_body', { name: driver?.full_name || '', defaultValue: 'Each order’s pay moves to {{name}} by their own rate, and its cash, if not handed in, moves to their cash. Orders that can’t change are skipped and listed.' }));
    else {
      lines.push(view?.pay > 0
        ? t('afterDelivery.driver_pay', { from, to: driver?.full_name || '', amount: money(view.pay), defaultValue: '{{from}}’s pay for it ({{amount}}) comes off. {{to}} is paid by their own rate.' })
        : t('afterDelivery.driver_pay_new', { to: driver?.full_name || '', defaultValue: '{{to}} is paid for it by their own rate.' }));
      if (view?.cash > 0) lines.push(t('afterDelivery.driver_cash', { from, to: driver?.full_name || '', amount: money(view.cash), defaultValue: 'The cash {{amount}} moves from {{from}}’s cash to {{to}}’s.' }));
    }
  } else if (many) {
    lines.push(t('afterDelivery.bulk_back_body', 'Each delivery is undone: its cash comes off the driver’s cash and the driver’s pay for it is taken off until it is delivered again. Orders that can’t change are skipped and listed.'));
  } else {
    if (view?.cash > 0) lines.push(t('afterDelivery.back_cash', { driver: from, amount: money(view.cash), defaultValue: 'The cash {{amount}} comes off {{driver}}’s cash.' }));
    if (view?.pay > 0) lines.push(t('afterDelivery.back_pay', { driver: from, amount: money(view.pay), defaultValue: '{{driver}}’s pay for it ({{amount}}) is taken off until it is delivered again.' }));
  }
  if (mode === 'back') lines.push(t('afterDelivery.back_note', 'The customer gets no message.'));
  lines.push(t('afterDelivery.log_note', 'The timeline keeps the change and the reason.'));

  const title = mode === 'driver'
    ? (many ? t('afterDelivery.bulk_driver_title', { count, name: driver?.full_name || '', defaultValue: 'Move {{count}} deliveries to {{name}}?' })
      : t('afterDelivery.driver_title', { name: driver?.full_name || '', defaultValue: 'Move this delivery to {{name}}?' }))
    : (many ? t('afterDelivery.bulk_back_title', { count, status: t(`orders.status.${step}`), defaultValue: 'Take {{count}} orders back to {{status}}?' })
      : t('afterDelivery.back_title', { number, defaultValue: 'Take {{number}} back from Delivered?' }));
  const submit = () => { setTried(true); if (!short && !busy) onConfirm({ reason: reason.trim(), status: step }); };

  return (
    <div className="cdl-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={ref} className="cdl-dialog" role="dialog" aria-modal="true" aria-labelledby="cdl-title">
        <h2 id="cdl-title">{title}</h2>
        {mode === 'back' && !many && (
          <fieldset className="cdl-steps">
            <legend>{t('afterDelivery.back_to_label', 'Back to')}</legend>
            {BACK_STEPS.map(s => (
              <label key={s} className={step === s ? 'on' : ''}>
                <input type="radio" name="cdl-step" value={s} checked={step === s} onChange={() => setStep(s)} disabled={busy} />
                <span><b>{t(`orders.status.${s}`)}</b><small>{t(`afterDelivery.step_hint.${s}`, s === 'out_for_delivery' ? 'The driver has it and delivers it again.' : 'It waits with you to go out again.')}</small></span>
              </label>
            ))}
          </fieldset>
        )}
        <ul className="cdl-lines">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        <label className="cdl-reason">{t('afterDelivery.reason', 'Why?')}
          <textarea rows={2} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} disabled={busy} data-autofocus
            placeholder={t('afterDelivery.reason_hint', 'For example: the wrong driver marked it delivered')} aria-invalid={tried && short} />
        </label>
        {tried && short && <p className="cdl-error" role="alert">{t('afterDelivery.lock.REASON_REQUIRED', LOCKS.REASON_REQUIRED)}</p>}
        {error && <p className="cdl-error" role="alert"><WarningTriangle width={14} height={14} aria-hidden="true" /> {error}</p>}
        <footer>
          <button type="button" className="cdl-btn" onClick={onClose} disabled={busy}>{t('common.cancel', 'Cancel')}</button>
          <button type="button" className="cdl-btn primary" onClick={submit} disabled={busy} data-modal-primary>
            {busy ? t('orderDetail.saving', 'Saving…')
              : mode === 'driver' ? t('afterDelivery.confirm_driver', { name: driver?.full_name || '', defaultValue: 'Move to {{name}}' })
                : t('afterDelivery.confirm_back', 'Take it back')}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** One order panel's corrections: what the server says (view, locks), the openers, and the picker and dialog to render once */
export function useCorrectDelivery({ order, drivers = [], money, showToast, onChanged, enabled = false }) {
  const { t } = useTranslation();
  const [view, setView] = useState(null);
  const [picking, setPicking] = useState(false);
  const [dialog, setDialog] = useState(null); // { mode, driver? }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const oid = order?.id;
  useEffect(() => {
    setView(null);
    if (!enabled || !oid) return undefined;
    let gone = false;
    api.get(`/orders/${oid}/after-delivery`).then(r => { if (!gone) setView(r?.success ? r.data : null); }).catch(() => {});
    return () => { gone = true; };
  }, [enabled, oid, order?.status, order?.driver_id, order?.cod_collected]); // eslint-disable-line react-hooks/exhaustive-deps

  const on = enabled && !!view;
  const driverLock = !on || view.change_driver?.can ? null : (lockText(t, view.change_driver?.lock) || view.change_driver?.lock?.message || '');
  const backLock = !on || view.go_back?.can ? null : (lockText(t, view.go_back?.lock) || view.go_back?.lock?.message || '');
  const close = () => { if (!busy) { setDialog(null); setError(''); } };
  const send = async ({ reason, status }) => {
    setBusy(true); setError('');
    try {
      const r = dialog.mode === 'driver'
        ? await api.post(`/orders/${oid}/delivered-driver`, { driver_id: dialog.driver.id, reason })
        : await api.post(`/orders/${oid}/undo-delivery`, { status, reason });
      if (r?.success) {
        showToast(dialog.mode === 'driver'
          ? t('afterDelivery.done_driver', { number: order.order_number, name: dialog.driver.full_name, defaultValue: '{{number}} moved to {{name}}' })
          : t('afterDelivery.done_back', { number: order.order_number, status: t(`orders.status.${status}`), defaultValue: '{{number}} is {{status}} again' }));
        setDialog(null); onChanged?.();
      } else setError(lockText(t, r) || r?.message || t('orders.bulk.failed', 'The change didn’t go through. Try again.'));
    } catch { setError(t('orders.toast.network_error', 'Network error')); }
    setBusy(false);
  };
  const ui = on ? (
    <>
      <DriverPickerModal open={picking} onClose={() => setPicking(false)} drivers={drivers.filter(d => Number(d.id) !== Number(view.driver?.id))}
        count={1} onPick={(id) => { const d = drivers.find(x => String(x.id) === String(id)); if (d) { setPicking(false); setDialog({ mode: 'driver', driver: d }); } }} />
      {dialog && (
        <CorrectDeliveryDialog mode={dialog.mode} number={order?.order_number || ''} view={view} driver={dialog.driver} money={money}
          busy={busy} error={error} onClose={close} onConfirm={send} />
      )}
    </>
  ) : null;
  return {
    view: on ? view : null, driverLock, backLock, ui,
    openDriver: () => { if (on && !driverLock) setPicking(true); },
    openBack: () => { if (on && !backLock) setDialog({ mode: 'back' }); },
  };
}

/** The order panel's "Correct this delivery" (admins, delivered orders); fix: useCorrectDelivery's answer */
export default function CorrectDeliveryCard({ fix }) {
  const { t } = useTranslation();
  if (!fix?.view) return null;
  const { driverLock, backLock } = fix;
  return (
    <section className="od-next cdl-card" aria-labelledby="cdl-card-title">
      <div className="od-next-head">
        <h2 id="cdl-card-title">{t('afterDelivery.title', 'Correct this delivery')}</h2>
        <span className="od-next-now">{t('afterDelivery.admins', 'Admins only')}</span>
      </div>
      <div className="od-next-row">
        <button type="button" className="od-next-alt" disabled={!!driverLock} onClick={fix.openDriver}>
          <User width={14} height={14} aria-hidden="true" /> {t('afterDelivery.change_driver', 'Change driver')}
        </button>
        <button type="button" className="od-next-alt" disabled={!!backLock} onClick={fix.openBack}>
          <Undo width={14} height={14} aria-hidden="true" /> {t('afterDelivery.go_back', 'Back to an earlier step')}
        </button>
      </div>
      {(driverLock || backLock) && (
        <p className="cdl-lock">{driverLock && backLock && driverLock === backLock ? driverLock
          : [driverLock && `${t('afterDelivery.change_driver', 'Change driver')}: ${driverLock}`, backLock && `${t('afterDelivery.go_back', 'Back to an earlier step')}: ${backLock}`].filter(Boolean).join(' · ')}</p>
      )}
      {!driverLock && !backLock && <p className="cdl-lock quiet">{t('afterDelivery.hint', 'A wrong driver, or marked delivered by mistake: the cash and the driver’s pay follow.')}</p>}
    </section>
  );
}
