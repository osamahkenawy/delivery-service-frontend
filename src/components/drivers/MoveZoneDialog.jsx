/**
 * Move drivers to another zone, or to No zone: from Drivers (bulk bar, driver card, driver view) and
 * Zones (a zone's drivers, deactivating or deleting a zone). Says what happens to their open orders
 * before anything changes (POST /drivers/move-zone with dry_run), then moves them on confirm.
 * onMoved(reply) gets the server's reply plus to_zone_id and to_zone_name; the caller reloads.
 * initialZone: a zone id, 'none' for No zone, '' to make staff choose. lockZone: it can't be changed.
 * allowCover: offer "For how long" (a cover ends by itself and the driver goes back).
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, Xmark, WarningTriangle } from 'iconoir-react';
import api from '../../lib/api';
import { fmtServerDateTime } from '../../lib/dates';
import useModalA11y from '../../hooks/useModalA11y';
import './DriverZones.css';

const NO_ZONE = 'none';
const MAX_NAMES = 5;

/** The toast after a move */
export function moveToastText(t, r) {
  const parts = [t('drivers.move.done', { count: r.moved, defaultValue: 'Drivers moved: {{count}}' })];
  if (r.released) parts.push(t('drivers.move.done_released', { count: r.released, defaultValue: 'Orders back in Dispatch: {{count}}' }));
  if (r.not_released) parts.push(t('drivers.move.done_not_released', { count: r.not_released, defaultValue: 'Could not send back: {{count}}. Check them in Dispatch.' }));
  return parts.join(' · ');
}

export default function MoveZoneDialog({
  open, drivers = [], zones = [], initialZone = '', lockZone = false, hideZoneId = null, allowCover = true,
  title, subtitle, onClose, onMoved,
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('');
  const [release, setRelease] = useState(false);
  const [howLong, setHowLong] = useState('forever'); // 'forever' | 'today' | 'custom'
  const [customUntil, setCustomUntil] = useState('');
  const [impact, setImpact] = useState(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const ref = useModalA11y(open, onClose, { closeOnEsc: !saving });

  const failed = t('drivers.move.failed', 'Could not move the drivers. Please try again.');
  const ids = drivers.map(d => d.id);
  const idsKey = ids.join(',');
  const toZoneId = target === NO_ZONE ? null : Number(target);
  const showHowLong = allowCover && target !== '' && target !== NO_ZONE;
  const until = !showHowLong || howLong === 'forever' ? null : howLong === 'today' ? 'today' : customUntil;
  const untilMissing = showHowLong && howLong === 'custom' && !customUntil;
  const messageOf = (r) => (r?.code === 'BAD_UNTIL'
    ? t('drivers.move.bad_until', 'Choose a time in the future, within a year.')
    : r?.message || failed);

  useEffect(() => {
    if (!open) return;
    setTarget(String(initialZone ?? ''));
    setReason(''); setRelease(false); setError(''); setHowLong('forever'); setCustomUntil('');
  }, [open, idsKey, initialZone]);

  // What the move would do to their orders, for the zone chosen
  useEffect(() => {
    setImpact(null);
    if (!open || target === '' || untilMissing) return undefined;
    let stale = false;
    setChecking(true);
    setError('');
    api.post('/drivers/move-zone', { driver_ids: ids, to_zone_id: toZoneId, until, dry_run: true })
      .then(r => {
        if (stale) return;
        if (r?.success) setImpact(r); else setError(messageOf(r));
      })
      .catch(() => { if (!stale) setError(failed); })
      .finally(() => { if (!stale) setChecking(false); });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target, idsKey, until]);

  if (!open) return null;

  // A driver on a cover can pick the zone they are in: to extend the cover or make it permanent
  const hidden = hideZoneId ?? (drivers.length === 1 && !drivers[0].return_at ? drivers[0].zone_id : null);
  const choices = zones.filter(z => z.is_active && z.id !== hidden);
  const noZoneLabel = t('drivers.move.no_zone', 'No zone (works anywhere)');
  const targetName = target === NO_ZONE ? noZoneLabel : zones.find(z => String(z.id) === target)?.name || '';
  const one = drivers.length === 1 ? drivers[0] : null;
  const orders = impact?.orders;
  const nothingOpen = orders && !orders.collected && !orders.not_collected && !orders.pickups.length;
  const staysInZone = !!one && String(one.zone_id ?? '') === target; // only the cover changes, not their orders
  const canMove = !!impact && impact.moved > 0 && !checking && !saving;

  const submit = async () => {
    if (!canMove) return;
    setSaving(true); setError('');
    try {
      const r = await api.post('/drivers/move-zone', {
        driver_ids: ids, to_zone_id: toZoneId, reason: reason.trim() || undefined, until,
        release_orders: release && orders.not_collected > 0,
      });
      if (r?.success) onMoved({ ...r, to_zone_id: toZoneId, to_zone_name: target === NO_ZONE ? null : targetName });
      else setError(messageOf(r));
    } catch {
      setError(failed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="dz-overlay dz-top" onClick={() => { if (!saving) onClose(); }}>
      <div ref={ref} className="dz-dialog" role="dialog" aria-modal="true" aria-labelledby="dz-move-title"
        onClick={e => e.stopPropagation()}>
        <div className="dz-head">
          <span className="dz-head-icon"><MapPin width={20} height={20} /></span>
          <div className="dz-head-text">
            <h3 id="dz-move-title">{title || t('drivers.move.title', 'Move to zone')}</h3>
            <p>{subtitle || (one
              ? t('drivers.move.now_in', { name: one.full_name, zone: one.zone_name || t('drivers.no_zone_assigned'), defaultValue: '{{name}}, now in: {{zone}}' })
              : t('drivers.bulk_selected', { count: drivers.length }))}</p>
          </div>
          <button type="button" className="dz-close" onClick={onClose} disabled={saving}
            title={t('common.close')} aria-label={t('common.close')}>
            <Xmark width={14} height={14} />
          </button>
        </div>

        <div className="dz-body">
          {!one && (
            <p className="dz-names">
              {drivers.slice(0, MAX_NAMES).map(d => d.full_name).join(', ')}
              {drivers.length > MAX_NAMES && ` +${drivers.length - MAX_NAMES}`}
            </p>
          )}

          <label className="dz-field">
            <span>{t('drivers.move.to_label', 'Move to')}</span>
            {lockZone ? <strong>{targetName}</strong> : (
              <select value={target} onChange={e => { setTarget(e.target.value); setRelease(false); }} disabled={saving} data-autofocus>
                <option value="" disabled>{t('drivers.move.choose_zone', 'Choose a zone')}</option>
                {!(one && one.zone_id == null) && <option value={NO_ZONE}>{noZoneLabel}</option>}
                {choices.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
              </select>
            )}
          </label>

          {one?.return_at && (
            <p className="dz-note">{t('drivers.move.cover_now', {
              time: fmtServerDateTime(one.return_at, 'en-AE'), zone: one.return_zone_name || t('drivers.zone_history.no_zone', 'No zone'),
              defaultValue: 'On cover until {{time}}, then back to {{zone}}',
            })}</p>
          )}

          {showHowLong && (
            <label className="dz-field">
              <span>{t('drivers.move.how_long', 'For how long')}</span>
              <select value={howLong} onChange={e => setHowLong(e.target.value)} disabled={saving}>
                <option value="forever">{t('drivers.move.forever', 'Permanently')}</option>
                <option value="today">{t('drivers.move.today', 'Until the end of today')}</option>
                <option value="custom">{t('drivers.move.custom', 'Until a date and time')}</option>
              </select>
            </label>
          )}
          {showHowLong && howLong === 'custom' && (
            <label className="dz-field">
              <span>{t('drivers.move.until_label', 'Back at (company time)')}</span>
              <input type="datetime-local" value={customUntil} onChange={e => setCustomUntil(e.target.value)} disabled={saving} />
            </label>
          )}

          <label className="dz-field">
            <span>{t('drivers.move.reason_label', 'Reason (optional)')}</span>
            <input type="text" value={reason} maxLength={255} onChange={e => setReason(e.target.value)} disabled={saving}
              placeholder={t('drivers.move.reason_placeholder', 'For example: extra help this week')} />
          </label>

          {error && (
            <div role="alert" className="dz-error"><WarningTriangle width={14} height={14} /> {error}</div>
          )}

          {checking && <p className="dz-note">{t('drivers.move.checking', 'Checking their orders…')}</p>}

          {impact && !staysInZone && (
            <div className="dz-impact">
              <div className="dz-impact-title">{t('drivers.move.orders_title', 'What happens to their orders')}</div>
              {impact.unchanged > 0 && (
                <p>{t('drivers.move.already_there', { count: impact.unchanged, defaultValue: 'Already in this zone: {{count}}. They stay as they are.' })}</p>
              )}
              {nothingOpen && <p>{t('drivers.move.orders_none', 'No open orders. Nothing else changes.')}</p>}
              {orders.collected > 0 && (
                <p>{t('drivers.move.collected', { count: orders.collected, defaultValue: 'Already collected: {{count}}. These stay with the driver.' })}</p>
              )}
              {orders.not_collected > 0 && (
                <>
                  <p>{t('drivers.move.not_collected', { count: orders.not_collected, defaultValue: 'Not collected yet: {{count}}. These stay with the driver unless you send them back.' })}</p>
                  <label className="dz-check">
                    <input type="checkbox" checked={release} onChange={e => setRelease(e.target.checked)} disabled={saving} />
                    <span>{t('drivers.move.send_back', 'Send these back to Dispatch')}</span>
                  </label>
                </>
              )}
              {orders.pickups.length > 0 && (
                <p>{t('drivers.move.pickups', {
                  count: orders.pickups.length, orders: orders.pickups.map(o => o.order_number).join(', '),
                  defaultValue: 'Pickups only this driver can do: {{count}} ({{orders}}). These stay. Change them in Dispatch if needed.',
                })}</p>
              )}
            </div>
          )}
        </div>

        <div className="dz-foot">
          <button type="button" className="module-btn module-btn-outline on-light" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </button>
          <button type="button" className="module-btn module-btn-primary" onClick={submit} disabled={!canMove} data-modal-primary>
            {saving ? t('drivers.move.moving', 'Moving…') : t('drivers.move.confirm', 'Move')}
          </button>
        </div>
      </div>
    </div>
  );
}
