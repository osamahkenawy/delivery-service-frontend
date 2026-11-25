/*
 * AssignmentHistory: who had an order and why it moved (release 1.2, Figma 01d). GET /api/orders/:id/assignments
 * merges each assignment (driver, by whom, when) with the driver's accept, decline (with the reason) and the
 * moments nobody answered and the order went back to the queue.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../lib/api';
import { fmtServerDateTime } from '../../lib/dates';

const DOT = { assigned: '#2563eb', accepted: '#16a34a', declined: '#dc2626', timeout: '#d97706', pickup_assigned: '#7c3aed' };

export default function AssignmentHistory({ orderId, onCount }) {
  const { t } = useTranslation();
  const [items, setItems] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setItems(null); setFailed(false);
    api.get(`/orders/${orderId}/assignments`)
      .then(r => { if (!live) return; if (r.success) { setItems(r.data || []); onCount?.((r.data || []).length); } else setFailed(true); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [orderId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <div className="od-card"><div className="od-card-body od-assign-empty">{t('common.load_error', 'Couldn’t load this. Please try again.')}</div></div>;
  if (!items) return <div className="od-card"><div className="od-card-body"><div className="skeleton-pulse" style={{ height: 80, borderRadius: 10 }} /></div></div>;

  const line = (it) => {
    const driver = it.driver_name || t('orderDetail.assign.a_driver', 'a driver');
    switch (it.kind) {
      case 'assigned': return it.auto
        ? t('orderDetail.assign.assigned_auto', 'Given to {{driver}} by auto assign', { driver })
        : t('orderDetail.assign.assigned', 'Given to {{driver}} by {{by}}', { driver, by: it.by_name });
      case 'accepted': return t('orderDetail.assign.accepted', 'Accepted by {{driver}}', { driver: it.by_name || driver });
      case 'declined': return t('orderDetail.assign.declined', 'Declined by {{driver}}', { driver: it.by_name || driver });
      case 'timeout': return t('orderDetail.assign.timeout', 'Nobody answered, so it went back to the queue');
      default: return t('orderDetail.assign.pickup', 'Pickup driver set');
    }
  };

  return (
    <div className="od-card od-assign">
      <div className="od-card-header"><h4>{t('orderDetail.assign.title', 'Who got this order, and why')}</h4></div>
      <div className="od-card-body">
        {items.length === 0 ? (
          <div className="od-assign-empty">{t('orderDetail.assign.empty', 'Nobody has had this order yet.')}</div>
        ) : (
          <ol className="od-assign-list">
            {items.map((it, i) => (
              <li key={i} className="od-assign-row">
                <span className="od-assign-dot" style={{ background: DOT[it.kind] || '#64748b' }} aria-hidden="true" />
                <div className="od-assign-text">
                  <div className="od-assign-line">{line(it)}
                    {it.current && <span className="od-assign-now">{t('orderDetail.assign.current', 'Has it now')}</span>}
                  </div>
                  {it.note && <div className="od-assign-note">{it.note}</div>}
                </div>
                <time className="od-assign-time">{fmtServerDateTime(it.at)}</time>
              </li>
            ))}
          </ol>
        )}
        <p className="od-assign-foot">{t('orderDetail.assign.foot', 'Every assignment, accept, decline and timeout is kept, with who did it.')}</p>
      </div>
    </div>
  );
}
