/** A driver's zone moves, newest first (driver view). refreshKey: bump it to load again after a move. */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock } from 'iconoir-react';
import api from '../../lib/api';
import { fmtServerDateTime } from '../../lib/dates';
import './DriverZones.css';

export default function ZoneHistory({ driverId, refreshKey = 0 }) {
  const { t } = useTranslation();
  const [moves, setMoves] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stale = false;
    setFailed(false);
    api.get(`/drivers/${driverId}/zone-moves`)
      .then(r => {
        if (stale) return;
        if (r?.success) setMoves(r.data || []); else setFailed(true);
      })
      .catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [driverId, refreshKey]);

  const noZone = t('drivers.zone_history.no_zone', 'No zone');

  return (
    <div className="ord-view-section">
      <div className="ord-view-section-title"><Clock width={14} height={14} /> {t('drivers.zone_history.title', 'Zone history')}</div>
      <div className="ord-view-card">
        {failed && <p className="dz-note">{t('drivers.zone_history.load_failed', 'Could not load the zone history')}</p>}
        {!failed && moves?.length === 0 && <p className="dz-note">{t('drivers.zone_history.empty', 'No zone changes yet')}</p>}
        {(moves || []).map(m => (
          <div key={m.id} className="dz-move">
            <div className="dz-move-title">
              {t('drivers.zone_history.from_to', { from: m.from_zone_name || noZone, to: m.to_zone_name || noZone, defaultValue: '{{from}} to {{to}}' })}
            </div>
            <div className="dz-move-sub">
              {[fmtServerDateTime(m.created_at, 'en-AE'),
                m.moved_by_name ? t('drivers.zone_history.by', { name: m.moved_by_name, defaultValue: 'by {{name}}' })
                  : m.type === 'return' && t('drivers.zone_history.automatic', 'Automatic')].filter(Boolean).join(' · ')}
            </div>
            {m.type === 'cover' && m.ends_at && (
              <div className="dz-move-sub">{t('drivers.cover_until', { time: fmtServerDateTime(m.ends_at, 'en-AE'), defaultValue: 'On cover until {{time}}' })}</div>
            )}
            {m.type === 'return' && <div className="dz-move-sub">{t('drivers.zone_history.returned', 'Cover ended')}</div>}
            {m.reason && <div className="dz-move-sub">{m.reason}</div>}
            {m.orders_released > 0 && (
              <div className="dz-move-sub">{t('drivers.zone_history.released', { count: m.orders_released, defaultValue: 'Orders sent back to Dispatch: {{count}}' })}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
