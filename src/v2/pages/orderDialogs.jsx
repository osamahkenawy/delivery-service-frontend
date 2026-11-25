/*
 * Order action dialogs shared by the Orders list (ORD-1) and the order panel
 * (ORD-2). Each one shows the impact before acting (SPEC §4.3): there is no
 * Undo for assign or status changes until B3.
 */
import { useEffect, useState } from 'react';
import { BadgeCheck, CircleSlash, Info, UserCheck } from 'lucide-react';
import api from '../../lib/api';
import { Avatar, Button } from '../components/ui';
import { Dialog, useToast } from '../components/overlays';
import { ASSIGNABLE, CANCELLABLE, STEPS_TO_DELIVERED, shortName } from '../lib/orders';

/* ── Assign picker (DSP-2, simplified until Dispatch is rebuilt) ── */
export function AssignDialog({ open, orders, drivers, busyIds, onClose, onDone, t }) {
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(null);
  const [working, setWorking] = useState(false);
  const { showToast } = useToast();
  useEffect(() => { if (open) { setQ(''); setPick(null); setWorking(false); } }, [open]);
  const eligible = orders.filter((o) => ASSIGNABLE.includes(o.status));
  const shown = drivers.filter((d) => d.full_name.toLowerCase().includes(q.trim().toLowerCase()));
  const driver = drivers.find((d) => d.id === pick);

  const run = async () => {
    setWorking(true);
    let ok = 0; const failed = [];
    for (const o of eligible) {
      try {
        const res = await api.post('/dispatch/assign', { order_id: o.id, driver_id: pick });
        if (res?.success === false) failed.push(o.order_number); else ok += 1;
      } catch { failed.push(o.order_number); }
    }
    setWorking(false);
    onDone();
    if (ok) {
      const single = eligible.length === 1 ? eligible[0] : null;
      showToast({
        title: single
          ? t('v2.orders.assigned_one', '{{id}} assigned to {{driver}}', { id: single.order_number, driver: shortName(driver.full_name) })
          : t('v2.orders.assigned_many', '{{count}} orders assigned to {{driver}}', { count: ok, driver: shortName(driver.full_name) }),
        message: failed.length ? t('v2.orders.not_done', 'Not done: {{list}}', { list: failed.join(', ') }) : undefined,
        action: single ? { label: t('v2.orders.unassign', 'Unassign'), onClick: async () => {
          const r = await api.post('/dispatch/unassign', { order_id: single.id });
          showToast(r?.success === false
            ? { tone: 'error', title: r.message || t('v2.common.failed', 'That didn’t work') }
            : { title: t('v2.orders.unassigned', '{{id}} is back in To assign', { id: single.order_number }) });
          onDone();
        } } : undefined,
      });
    } else {
      showToast({ tone: 'error', title: t('v2.orders.assign_failed', 'Couldn’t assign'), message: failed.join(', ') });
    }
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose}
      title={eligible.length === 1
        ? t('v2.orders.assign_title_one', 'Assign {{id}}', { id: eligible[0].order_number })
        : t('v2.orders.assign_title_many', 'Assign {{count}} orders', { count: eligible.length })}
      description={eligible.length < orders.length
        ? t('v2.orders.assign_skip', '{{count}} selected orders are past the assign step and are left as they are.', { count: orders.length - eligible.length })
        : undefined}
      footer={(
        <>
          <Button onClick={onClose}>{t('v2.common.cancel', 'Cancel')}</Button>
          <Button variant="primary" icon={UserCheck} disabled={!pick || working || !eligible.length} onClick={run}>
            {driver ? t('v2.orders.assign_to', 'Assign to {{driver}}', { driver: shortName(driver.full_name) }) : t('v2.orders.assign', 'Assign')}
          </Button>
        </>
      )}>
      <input className="v2-input" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder={t('v2.orders.find_driver', 'Find a driver')} aria-label={t('v2.orders.find_driver', 'Find a driver')} />
      <div className="v2-assign__list" role="radiogroup" aria-label={t('v2.orders.drivers', 'Drivers')}>
        {shown.length === 0 && <p className="v2-assign__empty">{t('v2.orders.no_drivers', 'No drivers match.')}</p>}
        {shown.map((d) => {
          const busy = busyIds.has(d.id) || Number(d.orders_today) > 0;
          return (
            <button key={d.id} type="button" role="radio" aria-checked={pick === d.id}
              className={`v2-assign__row${pick === d.id ? ' is-picked' : ''}`} onClick={() => setPick(d.id)}>
              <Avatar name={d.full_name} />
              <span className="v2-assign__text">
                <span className="v2-assign__name">{d.full_name}</span>
                <span className="v2-assign__sub">{busy ? t('v2.home.fleet.has_jobs', 'Has jobs today') : t('v2.home.fleet.free', 'Free today')}</span>
              </span>
              {pick === d.id && <BadgeCheck className="v2-assign__check" aria-hidden="true" strokeWidth={2} />}
            </button>
          );
        })}
      </div>
      <p className="v2-impact"><Info aria-hidden="true" strokeWidth={2} />
        {t('v2.orders.assign_impact', 'The driver gets the job in the app. If recipient messages are on, recipients are told their order is on its way to a driver.')}
      </p>
    </Dialog>
  );
}

/* ── Mark delivered (completing jobs for drivers, SPEC §4.12) ── */
export function MarkDeliveredDialog({ open, orders, onClose, onDone, user, t }) {
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const { showToast } = useToast();
  useEffect(() => { if (open) { setNote(''); setWorking(false); } }, [open]);
  const eligible = orders.filter((o) => STEPS_TO_DELIVERED[o.status] && o.driver_id);
  const skipped = orders.length - eligible.length;
  const who = user?.full_name || user?.username || '';

  const run = async () => {
    setWorking(true);
    let ok = 0; const failed = [];
    for (const o of eligible) {
      try {
        let good = true;
        for (const step of STEPS_TO_DELIVERED[o.status]) {
          const last = step === 'delivered';
          const res = await api.patch(`/orders/${o.id}/status`, {
            status: step,
            note: last ? [t('v2.orders.completed_web', 'Completed from the web by {{name}}', { name: who }), note.trim()].filter(Boolean).join(' · ') : undefined,
          });
          if (res?.success === false) { good = false; failed.push(`${o.order_number}: ${res.message || ''}`); break; }
        }
        if (good) ok += 1;
      } catch { failed.push(o.order_number); }
    }
    setWorking(false);
    onDone();
    showToast(ok
      ? { title: t('v2.orders.delivered_done', '{{count}} marked delivered', { count: ok }), message: failed.length ? failed.join(' · ') : undefined }
      : { tone: 'error', title: t('v2.orders.delivered_failed', 'Couldn’t mark delivered'), message: failed.join(' · ') });
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose}
      title={eligible.length === 1
        ? t('v2.orders.mark_title_one', 'Mark {{id}} delivered?', { id: eligible[0].order_number })
        : t('v2.orders.mark_title', 'Mark {{count}} orders delivered?', { count: eligible.length })}
      description={skipped ? t('v2.orders.mark_skip', '{{count}} selected orders have no driver yet or are already finished; they are left as they are.', { count: skipped }) : undefined}
      footer={(
        <>
          <Button onClick={onClose}>{t('v2.common.cancel', 'Cancel')}</Button>
          <Button variant="primary" icon={BadgeCheck} disabled={working || !eligible.length} onClick={run}>
            {t('v2.orders.mark_confirm', 'Mark delivered')}
          </Button>
        </>
      )}>
      <label className="v2-field">
        <span className="v2-field__label">{t('v2.orders.note_optional', 'Note (optional)')}</span>
        <textarea className="v2-textarea" value={note} onChange={(e) => setNote(e.target.value)}
          placeholder={t('v2.orders.mark_note_ph', 'e.g. Driver called it in by phone')} />
      </label>
      <p className="v2-impact"><Info aria-hidden="true" strokeWidth={2} />
        {t('v2.orders.mark_impact', 'Delivered is final. Each order shows “Completed from the web by {{name}}” in its history, cash orders count as collected by their driver, and recipients may get a message for each step.', { name: who })}
      </p>
    </Dialog>
  );
}

/* ── Cancel orders (asks for a reason, SPEC §4.3 #3) ── */
const CANCEL_REASONS = ['customer_asked', 'duplicate', 'address_problem', 'other'];
export function CancelDialog({ open, orders, onClose, onDone, t }) {
  const [reason, setReason] = useState('customer_asked');
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const { showToast } = useToast();
  useEffect(() => { if (open) { setReason('customer_asked'); setNote(''); setWorking(false); } }, [open]);
  const eligible = orders.filter((o) => CANCELLABLE.includes(o.status));
  const reasonLabel = (r) => ({
    customer_asked: t('v2.orders.reason_customer', 'The customer asked to cancel'),
    duplicate: t('v2.orders.reason_duplicate', 'Duplicate order'),
    address_problem: t('v2.orders.reason_address', 'Wrong or missing address'),
    other: t('v2.orders.reason_other', 'Other'),
  }[r]);

  const run = async () => {
    setWorking(true);
    let ok = 0; const failed = [];
    const text = [reasonLabel(reason), note.trim()].filter(Boolean).join(' · ');
    for (const o of eligible) {
      try {
        const res = await api.patch(`/orders/${o.id}/status`, { status: 'cancelled', note: text });
        if (res?.success === false) failed.push(o.order_number); else ok += 1;
      } catch { failed.push(o.order_number); }
    }
    setWorking(false);
    onDone();
    showToast(ok
      ? { title: t('v2.orders.cancelled_done', '{{count}} orders cancelled', { count: ok }), message: failed.length ? t('v2.orders.not_done', 'Not done: {{list}}', { list: failed.join(', ') }) : undefined }
      : { tone: 'error', title: t('v2.orders.cancel_failed', 'Couldn’t cancel'), message: failed.join(', ') });
    onClose();
  };

  return (
    <Dialog open={open} onClose={onClose}
      title={eligible.length === 1
        ? t('v2.orders.cancel_title_one', 'Cancel {{id}}?', { id: eligible[0].order_number })
        : t('v2.orders.cancel_title_many', 'Cancel {{count}} orders?', { count: eligible.length })}
      description={eligible.length < orders.length
        ? t('v2.orders.cancel_skip', '{{count}} selected orders are already picked up or finished and can’t be cancelled.', { count: orders.length - eligible.length })
        : undefined}
      footer={(
        <>
          <Button onClick={onClose}>{t('v2.orders.keep', 'Keep orders')}</Button>
          <Button variant="danger" icon={CircleSlash} disabled={working || !eligible.length} onClick={run}>
            {eligible.length === 1 ? t('v2.orders.cancel_one', 'Cancel order') : t('v2.orders.cancel_many', 'Cancel orders')}
          </Button>
        </>
      )}>
      <label className="v2-field">
        <span className="v2-field__label">{t('v2.orders.reason', 'Reason')}</span>
        <select className="v2-select" value={reason} onChange={(e) => setReason(e.target.value)}>
          {CANCEL_REASONS.map((r) => <option key={r} value={r}>{reasonLabel(r)}</option>)}
        </select>
      </label>
      <label className="v2-field">
        <span className="v2-field__label">{t('v2.orders.note_optional', 'Note (optional)')}</span>
        <textarea className="v2-textarea" value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="v2-impact"><Info aria-hidden="true" strokeWidth={2} />
        {t('v2.orders.cancel_impact', 'Cancelled orders are kept, never deleted, and can be found under All. If recipient messages are on, recipients are told.')}
      </p>
    </Dialog>
  );
}

/**
 * One status move from the order panel (Mark picked up, On the way, Not
 * delivered, Reschedule, Mark returned), with its impact and a note.
 */
export function StatusDialog({ open, order, change, onClose, onDone, t }) {
  const [note, setNote] = useState('');
  const [working, setWorking] = useState(false);
  const { showToast } = useToast();
  useEffect(() => { if (open) { setNote(''); setWorking(false); } }, [open]);
  if (!change) return null;
  const run = async () => {
    setWorking(true);
    let failed = null;
    for (const step of change.steps) {
      const res = await api.patch(`/orders/${order.id}/status`, { status: step, note: note.trim() || change.note || undefined }).catch(() => ({ success: false }));
      if (res?.success === false) { failed = res.message || t('v2.common.failed', 'That didn’t work'); break; }
    }
    setWorking(false);
    onDone();
    showToast(failed ? { tone: 'error', title: change.failTitle, message: failed } : { title: change.doneTitle });
    onClose();
  };
  return (
    <Dialog open={open} onClose={onClose} title={change.title}
      footer={(
        <>
          <Button onClick={onClose}>{t('v2.common.cancel', 'Cancel')}</Button>
          <Button variant={change.danger ? 'danger' : 'primary'} icon={change.icon} disabled={working || (change.needsNote && !note.trim())} onClick={run}>
            {change.confirm}
          </Button>
        </>
      )}>
      <label className="v2-field">
        <span className="v2-field__label">{change.noteLabel || t('v2.orders.note_optional', 'Note (optional)')}</span>
        <textarea className="v2-textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder={change.notePlaceholder} />
      </label>
      {change.impact && <p className="v2-impact"><Info aria-hidden="true" strokeWidth={2} />{change.impact}</p>}
    </Dialog>
  );
}
