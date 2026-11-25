/**
 * The bar for selected orders, shared by Orders and Dispatch: assign a driver or a pickup driver
 * (with the day), change the status, print labels, a driver's run sheet, WhatsApp to the customers.
 * One request per action for the whole selection (POST /orders/bulk-assign, /bulk-pickup-assign,
 * /bulk-status, /orders/labels); the orders the server leaves out stay selected and are listed with
 * the reason.
 * Change status is next step only (docs/status-next-2026-11/RULES.md): it lists the statuses every selected order can
 * move to now (GET /orders/meta/status-transitions), says so when the selection is at different steps, and the server
 * refuses the rest one by one ("It is Picked Up: next step is Out for Delivery").
 * Delivered orders, admins (Nov 23 2026): Change status offers Back to Out for delivery / Picked up and Assign driver moves the
 * deliveries to another driver, each after a reason (CorrectDelivery.jsx; POST /orders/bulk-undo-delivery, /bulk-delivered-driver).
 * Props: selectedIds (Set), setSelectedIds, orders (the loaded ones: the run sheet starts on their
 * driver and day), drivers, onChanged() after a change, showToast(message, type), isAdmin.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { User, Package, Printer, Notes, ShareAndroid, Xmark } from 'iconoir-react';
import api from '../../lib/api';
import useStatusTransitions from '../../hooks/useStatusTransitions';
import { classifyDriver } from '../../lib/driverAvailability';
import { useConfirm } from '../ConfirmDialog';
import FailureReasonModal from '../FailureReasonModal';
import WarehousePicker, { useWarehouses, reloadWarehouses } from '../warehouses/WarehousePicker';
import { companyDay, dayLabel } from '../assign/DayField';
import RunSheetDialog from '../run-sheet/RunSheetDialog';
import { useLabelPrint } from './LabelPrintDialog';
import BulkWhatsApp from '../whatsapp/BulkWhatsApp';
import DriverPickerModal from './DriverPickerModal';
import { licenceErrorText } from './assignWindow';
import { CorrectDeliveryDialog, BACK_STEPS as AFTER_STEPS, DELIVERED_STATUSES, lockText } from './CorrectDelivery';

// Statuses a selection can be moved to together (Assigned is "Assign driver"); each order only to its next steps
export const BULK_STATUSES = ['confirmed', 'picked_up', 'in_transit', 'out_for_delivery', 'delivered', 'failed', 'returned', 'cancelled'];
const BULK_BTN = { display:'flex', alignItems:'center', gap:6, padding:'8px 12px', borderRadius:9, border:'none',
  background:'#fff', color:'#0f172a', fontWeight:700, fontSize:13, cursor:'pointer', fontFamily:'inherit' };
// stickyTop: where the bar stops while the page scrolls (the Orders page passes the top bar's height plus a gap)
export default function BulkOrderBar({ selectedIds, setSelectedIds, orders = [], drivers = [], onChanged, showToast, isAdmin = false, stickyTop = 8, extraActions = null }) {
  const { t, i18n } = useTranslation();
  const { confirm, confirmDialog } = useConfirm();
  const { openLabelPrint, labelPrintDialog } = useLabelPrint();
  const warehouses = useWarehouses();
  const hasWarehouses = (warehouses || []).length > 0;
  const { nextFor } = useStatusTransitions();
  const [busy, setBusy] = useState(false);
  const [picker, setPicker] = useState(null);       // { pickup } while the driver picker is open
  const [pickDay, setPickDay] = useState(() => companyDay(0));
  const [assigningId, setAssigningId] = useState(null);
  const [whPick, setWhPick] = useState(false);      // In Transit: which warehouse
  const [failOpen, setFailOpen] = useState(false);  // Failed: one reason for all
  const [result, setResult] = useState(null);       // { label, updated, skipped, target }
  const [runSheet, setRunSheet] = useState(null);   // { driverId, day, kind }
  const [waOpen, setWaOpen] = useState(false);
  const [fix, setFix] = useState(null);           // a delivered selection: { mode: 'driver', driver } | { mode: 'back', status }
  const count = selectedIds.size;

  /* Change status: only what every selected order can move to next. In Transit for orders already in transit moves
     them to another warehouse. Orders not loaded here (selected on another page, or a row without its status) are
     left to the server, which refuses each move that isn't a next step. */
  const picked = orders.filter(o => o && o.status && selectedIds.has(o.id));
  const steps = [...new Set(picked.map(o => o.status))];
  const mixed = steps.length > 1;
  // Every selected order delivered, and an admin: corrections instead of the next steps (they have none)
  const allDelivered = isAdmin && count > 0 && picked.length === count && picked.every(o => DELIVERED_STATUSES.includes(o.status));
  const canMove = (o, st) => {
    if (st === o.status) return st === 'in_transit' && hasWarehouses;
    const next = nextFor(o);
    return next === null ? true : next.includes(st);
  };
  const statusOptions = allDelivered ? AFTER_STEPS : BULK_STATUSES.filter(st => picked.every(o => canMove(o, st)));
  const noCommonStep = picked.length > 0 && statusOptions.length === 0;
  const statusHint = allDelivered ? '' : mixed ? t('orders.bulk.mixed_hint', 'Pick orders at the same step to change them together')
    : noCommonStep ? t('orders.bulk.no_common_step', 'No status fits all the selected orders') : '';

  useEffect(() => { if (picker) setPickDay(companyDay(0)); }, [!!picker]);

  const runBulkAction = async (path, body, label, { errorText } = {}) => {
    if (!selectedIds.size) return null;
    setBusy(true);
    try {
      const res = await api.post(path, { ids: [...selectedIds], ...body });
      if (!res?.success) { showToast(errorText?.(res) || res?.message || t('orders.bulk.failed', 'The change didn’t go through. Try again.'), 'error'); return null; }
      onChanged?.();
      const skipped = (res.results || []).filter(r => !r.ok);
      setSelectedIds(new Set(skipped.map(r => r.id)));
      if (skipped.length) setResult({ label, updated: res.updated, skipped, target: body.status || null });
      else showToast(t('orders.bulk.done', '{{count}} orders updated', { count: res.updated }));
      return res;
    } catch {
      showToast(t('orders.toast.status_network_error'), 'error');
      return null;
    } finally { setBusy(false); }
  };

  /* Assign the selection to a driver (delivery or pickup), with the day */
  const pickDriver = async (driverId) => {
    if (!picker) return;
    if (allDelivered && !picker.pickup) {
      const d = drivers.find(x => x.id === driverId);
      if (d) { setPicker(null); setFix({ mode: 'driver', driver: d }); }
      return;
    }
    const pickupMode = !!picker.pickup;
    const driver = drivers.find(d => d.id === driverId);
    const state = driver ? classifyDriver(driver, t).state : null;
    if (driver && driver.status === 'busy' && !(await confirm({ message: t('orderDetail.busy_driver_warning', 'This driver is currently busy. Are you sure you want to assign them?'), tone: 'primary' }))) return;
    // Offline / on break: the dispatcher decides (the driver gets the orders when they open the app)
    if (state === 'offline' && !(await confirm({
      message: t('orders.driver_picker.offline_confirm', '{{name}} is offline: the driver app is not open. They get the order as soon as they open the app. Assign anyway?', { name: driver.full_name }),
      confirmLabel: t('orders.driver_picker.assign_anyway', 'Assign anyway'), tone: 'primary',
    }))) return;
    if (state === 'on_break' && !(await confirm({
      message: t('orders.driver_picker.break_confirm', '{{name}} is on a break and not taking orders right now. Assign anyway?', { name: driver.full_name }),
      confirmLabel: t('orders.driver_picker.assign_anyway', 'Assign anyway'), tone: 'primary',
    }))) return;
    const day = pickDay || companyDay(0);
    const onDay = dayLabel(day, t, i18n.language);
    const dayError = (res) => (res?.code === 'BAD_DATE' ? t('assignDay.bad_date', 'Choose a day within a year from today') : licenceErrorText(t, res));
    setAssigningId(driverId);
    const res = pickupMode
      ? await runBulkAction('/orders/bulk-pickup-assign', { driver_id: driverId || null, ...(driverId ? { pickup_date: day } : {}) },
          driver ? `${t('orders.bulk.pickup_by', 'Pickup by {{name}}', { name: driver.full_name })} · ${onDay}` : t('orders.bulk.pickup_cleared', 'No pickup driver'),
          { errorText: dayError })
      : await runBulkAction('/orders/bulk-assign', { driver_id: driverId, delivery_date: day },
          `${t('orders.bulk.assigned_to', 'Assign to {{name}}', { name: driver?.full_name || '' })} · ${onDay}`,
          { errorText: dayError });
    setAssigningId(null);
    if (res) setPicker(null);
  };

  const changeStatus = async (status) => {
    if (!status || !selectedIds.size || busy) return;
    if (allDelivered && AFTER_STEPS.includes(status)) { setFix({ mode: 'back', status }); return; }
    if (status === 'failed') { setFailOpen(true); return; }
    if (status === 'in_transit' && hasWarehouses) { setWhPick(true); return; }
    const label = t(`orders.status.${status}`);
    const ok = await confirm({
      title: t('orders.bulk.confirm_title', 'Change {{count}} orders to {{status}}?', { count, status: label }),
      message: status === 'delivered'
        ? t('orders.bulk.confirm_delivered', 'Cash on delivery counts as collected by each order’s driver, and customers get their usual message. Orders that can’t be delivered yet are skipped and listed.')
        : status === 'cancelled'
          ? t('orders.bulk.confirm_cancelled', 'Unpaid invoices of these orders are voided and their drivers are freed. Orders that can’t be cancelled are skipped and listed.')
          : t('orders.bulk.confirm_message', 'Orders that can’t move to this status are skipped and listed. Customers get their usual message.'),
      confirmLabel: t('orders.bulk.confirm_button', 'Change {{count}} orders', { count }),
      tone: status === 'cancelled' ? 'danger' : 'primary',
    });
    if (ok) await runBulkAction('/orders/bulk-status', { status }, label);
  };

  // Why an order was left out, in the user's language where the server says which case it was
  const skipReason = (r, target) => {
    const from = r.from ? t(`orders.status.${r.from}`) : '';
    // Next step only: the step it has to take first, or nothing at all for a finished order
    if (r.code === 'INVALID_TRANSITION' && from && r.next) return t('orders.bulk.skip_next', 'It is {{from}}: next step is {{next}}', { from, next: t(`orders.status.${r.next}`) });
    if (r.code === 'INVALID_TRANSITION' && from && Array.isArray(r.allowed) && !r.allowed.length) return t('orders.bulk.skip_final', 'It is {{from}}: its status can’t change any more', { from });
    if (r.code === 'INVALID_TRANSITION' && from && target) return t('orders.bulk.skip_transition', 'It is {{from}}: it can’t move to {{to}}', { from, to: t(`orders.status.${target}`) });
    if (r.code === 'SAME_STATUS' && from) return t('orders.bulk.skip_same', 'It is {{from}} already', { from });
    if (r.code === 'ORDER_CHANGED') return t('orders.bulk.skip_changed', 'The order changed meanwhile. Reload and try again.');
    if (r.code === 'ORDER_CLOSED' && from) return t('orders.bulk.skip_closed', 'It is {{from}}: a finished order can’t get a driver', { from });
    if (r.code === 'WAREHOUSE_REQUIRED') return t('warehouses.required', 'Choose the warehouse the order is in');
    if (r.code === 'WAREHOUSE_NOT_FOUND') return t('warehouses.not_found', 'That warehouse is no longer available. Choose another one.');
    const fixed = lockText(t, r);
    if (fixed) return fixed;
    return r.message || t('orders.bulk.skip_unknown', 'Couldn’t be changed');
  };

  // Print labels: the format window first (4x6, 4x4, A6, A5, A4 sheets; owner Nov 13 2026), then print or download
  const printLabels = () => {
    if (!selectedIds.size) return;
    const ids = [...selectedIds];
    const sel = orders.filter(o => selectedIds.has(o.id));
    const labelCount = sel.length === ids.length ? sel.reduce((n, o) => n + Math.max(1, Number(o.total_packages) || 0), 0) : undefined;
    openLabelPrint(ids, { labelCount, onDone: () => { showToast(t('orders.toast.labels_ready', 'Labels ready for {{count}} orders', { count: ids.length })); setSelectedIds(new Set()); } });
  };

  /* Run sheet for the selection: its driver and day when the selected orders share them */
  const openRunSheet = () => {
    const picked = orders.filter(o => selectedIds.has(o.id));
    const one = (key) => { const v = [...new Set(picked.map(o => o[key] ?? null))]; return v.length === 1 ? v[0] : null; };
    const pickups = picked.length > 0 && picked.every(o => o.status === 'pickup_assigned');
    const driverId = pickups ? one('pickup_driver_id') : one('driver_id');
    const day = String((pickups ? one('pickup_date') : one('delivery_date')) || '').slice(0, 10);
    setRunSheet({ driverId: driverId || null, day: day || companyDay(0), kind: pickups ? 'pickup' : 'delivery' });
  };

  return (
    <>
      {count > 0 && (
        <div role="region" aria-label={t('orders.bulk.region', 'Selected orders')}
          style={{ position:'sticky', top:stickyTop, zIndex:30, display:'flex', alignItems:'center', gap:10, flexWrap:'wrap',
            padding:'10px 14px', marginBottom:12, borderRadius:14, background:'#0f172a', color:'#fff',
            boxShadow:'0 10px 28px rgba(15,23,42,0.22)' }}>
          <strong style={{ fontSize:14 }}>{t('orders.bulk.selected', '{{count}} selected', { count })}</strong>
          {busy && <span role="status" style={{ fontSize:13, opacity:0.85 }}>{t('orders.bulk.working', 'Updating…')}</span>}
          <span style={{ flex:1 }} />
          {/* A page's own actions for the selection (the Orders page's Close, Nov 19 2026) */}
          {typeof extraActions === 'function' ? extraActions({ busy, BULK_BTN }) : extraActions}
          <button type="button" disabled={busy} onClick={() => setPicker({ pickup: false })} style={BULK_BTN}>
            <User width={15} height={15} /> {t('orders.bulk.assign_driver', 'Assign driver')}
          </button>
          <button type="button" disabled={busy} onClick={() => setPicker({ pickup: true })} style={BULK_BTN}
            title={t('orders.bulk.assign_pickup_hint', 'This driver collects the orders from the merchant; the delivery driver gets them after the pickup')}>
            <Package width={15} height={15} /> {t('orders.bulk.assign_pickup', 'Assign pickup driver')}
          </button>
          <select value="" disabled={busy || noCommonStep} onChange={e => changeStatus(e.target.value)}
            aria-label={t('orders.bulk.change_status', 'Change status')} aria-describedby={statusHint ? 'bulk-status-hint' : undefined}
            style={{ ...BULK_BTN, paddingInlineEnd:10, ...(noCommonStep ? { opacity:0.55, cursor:'not-allowed' } : {}) }}>
            <option value="">{t('orders.bulk.change_status', 'Change status')}</option>
            {statusOptions.map(st => (
              <option key={st} value={st}>
                {allDelivered ? t('afterDelivery.back_to', { status: t(`orders.status.${st}`), defaultValue: 'Back to {{status}}' })
                  : picked.length > 0 && st === 'in_transit' && picked.every(o => o.status === 'in_transit')
                  ? t('warehouses.move', 'Move to another warehouse') : t(`orders.status.${st}`)}
              </option>
            ))}
          </select>
          {statusHint && (
            <span id="bulk-status-hint" style={{ fontSize:12.5, color:'rgba(255,255,255,0.7)', flexBasis:'100%', order:99 }}>
              {statusHint}
            </span>
          )}
          <button type="button" onClick={printLabels} disabled={busy} style={BULK_BTN}
            title={t('orders.actions.print_labels_title', 'Print shipping labels for selected orders')}>
            <Printer width={15} height={15} /> {t('orders.bulk.print_labels', 'Print labels')}
          </button>
          <button type="button" onClick={openRunSheet} disabled={busy} style={BULK_BTN}
            title={t('runSheet.hint_days', 'Print a driver’s orders for the days you choose, to take on paper')}>
            <Notes width={15} height={15} /> {t('runSheet.button', 'Run sheet')}
          </button>
          <button type="button" onClick={() => setWaOpen(true)} disabled={busy} style={BULK_BTN}
            title={t('bulkWa.hint', 'Send a WhatsApp message to the customers of the selected orders')}>
            <ShareAndroid width={15} height={15} /> {t('bulkWa.button', 'WhatsApp')}
          </button>
          <button type="button" onClick={() => setSelectedIds(new Set())} disabled={busy}
            style={{ ...BULK_BTN, background:'transparent', color:'#fff', border:'1px solid rgba(255,255,255,0.3)' }}>
            <Xmark width={14} height={14} /> {t('orders.bulk.clear', 'Clear')}
          </button>
        </div>
      )}

      {/* orders: the selected ones the page has loaded, so the assign window shows their pins and distances */}
      <DriverPickerModal open={!!picker} onClose={() => setPicker(null)} drivers={drivers} orders={picked}
        pickup={!!picker?.pickup} count={count} showNoPickup={!!picker?.pickup}
        day={pickDay} onDayChange={allDelivered && !picker?.pickup ? undefined : setPickDay} onPick={pickDriver} assigningId={assigningId} busy={busy} />

      {/* Delivered orders (admins): why, then the correction for each; the ones that can't change are listed */}
      {fix && (
        <CorrectDeliveryDialog mode={fix.mode} count={count} number={picked[0]?.order_number || ''} driver={fix.driver} status={fix.status}
          money={(v) => String(v)} busy={busy} onClose={() => { if (!busy) setFix(null); }}
          onConfirm={async ({ reason, status }) => {
            const f = fix;
            const res = f.mode === 'driver'
              ? await runBulkAction('/orders/bulk-delivered-driver', { driver_id: f.driver.id, reason }, t('afterDelivery.bulk_driver_label', { name: f.driver.full_name, defaultValue: 'Moved to {{name}}' }))
              : await runBulkAction('/orders/bulk-undo-delivery', { status: status || f.status, reason }, t('afterDelivery.back_to', { status: t(`orders.status.${status || f.status}`), defaultValue: 'Back to {{status}}' }));
            if (res) setFix(null);
          }} />
      )}

      {/* In Transit: which warehouse the selection is in */}
      <WarehousePicker
        open={whPick}
        count={count}
        isAdmin={isAdmin}
        busy={busy}
        onClose={() => setWhPick(false)}
        onPick={async (w) => {
          setWhPick(false);
          await runBulkAction('/orders/bulk-status', { status: 'in_transit', warehouse_id: w.id }, t('orders.status.in_transit'));
          reloadWarehouses();
        }}
      />

      {/* The selection marked failed: one reason for all of them */}
      <FailureReasonModal
        open={failOpen}
        title={t('orders.bulk.fail_title', 'Mark {{count}} orders as failed?', { count })}
        subtitle={t('orders.bulk.fail_sub', 'The same reason goes on each order.')}
        onClose={() => setFailOpen(false)}
        onConfirm={(reason) => {
          setFailOpen(false);
          if (reason) runBulkAction('/orders/bulk-status', { status: 'failed', failure_reason: reason }, t('orders.status.failed'));
        }}
      />

      {/* What the last bulk action left out, and why */}
      {result && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.45)', zIndex:10000, display:'flex', alignItems:'center', justifyContent:'center', padding:20 }}
          onClick={() => setResult(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="bulk-result-title" onClick={e => e.stopPropagation()}
            onKeyDown={e => { if (e.key === 'Escape') setResult(null); }}
            style={{ background:'#fff', borderRadius:18, width:480, maxWidth:'96vw', maxHeight:'80vh', display:'flex', flexDirection:'column', boxShadow:'0 24px 70px rgba(0,0,0,0.22)' }}>
            <div style={{ padding:'20px 22px 12px', borderBottom:'1px solid #f1f5f9' }}>
              <h3 id="bulk-result-title" style={{ margin:0, fontSize:17, fontWeight:800, color:'#1e293b' }}>
                {t('orders.bulk.result_title', '{{updated}} changed, {{skipped}} left as they were', { updated: result.updated, skipped: result.skipped.length })}
              </h3>
              <p style={{ margin:'4px 0 0', fontSize:13, color:'#64748b' }}>{result.label}</p>
            </div>
            <ul style={{ listStyle:'none', margin:0, padding:'8px 22px', overflowY:'auto' }}>
              {result.skipped.map(r => (
                <li key={r.id} style={{ padding:'9px 0', borderBottom:'1px solid #f8fafc', fontSize:13.5 }}>
                  <strong dir="ltr">{r.order_number || `#${r.id}`}</strong>
                  <span style={{ color:'#64748b' }}> · {skipReason(r, result.target)}</span>
                </li>
              ))}
            </ul>
            <div style={{ padding:'12px 22px 18px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, borderTop:'1px solid #f1f5f9' }}>
              <span style={{ fontSize:12.5, color:'#64748b' }}>{t('orders.bulk.result_kept', 'They stay selected, so you can deal with them next.')}</span>
              <button type="button" autoFocus onClick={() => setResult(null)}
                style={{ padding:'9px 18px', borderRadius:10, border:'none', background:'#f97316', color:'#fff', fontWeight:700, cursor:'pointer' }}>
                {t('common.ok', 'OK')}
              </button>
            </div>
          </div>
        </div>
      )}

      {runSheet && (
        <RunSheetDialog open drivers={drivers.length ? drivers : null} initialDriverId={runSheet.driverId} initialDay={runSheet.day}
          initialKind={runSheet.kind} onClose={() => setRunSheet(null)} />
      )}
      {waOpen && <BulkWhatsApp open ids={[...selectedIds]} onClose={() => setWaOpen(false)} />}
      {labelPrintDialog}
      {confirmDialog}
    </>
  );
}
