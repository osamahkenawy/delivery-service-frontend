/**
 * The assign window's picked driver (the inline end pane of components/orders/DriverPickerModal.jsx): who they are with
 * Call and WhatsApp, what to know before giving them the job (offline, on a break, over the cash limit, outside the
 * order's zone, the zone rule, no location), a small map with them and the orders, their numbers today and the jobs
 * they hold now (GET /dispatch/drivers/:id/panel).
 * Props: row (the ranked driver row), panel (useDriverPanel), targets, jobOrders, seeMoney, currency, limit,
 * orderZoneName, isCurrent, onBack (phones), backRef, nameId
 */
import { Suspense, lazy } from 'react';
import { useTranslation } from 'react-i18next';
import { Phone, Whatsapp, WarningTriangle, InfoCircle, NavArrowLeft, Package, Shop, MapPin } from 'iconoir-react';
import { timeAgo } from '../livemap/geo';
import {
  driverPoint, nearestTarget, orderPoints, fmtKm, fmtMoney, initials, waDigits, jobsText, statusText, vehicleText, toneOf,
} from './assignWindow';

const AssignWindowMap = lazy(() => import('./AssignWindowMap'));
const MAX_JOBS = 5;

export default function AssignWindowDetail({
  row, panel, targets, jobOrders, seeMoney, currency, limit, orderZoneName, isCurrent, onBack, backRef, nameId,
}) {
  const { t } = useTranslation();
  const r = row;
  const av = r._av;
  const st = av.state;
  const data = panel?.data || null;
  const name = r.full_name || '';

  // Where they are: the row's last point, else the panel's
  const p = driverPoint(r) || driverPoint(data?.driver);
  const near = nearestTarget(p, targets);
  const ago = r.last_ping ? timeAgo(r.last_ping, t) : '';

  /* What to know first */
  const warns = [];
  if (st === 'inactive') warns.push(['red', av.reason]);
  if (r._lic) warns.push(['red', t('assignWindow.warn_licence', { name, date: r._lic, defaultValue: "{{name}}'s driving licence ended on {{date}}. No new orders until a new licence is added on the driver's Papers tab." })]);
  if (st === 'offline') warns.push(['amber', t('assignWindow.warn_offline', { name, defaultValue: '{{name}} is offline: the driver app is not open. They get the job when they open the app.' })]);
  if (st === 'on_break') warns.push(['amber', t('assignWindow.warn_break', { name, defaultValue: '{{name}} is on a break and not taking orders right now.' })]);
  if (seeMoney && r._over) {
    warns.push(['red', t('assignWindow.warn_cash', { amount: fmtMoney(currency, r._held), limit: fmtMoney(currency, limit),
      defaultValue: 'Holds {{amount}}, over the {{limit}} cash limit. Collect the cash soon.' })]);
  }
  // (A driver with no zone gets no zone note: since Nov 18 2026 they work in every zone and rank with the order's zone)
  if (r._fit === 'other') {
    warns.push(['amber', t('assignWindow.warn_zone_rule', { zone: r.zone_name || '', orderZone: orderZoneName || '',
      defaultValue: 'Works in {{zone}}. Your zone rule lists drivers in {{orderZone}} first.' })]);
  } else if (r._zone === 'out' && orderZoneName && r.zone_name) {
    warns.push(['info', t('assignWindow.warn_out_zone', { zone: r.zone_name, orderZone: orderZoneName,
      defaultValue: 'Works in {{zone}}, not in {{orderZone}}.' })]);
  }
  if (st === 'no_location' && !p) warns.push(['info', t('assignWindow.warn_no_location', 'No location shared yet, so the distance is not known.')]);
  else if (av.stale && p && ago) warns.push(['info', t('assignWindow.warn_stale', { ago, defaultValue: 'Last location {{ago}}.' })]);

  /* The map: the driver and every order's pins */
  const pins = jobOrders.map(orderPoints).filter((o) => o.pickup || o.drop);
  const mapDriver = p ? { ...p, tone: toneOf(r) } : null;
  const hasMap = !!(mapDriver || pins.length);
  const several = jobOrders.length > 1;
  const kmLine = near
    ? (several
      ? t('assignWindow.km_to_nearest', { km: fmtKm(near.km, t), defaultValue: '{{km}} to the nearest order (straight line)' })
      : near.kind === 'pickup'
        ? t('assignWindow.km_to_pickup', { km: fmtKm(near.km, t), defaultValue: '{{km}} to the pickup (straight line)' })
        : t('assignWindow.km_to_drop', { km: fmtKm(near.km, t), defaultValue: '{{km}} to the drop off (straight line)' }))
    : '';

  /* Today and the jobs now */
  const jobsNow = data?.today ? Number(data.today.jobs_now) || 0 : r._jobs;
  const route = Array.isArray(data?.route) ? data.route : [];
  const phone = r.phone || data?.driver?.phone || '';
  const wa = waDigits(phone);
  const vehicle = vehicleText(r.vehicle_type, t);

  return (
    <div className="asw-detail">
      <button type="button" className="asw-back" onClick={onBack} ref={backRef}>
        <NavArrowLeft width={16} height={16} aria-hidden="true" /> {t('assignWindow.back', 'All drivers')}
      </button>

      {/* Who */}
      <section className="asw-card" aria-labelledby={nameId}>
        <div className="asw-who">
          <span className="asw-av" aria-hidden="true">{initials(name)}<i style={{ background: av.dot }} /></span>
          <div className="asw-who-main">
            <h3 id={nameId}>{name}</h3>
            <div className="asw-meta">
              <span className="asw-pill" style={{ background: av.bg, color: av.color }}>{statusText(r, t)}</span>
              {isCurrent && <span className="asw-tag">{t('assignWindow.has_it', 'Has it now')}</span>}
              {r.zone_name && <span><MapPin width={12} height={12} aria-hidden="true" />{r.zone_name}</span>}
              {vehicle && <span>{vehicle}{r.vehicle_plate ? ` · ${r.vehicle_plate}` : ''}</span>}
              {phone && <span><bdi dir="ltr">{phone}</bdi></span>}
            </div>
          </div>
          {phone && (
            <div className="asw-contact">
              <a className="asw-btn" href={`tel:${String(phone).replace(/[^\d+]/g, '')}`}>
                <Phone width={15} height={15} aria-hidden="true" /> {t('liveMap.btn_call', 'Call')}
              </a>
              {wa && (
                <a className="asw-btn is-wa" href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer">
                  <Whatsapp width={15} height={15} aria-hidden="true" /> {t('assignWindow.whatsapp', 'WhatsApp')}
                </a>
              )}
            </div>
          )}
        </div>
      </section>

      {warns.length > 0 && (
        <div className="asw-warns">
          {warns.map(([tone, text], i) => (
            <div key={i} className={`asw-warn is-${tone}`} role={tone === 'info' ? undefined : 'note'}>
              {tone === 'info' ? <InfoCircle width={15} height={15} aria-hidden="true" /> : <WarningTriangle width={15} height={15} aria-hidden="true" />}
              <span>{text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Map */}
      {hasMap ? (
        <div>
          <Suspense fallback={<div className="asw-map" aria-hidden="true" />}>
            <AssignWindowMap driver={mapDriver} orders={pins} target={near}
              label={t('assignWindow.map_label', { name, defaultValue: 'Map with {{name}} and the orders' })} />
          </Suspense>
          <div className="asw-map-legend">
            {mapDriver && <span><i style={{ background: av.dot, borderRadius: '50%' }} />{name}</span>}
            {pins.some((o) => o.pickup) && <span><i style={{ background: '#244066' }} />{t('assignWindow.pickup_pin', 'Pickup')}</span>}
            {pins.some((o) => o.drop) && <span><i style={{ background: '#cf3f26' }} />{t('assignWindow.drop_pin', 'Drop off')}</span>}
            {kmLine && <span><b>{kmLine}</b></span>}
          </div>
        </div>
      ) : (
        <div className="asw-map-none"><MapPin width={16} height={16} aria-hidden="true" />{t('assignWindow.map_none', 'No location to show on the map yet.')}</div>
      )}

      {/* Numbers */}
      <div className="asw-stats">
        <div className="asw-stat"><b>{jobsNow}</b><span>{t('assignWindow.stat_jobs', 'Jobs now')}</span></div>
        {!panel?.failed && (
          <div className="asw-stat">
            <b>{data?.today ? Number(data.today.delivered) || 0 : <span className="asw-skel" aria-label={t('common.loading', 'Loading...')} />}</b>
            <span>{t('assignWindow.stat_done', 'Done today')}</span>
          </div>
        )}
        {near && <div className="asw-stat"><b>{fmtKm(near.km, t)}</b><span>{t('assignWindow.stat_away', 'Away')}</span></div>}
        {seeMoney && (
          <div className="asw-stat">
            <b className={r._over ? 'is-over' : undefined}>{fmtMoney(currency, r._held)}</b>
            <span>{t('dispatch.v2.cash_held', 'Cash held')}</span>
          </div>
        )}
      </div>

      {/* Jobs now */}
      <section className="asw-card">
        <h3>{t('assignWindow.jobs_title', 'Current jobs')}{route.length ? ` · ${route.length}` : ''}</h3>
        {panel?.loading && !data && <p className="asw-muted"><span className="asw-loading-dot" />{t('assignWindow.loading_jobs', 'Loading their jobs')}</p>}
        {panel?.failed && (
          <p className="asw-muted">
            {t('assignWindow.jobs_failed', 'Couldn’t load their jobs.')}{' '}
            <button type="button" className="asw-link" onClick={panel.retry}>{t('common.retry', 'Retry')}</button>
          </p>
        )}
        {data && !route.length && <p className="asw-muted">{t('driverPanel.no_route', 'No open jobs.')}</p>}
        {route.length > 0 && (
          <ul className="asw-jobs">
            {route.slice(0, MAX_JOBS).map((o) => {
              const pick = o.kind === 'pickup';
              const sub = pick
                ? `${t('assignWindow.pickup_pin', 'Pickup')}${o.merchant ? ` · ${o.merchant}` : ''}`
                : [o.recipient_name, o.area].filter(Boolean).join(' · ');
              return (
                <li key={`${o.kind}-${o.id}`}>
                  <span className={`asw-job-ico${pick ? ' is-pickup' : ''}`} aria-hidden="true">{pick ? <Shop width={14} height={14} /> : <Package width={14} height={14} />}</span>
                  <span className="asw-job-main"><b>#{o.order_number}</b>{sub && <span>{sub}</span>}</span>
                  <span className="asw-job-st">{t(`orders.status.${o.status}`, String(o.status || '').replace(/_/g, ' '))}</span>
                </li>
              );
            })}
          </ul>
        )}
        {route.length > MAX_JOBS && (
          <p className="asw-muted" style={{ marginTop: 6 }}>{t('assignWindow.jobs_more', { count: route.length - MAX_JOBS, defaultValue: 'And {{count}} more' })}</p>
        )}
        {!data && !panel?.loading && !panel?.failed && <p className="asw-muted">{jobsText(r._jobs, t)}</p>}
      </section>
    </div>
  );
}
