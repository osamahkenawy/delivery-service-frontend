/**
 * Drivers › By zone: who works where right now and what is waiting, so staff can see where drivers
 * are short. A zone opens its drivers, who can be moved for good or for a while; No zone opens the
 * Drivers list filtered to them (onShowNoZone).
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Refresh, WarningTriangle } from 'iconoir-react';
import api from '../../lib/api';
import ZoneDriversDialog from './ZoneDriversDialog';
import './DriverZones.css';

const REFRESH_MS = 30000;

export default function ZoneBoard({ zones = [], onMoved, onShowNoZone }) {
  const { t } = useTranslation();
  const [board, setBoard] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get('/drivers/zone-board');
      if (r?.success) { setBoard(r.data); setFailed(false); } else setFailed(true);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const moved = (r) => { load(); onMoved(r); };

  if (failed && !board) {
    return (
      <div className="ord-empty" role="alert">
        <div className="ord-empty-icon" style={{ color: '#dc2626' }}><WarningTriangle width={48} height={48} /></div>
        <h3>{t('drivers.board.load_failed', 'Could not load the zone board')}</h3>
        <button type="button" className="module-btn module-btn-primary" onClick={load}>
          <Refresh width={16} height={16} /> {t('common.retry', 'Retry')}
        </button>
      </div>
    );
  }
  if (!board) return <p className="dz-note">{t('common.loading', 'Loading…')}</p>;

  const row = (z, title, onOpen, showNeed) => (
    <tr key={z.id ?? 'none'} onClick={onOpen}>
      <td>
        <button type="button" className="dz-board-zone" onClick={e => { e.stopPropagation(); onOpen(); }}>
          <span className="dz-board-dot" style={{ background: z.color || '#94a3b8' }} />
          <span className="dz-board-name">{title}</span>
        </button>
        {z.covering > 0 && <span className="dz-board-sub">{t('drivers.board.covering', { count: z.covering, defaultValue: 'On cover: {{count}}' })}</span>}
        {showNeed && z.waiting > z.free && <span className="dz-board-need">{t('drivers.board.needs', 'Needs drivers')}</span>}
      </td>
      <td className="free">{z.free}</td>
      <td>{z.busy}</td>
      <td>{z.off}</td>
      <td className={z.waiting ? 'waiting' : undefined}>{z.waiting}</td>
    </tr>
  );

  return (
    <>
      <div className="dz-board-wrap">
        <table className="dz-board">
          <thead>
            <tr>
              <th>{t('drivers.zone_filter', 'Zone')}</th>
              <th>{t('drivers.board.free', 'Free')}</th>
              <th>{t('drivers.board.busy', 'Busy')}</th>
              <th>{t('drivers.board.off', 'Off')}</th>
              <th>{t('drivers.board.waiting', 'Orders waiting')}</th>
            </tr>
          </thead>
          <tbody>
            {board.zones.map(z => row(z, z.name, () => setOpen(z), true))}
            {row(board.no_zone, t('drivers.zone_history.no_zone', 'No zone'), onShowNoZone, false)}
          </tbody>
        </table>
        {board.zones.length === 0 && <p className="dz-note">{t('drivers.board.empty', 'No active zones yet. Your admin can add them on the Zones page.')}</p>}
      </div>
      <ZoneDriversDialog zone={open} zones={zones} onClose={() => { setOpen(null); load(); }} onMoved={moved} />
    </>
  );
}
