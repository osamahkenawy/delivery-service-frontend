/**
 * Dispatch v2, the order list beside the map (docs/dispatch-v2-2026-11/SPEC.md, Figma 122:870 Dispatch/OrderCard and
 * Dispatch/DriverCard): the search (it filters the list and the map), Unassigned · In progress · Drivers, Select all,
 * then the cards. A card: checkbox, order number (with its pin number on the map), a status pill, "Merchant → area",
 * the money strip (cash to collect, fee, total: moneyOf), then the service and the due time (red when late) with the
 * Assign button at that last line's end. Hover lifts its pin on the map; a click opens the order panel
 * and flies the map to it. Drivers: status dot, name, load, last seen and the cash they hold; a click opens the
 * driver panel. Kpi "Failed today" shows today's failed orders instead. Long lists scroll inside the column.
 */
import { useTranslation } from 'react-i18next';
import { NavArrowRight, NavArrowDown, DeliveryTruck, Flash } from 'iconoir-react';
import { SearchBox } from './DispatchFilters';
import { areaOf, merchantOf, moneyOf, fmtMoney, dueText, lateMinutes, lateText, initials } from './orderBits';
import { timeAgo } from '../livemap/geo';
import { fmtServerTime } from '../../lib/dates';
import { zoneLabel } from '../../lib/zoneRule';

const SERVICE = ['standard', 'express', 'same_day', 'scheduled'];

function Pill({ tone, children }) {
  return <span className={`dv-pill is-${tone}`} title={typeof children === 'string' ? children : undefined}>{children}</span>;
}

function OrderCard({ o, group, n, nowWall, cur, lang, selected, open, hover, onToggle, onOpen, onHover, onAssign, assigning, t }) {
  const late = lateMinutes(o, nowWall);
  const due = dueText(o, lang);
  const merchant = merchantOf(o) || t('dispatch.v2.own_order', 'Own order');
  const area = areaOf(o);
  const m = moneyOf(o);
  const unpriced = !(parseFloat(o.delivery_fee) > 0) && o.order_type !== 'return' && group !== 'failed';
  const statusText = t(`dispatch.status.${o.status}`, o.status);
  let pill;
  if (late) pill = <Pill tone="late">{t('dispatch.v2.late', { time: lateText(late, t), defaultValue: 'Late {{time}}' })}</Pill>;
  else if (group === 'unassigned' && o.hold?.waiting) pill = <Pill tone="attn">{t('merchantCredit.chip', 'Waiting for your OK')}</Pill>;
  else if (o.order_type === 'return') pill = <Pill tone="violet">{t('dispatch.return_pickup', 'Return pickup')}</Pill>;
  else if (group === 'unassigned') pill = <Pill tone="amber">{['pending', 'confirmed'].includes(o.status) ? t('dispatch.stats_unassigned', 'Unassigned') : statusText}</Pill>;
  else pill = <Pill tone="blue">{statusText}</Pill>;

  // The money strip at the foot of the card, three small columns that line up from card to card: the cash to collect
  // (or how it is paid), the delivery fee, the order total. The VAT is in the total, so its line is in the strip's hover
  // text with the rest. No strip when there is no money (a return with no fee).
  const withCur = (v) => `${cur} ${fmtMoney(v)}`.trim();
  const payWord = o.payment_method ? t(`dispatch.payment.${o.payment_method}`, o.payment_method) : '';
  const hasMoney = m.cash > 0 || m.fee > 0 || unpriced;
  const cell = (key, label, value, cls = '') => (
    <span key={key} className={`dv-sum-cell${cls ? ` ${cls}` : ''}`}><small>{label}</small><b>{value}</b></span>
  );
  const sumTitle = [
    m.cash > 0 ? `${t('payouts.col.cod', 'COD')} ${withCur(m.cash)}` : payWord,
    unpriced ? t('dispatch.stats_unpriced', 'Unpriced') : `${t('common.fee', 'Fee')} ${withCur(m.fee)}`,
    m.vat > 0 ? `${t('orderDetail.fin.vat', 'VAT')} ${withCur(m.vat)}` : '',
    m.total > 0 ? `${t('common.total', 'Total')} ${withCur(m.total)}` : '',
  ].filter(Boolean).join(' · ');

  // The card's foot, under the money: the driver (In progress), the service, waits and the due time, with the Assign
  // button at its end (the due time then joins the start), so the button never covers the route or the money.
  const meta = [];
  if (group === 'active' && o.driver_name) meta.push(<span key="d" className="dv-card-driver"><DeliveryTruck width={12} height={12} aria-hidden="true" />{o.driver_name}</span>);
  if (!hasMoney && payWord) meta.push(<span key="p">{payWord}</span>);
  if (SERVICE.includes(o.order_type)) meta.push(<span key="s">{t(`rpt.order_type.${o.order_type}`, o.order_type)}</span>);
  if (o.waits_for_zone_driver) meta.push(<span key="z" className="is-warn">{t('liveMap.room.orders.zone_wait', 'Waiting for a zone driver')}</span>);
  const dueEl = due ? <span key="t" className={`dv-card-due${late ? ' is-late' : ''}`}>{t('dispatch.v2.due', { time: due, defaultValue: 'Due {{time}}' })}</span> : null;
  if (dueEl && onAssign) meta.push(dueEl);
  const dots = (list) => list.map((x, i) => (i ? [<i key={`s${i}`} aria-hidden="true">·</i>, x] : x));

  return (
    <div id={`dv-card-${o.id}`} className={`dv-card${selected ? ' is-selected' : ''}${open ? ' is-open' : ''}${hover ? ' is-hover' : ''}`}
      onMouseEnter={() => onHover(o.id)} onMouseLeave={() => onHover(null)}>
      <input type="checkbox" className="dv-card-check" checked={selected} onChange={() => onToggle(o.id)}
        aria-label={t('orders.table.select_order', 'Select {{number}}', { number: o.order_number || o.id })} />
      <button type="button" className="dv-card-main has-foot" onClick={() => onOpen(o, group)} onFocus={() => onHover(o.id)} onBlur={() => onHover(null)}
        aria-current={open ? 'true' : undefined}>
        <span className="dv-card-r1">
          <span className="dv-card-no">
            {n ? <span className="dv-pinno" title={t('liveMap.room.orders.pin_label', { n, defaultValue: 'Pin {{n}} on the map' })}>{n}</span> : null}
            <bdi dir="ltr">{o.order_number || `#${o.id}`}</bdi>
          </span>
          {pill}
        </span>
        <span className="dv-card-r2">
          <span className="dv-ell">{merchant}</span>
          {area && <><NavArrowRight className="dv-flip" width={13} height={13} aria-hidden="true" /><span className="dv-ell">{area}</span></>}
        </span>
        {hasMoney && (
          <span className="dv-card-sum" title={sumTitle}>
            {m.cash > 0
              ? cell('c', t('payouts.col.cod', 'COD'), <bdi dir="ltr">{fmtMoney(m.cash)}</bdi>)
              : cell('c', t('orderDetail.payment', 'Payment'), payWord || t('dispatch.payment.prepaid', 'Prepaid'), 'is-muted')}
            {unpriced
              ? cell('f', t('common.fee', 'Fee'), t('dispatch.stats_unpriced', 'Unpriced'), 'is-warn')
              : cell('f', t('common.fee', 'Fee'), <bdi dir="ltr">{fmtMoney(m.fee)}</bdi>)}
            {cell('t', t('common.total', 'Total'), <bdi dir="ltr">{withCur(m.total)}</bdi>, 'is-total')}
          </span>
        )}
      </button>
      {/* The foot sits outside the card button so Assign is a real button in the line (any language's width, no overlap);
          a click elsewhere on it opens the order like the rest of the card (the keyboard has the card button) */}
      <div className="dv-card-foot" onClick={() => onOpen(o, group)}>
        <span className="dv-card-money">{dots(meta)}</span>
        {!onAssign && dueEl}
        {onAssign && (
          <button type="button" className="dv-card-assign" disabled={assigning} onClick={(e) => { e.stopPropagation(); onAssign(o); }}
            title={t('dispatch.assign_picker.button_hint', 'Choose a driver for this order')}>
            {assigning ? t('dispatch.assigning', 'Assigning...') : t('dispatch.assign_picker.assign', 'Assign')}
          </button>
        )}
      </div>
    </div>
  );
}

function FailedCard({ o, open, onOpen, lang, t }) {
  const when = o.updated_at ? fmtServerTime(o.updated_at, lang) : '';
  return (
    <div id={`dv-card-${o.id}`} className={`dv-card is-nocheck${open ? ' is-open' : ''}`}>
      <button type="button" className="dv-card-main" onClick={() => onOpen(o, 'failed')} aria-current={open ? 'true' : undefined}>
        <span className="dv-card-r1">
          <span className="dv-card-no"><bdi dir="ltr">{o.order_number || `#${o.id}`}</bdi></span>
          <Pill tone="late">{t(`dispatch.status.${o.status}`, o.status)}</Pill>
        </span>
        <span className="dv-card-r2">
          <span className="dv-ell">{o.recipient_name || merchantOf(o) || t('dispatch.v2.own_order', 'Own order')}</span>
          {(o.recipient_area || o.zone_name) && <><NavArrowRight className="dv-flip" width={13} height={13} aria-hidden="true" /><span className="dv-ell">{o.recipient_area || o.zone_name}</span></>}
        </span>
        <span className="dv-card-r3">
          <span className="dv-card-money">{o.driver_name ? <span className="dv-card-driver"><DeliveryTruck width={12} height={12} aria-hidden="true" />{o.driver_name}</span> : null}</span>
          {when && <span className="dv-card-due">{when}</span>}
        </span>
      </button>
    </div>
  );
}

/** Failed today on the board: today's failed orders as cards, each opens its panel */
export function FailedList({ orders = [], openId, onOpen }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  if (!orders.length) return <p className="dv-empty is-board">{t('dispatch.v2.no_failed', 'Nothing failed today.')}</p>;
  return (
    <div className="dv-failed-grid">
      {orders.map(o => <FailedCard key={o.id} o={o} open={String(openId) === String(o.id)} onOpen={onOpen} lang={lang} t={t} />)}
    </div>
  );
}

function DriverCard({ d, open, live, cur, onDriver, t }) {
  const av = d._av || {};
  const seen = live?.last_ping ? timeAgo(live.last_ping, t) : '';
  const sub = [av.label, t('dispatch.active_count', { count: Number(d.active_orders) || 0, defaultValue: '{{count}} active' }), zoneLabel(d, t)].filter(Boolean).join(' · ');
  const cash = Number(d.cash_held) || 0;
  return (
    <button type="button" id={`dv-driver-${d.id}`} className={`dv-dcard${open ? ' is-open' : ''}${av.assignable === false ? ' is-blocked' : ''}`}
      onClick={() => onDriver(d)} title={av.assignable === false ? av.reason : undefined} aria-current={open ? 'true' : undefined}>
      <span className="dv-dcard-av" aria-hidden="true">{initials(d.full_name)}<i style={{ background: av.dot || '#94a3b8' }} /></span>
      <span className="dv-dcard-main">
        <b className="dv-ell">{d.full_name}</b>
        <span className="dv-ell">{sub}</span>
        {seen && <span className="dv-dcard-seen">{t('dispatch.v2.seen', { ago: seen, defaultValue: 'Seen {{ago}}' })}</span>}
        {av.assignable === false && av.state !== 'available' && av.reason && <span className="dv-dcard-why" style={{ color: av.color }}>{av.reason}</span>}
      </span>
      {cash > 0 && (
        <span className="dv-dcard-end">
          <small>{t('dispatch.v2.cash_held', 'Cash held')}</small>
          <b>{`${cur} ${fmtMoney(cash)}`.trim()}</b>
        </span>
      )}
    </button>
  );
}

export default function OrderList({
  mode = 'orders', tab, onTab, waiting = [], moving = [], drivers = [], failed = [], pinNo,
  nowWall, cur = '', search, onSearch, onSearchEnter, driverSearch, onDriverSearch,
  selectedIds, onToggle, onToggleAll, openId, hoverId, onHover, onOpen, onAssign, assigningId,
  onAutoAssignAll, autoAllBusy = false, autoAllCount = 0,
  driverId, onDriver, liveById = {}, hubLine = null, loading = false,
  limit = {}, onMore,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language || 'en';
  const onDrivers = mode === 'orders' && tab === 'drivers';
  const list = tab === 'active' ? moving : waiting;
  const shown = list.slice(0, limit[tab] || 20);
  const allOn = list.length > 0 && list.every(o => selectedIds.has(o.id));
  const tabs = [
    { key: 'unassigned', label: t('dispatch.stats_unassigned', 'Unassigned'), n: waiting.length },
    { key: 'active', label: t('dispatch.stats_active', 'In progress'), n: moving.length },
    { key: 'drivers', label: t('dispatch.drivers_col', 'Drivers'), n: drivers.length },
  ];
  const card = (o, group) => (
    <OrderCard key={o.id} o={o} group={group} n={group === 'unassigned' ? pinNo?.get(o.id) : null} nowWall={nowWall} cur={cur} lang={lang}
      selected={selectedIds.has(o.id)} open={String(openId) === String(o.id)} hover={hoverId === o.id}
      onToggle={onToggle} onOpen={onOpen} onHover={onHover}
      onAssign={group === 'unassigned' && onAssign ? onAssign : null} assigning={assigningId === o.id} t={t} />
  );

  return (
    <section className="dv-list" aria-label={t('liveMap.room.top.orders', 'Orders')}>
      <div className="dv-list-head">
        {onDrivers
          ? <SearchBox value={driverSearch} onChange={onDriverSearch} placeholder={t('dispatch.search_drivers', 'Search drivers...')} />
          : <SearchBox value={search} onChange={onSearch} onEnter={onSearchEnter} placeholder={t('dispatch.v2.search', 'Order number, barcode, phone or name')} />}
        {hubLine}
        {mode === 'orders' ? (
          <div className="dv-subtabs" role="tablist" aria-label={t('liveMap.room.orders.tabs_label', 'Order groups')}>
            {tabs.map(x => (
              <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} className={tab === x.key ? 'on' : ''} onClick={() => onTab(x.key)}>
                <span>{x.label}</span><span className="dv-tab-n">{x.n.toLocaleString('en-US')}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="dv-subtabs is-single"><span className="on">{t('dispatch.v2.failed_today', 'Failed today')}<span className="dv-tab-n">{failed.length.toLocaleString('en-US')}</span></span></div>
        )}
        {mode === 'orders' && !onDrivers && list.length > 0 && (
          <div className="dv-selrow">
            <label className="dv-selall">
              <input type="checkbox" checked={allOn} onChange={() => onToggleAll(list)} />
              <span>{t('liveMap.room.orders.select_all', 'Select all')}</span>
            </label>
            {tab === 'unassigned' && onAutoAssignAll && autoAllCount > 0 && (
              <button type="button" className="dv-link" onClick={onAutoAssignAll} disabled={autoAllBusy} title={t('liveMap.room.orders.auto_title', 'Assign a driver automatically')}>
                <Flash width={14} height={14} aria-hidden="true" />
                {autoAllBusy ? t('liveMap.room.orders.auto_all_busy', 'Assigning orders') : t('liveMap.room.orders.auto_all', { count: autoAllCount, defaultValue: 'Auto assign all {{count}}' })}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="dv-list-body">
        {loading ? (
          [1, 2, 3, 4].map(i => <div key={i} className="dv-card-sk" aria-hidden="true" />)
        ) : mode === 'failed' ? (
          failed.length ? failed.map(o => <FailedCard key={o.id} o={o} open={String(openId) === String(o.id)} onOpen={onOpen} lang={lang} t={t} />)
            : <p className="dv-empty">{t('dispatch.v2.no_failed', 'Nothing failed today.')}</p>
        ) : onDrivers ? (
          drivers.length ? drivers.map(d => (
            <DriverCard key={d.id} d={d} open={String(driverId) === String(d.id)} live={liveById[d.id]} cur={cur} onDriver={onDriver} t={t} />
          )) : <p className="dv-empty">{driverSearch ? t('dispatch.no_drivers_match', 'No drivers match') : t('dispatch.v2.no_drivers', 'No drivers yet. Add them in Drivers.')}</p>
        ) : list.length ? (
          <>
            {shown.map(o => card(o, tab === 'active' ? 'active' : 'unassigned'))}
            {list.length > shown.length && (
              <button type="button" className="dv-more-btn" onClick={() => onMore(tab)}>
                <NavArrowDown width={14} height={14} aria-hidden="true" />
                {t('dispatch.v2.show_more', { shown: shown.length, total: list.length, defaultValue: 'Show more ({{shown}} of {{total}})' })}
              </button>
            )}
          </>
        ) : (
          <p className="dv-empty">
            {search ? t('dispatch.no_results', 'No matching orders found')
              : tab === 'active' ? t('liveMap.room.orders.empty_moving_title', 'Nothing on the way')
                : t('liveMap.room.orders.empty_waiting_title', 'No orders waiting')}
          </p>
        )}
      </div>
    </section>
  );
}
