/**
 * StageList: the orders of the stage picked in Today's journey (Nov 18 2026; Figma "Simplify · Tracking" K1,
 * Tracking/OrderRow). Each row: the order and its shop, the customer and area, the mini journey with how long it has
 * been in this step, the driver, and the expected time with On time or Late (open stages, late ones first) or when it
 * finished (delivered, failed, returned: newest first). A row opens the order's tracking. On phones the rows are cards.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Inbox } from 'lucide-react';
import { fmtServerTime } from '../../../lib/dates';
import MiniJourney from './MiniJourney';
import { STAGE_LOOK, stageName } from './JourneyBoard';
import { OPEN_STAGES, durationText, toMs } from './journey';

const initials = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
/** "When" is the company's wall clock as typed (not UTC): shown as it is */
function wallTime(v, lang) {
  const d = v ? new Date(`${String(v).replace(' ', 'T').slice(0, 16)}:00Z`) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  try { return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-AE' : lang, { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(d); }
  catch { return String(v).slice(11, 16); }
}

/** What the row says about where it is: the step and how long it has been in it, or how it ended */
export function stepLine(t, o, now = Date.now()) {
  const since = toMs(o.status_at || o.created_at);
  const dur = Number.isFinite(since) ? durationText(t, (now - since) / 60000) : '';
  const label = o.at_warehouse
    ? (o.warehouse_name ? t('trackPage.at_place', { place: o.warehouse_name, defaultValue: 'At {{place}}' }) : t('trackPage.at_warehouse', 'At the warehouse'))
    : t(`orders.status.${o.status}`, o.status);
  if (['failed', 'returned'].includes(o.status) && o.failure_reason) return `${label} · ${o.failure_reason}`;
  if (['delivered', 'completed', 'failed', 'returned'].includes(o.status)) return label;
  return dur ? `${label} · ${dur}` : label;
}

export default function StageList({ stage, orders, total, loading, failed, onRetry, onOpen, showAll, onShowAll }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);
  const open = OPEN_STAGES.includes(stage);
  const { Icon, tone } = STAGE_LOOK[stage] || STAGE_LOOK.out_for_delivery;
  const list = orders || [];

  const expected = (o) => {
    if (!open) {
      const end = o.delivered_at || o.failed_at || o.returned_at || o.status_at;
      const took = toMs(end) - toMs(o.created_at);
      return (
        <span className="trk-row-time">
          <b>{fmtServerTime(end, lang)}</b>
          {o.status === 'delivered' && Number.isFinite(took) && took > 0 && <small>{t('trackPage.took', { time: durationText(t, took / 60000), defaultValue: 'took {{time}}' })}</small>}
        </span>
      );
    }
    if (o.eta) {
      return (
        <span className="trk-row-time">
          <b>{fmtServerTime(o.eta, lang)}</b>
          {o.late
            ? <span className="trk-chip tone-rose is-dot">{t('trackPage.late_by', { time: durationText(t, o.late_minutes), defaultValue: 'Late {{time}}' })}</span>
            : <span className="trk-chip tone-green is-dot">{t('trackPage.on_time', 'On time')}</span>}
        </span>
      );
    }
    if (o.scheduled_at) return <span className="trk-row-time"><b>{wallTime(o.scheduled_at, lang)}</b><small>{t('trackPage.planned', 'Planned')}</small></span>;
    return <span className="trk-row-time is-none">{t('trackPage.no_time', 'No time yet')}</span>;
  };

  const driverCell = (o) => {
    const name = o.driver_name || o.pickup_driver_name;
    if (!name) return <span className="trk-row-driver is-none">{t('trackPage.no_driver', 'No driver yet')}</span>;
    return (
      <span className="trk-row-driver">
        <i className="trk-avatar" aria-hidden="true">{initials(name)}</i>
        <span>{name}</span>
      </span>
    );
  };

  return (
    <section className="trk-card trk-list" aria-labelledby="trk-list-title" aria-busy={loading ? 'true' : 'false'}>
      <div className="trk-list-head">
        <span className={`trk-list-ico tone-${tone}`}><Icon size={18} aria-hidden="true" /></span>
        <h2 id="trk-list-title">{stageName(t, stage)}</h2>
        <span className="trk-chip tone-slate">{t('trackPage.orders_count', { count: total || 0, defaultValue: '{{count}} orders' })}</span>
        <span className="trk-list-sort">{open ? t('trackPage.sort_late', 'Late ones first') : t('trackPage.sort_newest', 'Newest first')}</span>
      </div>

      {failed && (
        <div className="trk-empty">
          <b>{t('trackPage.load_failed', 'Could not load the orders.')}</b>
          <button type="button" className="trk-btn" onClick={onRetry}>{t('trackPage.try_again', 'Try again')}</button>
        </div>
      )}

      {!failed && !list.length && !loading && (
        <div className="trk-empty">
          <Inbox size={28} aria-hidden="true" />
          <b>{open ? t('trackPage.empty_open', 'No orders here right now.') : t('trackPage.empty_done', 'Nothing here yet today.')}</b>
        </div>
      )}

      {!failed && (list.length > 0 || loading) && (
        <div className="trk-rows" role="list">
          <div className="trk-row trk-row--head" aria-hidden="true">
            <span>{t('trackPage.col_order', 'Order')}</span>
            <span>{t('trackPage.col_customer', 'Customer')}</span>
            <span>{t('trackPage.col_journey', 'Journey')}</span>
            <span>{t('trackPage.col_driver', 'Driver')}</span>
            <span>{open ? t('trackPage.col_expected', 'Expected') : t('trackPage.col_finished', 'Finished')}</span>
            <span />
          </div>
          {loading && !list.length && [0, 1, 2].map(i => <div key={i} className="trk-row trk-row--skel" aria-hidden="true"><i /><i /><i /><i /><i /></div>)}
          {list.map(o => (
            <button type="button" key={o.id} role="listitem" className={`trk-row${o.late ? ' is-late' : ''}`} onClick={() => onOpen(o.id)}>
              <span className="trk-row-order">
                <b dir="ltr">{o.order_number}</b>
                <small>{o.merchant || t('trackPage.no_sender', 'No shop')}</small>
              </span>
              <span className="trk-row-cust">
                <b>{o.recipient_name || t('trackPage.no_name', 'No name')}</b>
                <small>{[o.area, o.distance_km ? t('trackPage.km', { km: o.distance_km, defaultValue: '{{km}} km' }) : ''].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="trk-row-journey">
                <MiniJourney status={o.status} label={t(`orders.status.${o.status}`, o.status)} />
                <small>{stepLine(t, o, now)}</small>
              </span>
              {driverCell(o)}
              {expected(o)}
              <ChevronRight size={16} className="trk-row-go trk-flip" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {!failed && total > list.length && list.length > 0 && (
        <div className="trk-list-foot">
          <span>{t('trackPage.showing', { shown: list.length, total, defaultValue: 'Showing {{shown}} of {{total}}' })}</span>
          {!showAll
            ? <button type="button" className="trk-link" onClick={onShowAll}>{t('trackPage.show_all', 'Show all')}</button>
            : <span>{t('trackPage.use_search', 'Use the search box to find the others.')}</span>}
        </div>
      )}
    </section>
  );
}
