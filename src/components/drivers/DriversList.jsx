/**
 * DriversList — the Drivers list with health (release 1.9a, D1; Figma RMbNWDCmzpG8aAZkVjf0zA "Simplify · Drivers" 234:2030;
 * docs/drivers-1.9a-2026-11/SPEC.md). The table (cards on phones): the driver with their photo, the vehicle as an icon,
 * now, based at, today, on time (30 days), the customers' rating, cash and papers; and the Needs attention cards above it.
 * The facts come from GET /api/drivers/health (lib/driver-health.js); without them the columns show a dash. No number
 * cards (owner, Nov 13: the Dashboard has the numbers). Icons only, Iconoir, each vehicle on a soft tile of its colour
 * (owner, Nov 14: no pictures). Styles: DriversList.css, prefix drl-.
 */
import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StarSolid, Star, MapPin, EditPencil, Notes, CheckCircle, NavArrowDown, NavArrowUp, Motorcycle, Car, Bus, Truck, Bicycle, DeliveryTruck } from 'iconoir-react';
import { fmtCurrency } from '../../utils/currency';
import { parseServerDate, formatServerDate } from '../../lib/dates';
import { zoneLabel } from '../../lib/zoneRule';
import './DriversList.css';

const VEHICLE_EN = { motorcycle: 'Motorcycle', car: 'Car', van: 'Van', truck: 'Truck', bicycle: 'Bicycle' };
// One Iconoir icon per vehicle on a soft tile of its colour; the initials use the same tint (owner, Nov 14: icons, no pictures)
export const VEHICLE_ICON = { motorcycle: Motorcycle, car: Car, van: Bus, truck: Truck, bicycle: Bicycle };
const AVATAR_TINT = {
  motorcycle: ['#fff1ea', '#c2410c'], car: ['#e8f0fb', '#1d4ed8'], van: ['#efeafd', '#6d28d9'],
  truck: ['#fdecec', '#b91c1c'], bicycle: ['#e7f6ef', '#047857'],
};
const STATUS_DOT = { available: '#22c55e', busy: '#ec4899', on_break: '#f59e0b', offline: '#94a3b8' };
const STATUS_EN = { available: 'Available', busy: 'Busy', on_break: 'On Break', offline: 'Offline' };
const DOC_EN = { national_id: 'ID', license: 'Licence', insurance: 'Insurance', registration: 'Registration', visa: 'Visa', other: 'Paper' };
const ROAD = new Set(['available', 'busy', 'on_break']);

export const isActiveDriver = (d) => !(d.is_active === 0 || d.is_active === false || d.is_active === '0');
export const onTheRoad = (d) => isActiveDriver(d) && ROAD.has(d.status);

/** Two initials, grapheme safe (Arabic, emoji and joined letters stay whole) */
export function initialsOf(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  const first = (w) => {
    try {
      if (typeof Intl !== 'undefined' && Intl.Segmenter) return new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(w)[Symbol.iterator]().next().value?.segment || '';
    } catch (_) { /* below */ }
    return Array.from(w)[0] || '';
  };
  return ((first(words[0] || '?') + (words.length > 1 ? first(words[words.length - 1]) : '')) || '?').toUpperCase();
}

export function VehicleIcon({ type, size = 'md' }) {
  const Icon = VEHICLE_ICON[type] || Motorcycle;
  const [bg, fg] = AVATAR_TINT[type] || AVATAR_TINT.motorcycle;
  const px = size === 'lg' ? 28 : size === 'sm' ? 18 : 20;
  return <span className={`drl-veh drl-veh--${size}`} style={{ background: bg, color: fg }} aria-hidden="true"><Icon width={px} height={px} strokeWidth={1.7} /></span>;
}

export function DriverAvatar({ driver, size = 40 }) {
  const url = driver?.photo_url || driver?.avatar_url || '';
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [url]);
  const [bg, fg] = AVATAR_TINT[driver?.vehicle_type] || AVATAR_TINT.car;
  const dot = isActiveDriver(driver || {}) ? STATUS_DOT[driver?.status] : '#cbd5e1';
  return (
    <span className="drl-avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }} aria-hidden="true">
      {url && !failed
        ? <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
        : <span className="drl-initials" style={{ background: bg, color: fg }}>{initialsOf(driver?.full_name)}</span>}
      {dot && <span className="drl-avatar-dot" style={{ background: dot }} />}
    </span>
  );
}

/** Stars, the average of rated orders and the count; "New" before the first rating (never the 5.00 a driver starts with) */
export function RatingStars({ rating, size = 13, showCount = true, stacked = false, bare = false }) {
  const { t } = useTranslation();
  if (!rating || !rating.count) return <span className="drl-new">{t('drivers.list.new', 'New')}</span>;
  const avg = Number(rating.avg) || 0;
  const filled = Math.round(avg);
  return (
    <span className={`drl-rating${avg < 4 ? ' is-low' : ''}${stacked ? ' is-stacked' : ''}`}>
      <span className="drl-stars" aria-hidden="true">
        {[1, 2, 3, 4, 5].map(i => (i <= filled
          ? <StarSolid key={i} width={size} height={size} className="on" />
          : <Star key={i} width={size} height={size} />))}
      </span>
      {!bare && <span className="drl-rating-num" aria-hidden="true"><b>{avg.toFixed(1)}</b>
        {showCount && <span className="drl-count">({Number(rating.count).toLocaleString('en-US')})</span>}</span>}
      <span className="drl-sr">{t('drivers.list.rating_aria', { avg: avg.toFixed(1), count: rating.count, defaultValue: '{{avg}} out of 5 from {{count}} ratings' })}</span>
    </span>
  );
}

/** "2 h ago" in the page's language */
function agoText(value, lang) {
  const d = parseServerDate(value);
  if (!d) return null;
  const mins = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  try {
    const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
    if (mins < 60) return rtf.format(-mins, 'minute');
    if (mins < 48 * 60) return rtf.format(-Math.round(mins / 60), 'hour');
    return rtf.format(-Math.round(mins / 1440), 'day');
  } catch (_) {
    return mins < 60 ? `${mins} min` : mins < 2880 ? `${Math.round(mins / 60)} h` : `${Math.round(mins / 1440)} d`;
  }
}

function useNarrow(max = 760) {
  const q = `(max-width: ${max}px)`;
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return undefined;
    const on = () => setNarrow(m.matches);
    on();
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, [q]);
  return narrow;
}

/** The facts of one row, worded (also the driver profile's header, release 1.9b) */
export function useRowText() {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage || i18n.language;
  const docName = (k) => t(`drivers.list.doc.${k}`, DOC_EN[k] || DOC_EN.other);
  return {
    t, lang,
    vehicle: (d) => t(`drivers.vehicle.${d.vehicle_type}`, { defaultValue: VEHICLE_EN[d.vehicle_type] || d.vehicle_type || '' }),
    status: (d) => (!isActiveDriver(d) ? t('drivers.list.switched_off', 'Switched off') : t(`drivers.status.${d.status}`, { defaultValue: STATUS_EN[d.status] || d.status })),
    nowSub: (d, h) => {
      if (!isActiveDriver(d)) return '';
      if (h?.in_hand > 0) return t('drivers.list.in_hand', { count: h.in_hand, defaultValue: 'In hand: {{count}}' });
      if (d.status === 'offline') {
        const ago = d.last_ping ? agoText(d.last_ping, lang) : null;
        return ago ? t('drivers.list.last_seen', { when: ago, defaultValue: 'Last seen {{when}}' }) : t('drivers.list.never_seen', 'App not opened yet');
      }
      if (!d.last_ping) return t('drivers.list.no_location', 'No location yet');
      return t('drivers.list.ready', 'Ready for orders');
    },
    papers: (h) => {
      const p = h?.papers;
      if (!p || !p.state) return { text: '—', tone: 'muted' };
      if (p.state === 'none') return { text: t('drivers.list.papers_none', 'None yet'), tone: 'off' };
      // The licence ended: no new orders until a new one is added (release 1.9c-b)
      if (p.licence_ended) return { text: t('drivers.list.papers_licence_ended', 'Licence ended, no orders'), tone: 'bad' };
      if (p.state === 'ok') return { text: t('drivers.list.papers_ok', 'All good'), tone: 'ok' };
      if (p.state === 'expired') return { text: t('drivers.list.papers_expired', { doc: docName(p.next?.doc_type), defaultValue: '{{doc}} expired' }), tone: 'bad' };
      return {
        text: p.next?.days === 0 ? t('drivers.list.papers_today', { doc: docName(p.next?.doc_type), defaultValue: '{{doc}} ends today' })
          : t('drivers.list.papers_in', { doc: docName(p.next?.doc_type), count: p.next?.days, defaultValue: '{{doc}} in {{count}} days' }),
        tone: 'warn',
      };
    },
    docName,
  };
}

const SORTS = ['name', 'today', 'on_time', 'rating', 'cash'];

/* A driver's other zones (several zones per driver, Nov 17 2026): GET /drivers sends zone_names, the main zone first */
export const otherZoneNames = (d) => (Array.isArray(d?.zone_names) ? d.zone_names.slice(1).filter(Boolean) : []);
/** "Marina", or "Marina +2 more" when the driver has other zones; null for No zone */
export const zoneShort = (d, t) => zoneLabel(d, t) || null;
const zoneTitle = (d) => (d?.zone_name ? [d.zone_name, ...otherZoneNames(d)].join(', ') : undefined);
/** The company's money, without ".00" on whole amounts (AED 1,200) */
const moneyOf = (v, currency) => fmtCurrency(v, currency).replace(/[.,]00(?=\D*$)/, '');

/** Rows in the chosen order: by default who is on the road first, then by name */
export function sortDrivers(rows, health, sort) {
  const h = (d) => health?.[d.id] || {};
  const rank = (d) => (!isActiveDriver(d) ? 3 : d.status === 'busy' ? 0 : d.status === 'available' ? 1 : d.status === 'on_break' ? 1.5 : 2);
  const byName = (a, b) => String(a.full_name || '').localeCompare(String(b.full_name || ''));
  const val = {
    name: () => 0,
    today: (d) => h(d).done_today ?? -1,
    on_time: (d) => h(d).on_time?.pct ?? -1,
    rating: (d) => (h(d).rating?.count ? h(d).rating.avg : -1),
    cash: (d) => h(d).cash?.held ?? 0,
  };
  const out = [...rows];
  if (!sort?.key || !SORTS.includes(sort.key)) return out.sort((a, b) => rank(a) - rank(b) || byName(a, b));
  const dir = sort.dir === 'asc' ? 1 : -1;
  if (sort.key === 'name') return out.sort((a, b) => byName(a, b) * (sort.dir === 'desc' ? -1 : 1));
  return out.sort((a, b) => (val[sort.key](a) - val[sort.key](b)) * dir || byName(a, b));
}

/** Needs attention: up to three cards, the most urgent first (cash over the limit, papers, a low rating this week) */
export function DriverAttention({ items, byId, health, currency, cashLimit, onCollect, onOpen, onShowAll }) {
  const { t, lang, docName } = useRowText();
  if (!items?.length) return null;
  const money = (v) => moneyOf(v, currency);
  const shown = items.slice(0, 3);
  const day = (s) => (s ? formatServerDate(s, { day: 'numeric', month: 'short' }, lang) : '');
  return (
    <div className="drl-alerts">
      {shown.map(a => {
        const d = byId.get(a.driver_id);
        const h = health?.[a.driver_id];
        if (!d || !h) return null;
        const name = d.full_name;
        let title; let sub = ''; let action;
        if (a.kind === 'cash') {
          title = t('drivers.list.a_cash', { name, amount: money(h.cash.held), defaultValue: '{{name}} holds {{amount}}' });
          sub = t('drivers.list.a_cash_sub', { limit: money(cashLimit), defaultValue: 'Over the {{limit}} cash limit' });
          action = <button type="button" onClick={() => onCollect(d)}>{t('drivers.list.collect', 'Collect')}</button>;
        } else if (a.kind === 'licence_ended') {
          title = t('drivers.list.a_licence', { name, defaultValue: '{{name}}: licence ended, no new orders' });
          sub = t('drivers.list.a_licence_sub', { date: day(h.papers.licence_ended), defaultValue: 'Since {{date}}. Add the new licence to give them orders again.' });
          action = <button type="button" onClick={() => onOpen(d, 'papers')}>{t('drivers.list.add_licence', 'Add licence')}</button>;
        } else if (a.kind === 'papers_expired' || a.kind === 'papers_expiring') {
          // With the licence ended it has its own card: this one names the other paper
          const n = (h.papers.licence_ended && h.papers.next_other) || h.papers.next || {};
          title = a.kind === 'papers_expired'
            ? t('drivers.list.a_expired', { name, doc: docName(n.doc_type), defaultValue: '{{name}}: {{doc}} expired' })
            : t('drivers.list.a_expiring', { name, doc: docName(n.doc_type), count: n.days, defaultValue: '{{name}}: {{doc}} ends in {{count}} days' });
          sub = a.kind === 'papers_expired'
            ? t('drivers.list.a_expired_sub', { date: day(n.expiry_date), defaultValue: 'Since {{date}}. Ask for a new copy.' })
            : t('drivers.list.a_expiring_sub', { date: day(n.expiry_date), defaultValue: 'On {{date}}. Ask for the new one.' });
          action = <button type="button" onClick={() => onOpen(d, 'profile')}>{t('drivers.list.open', 'Open')}</button>;
        } else {
          const low = h.rating.last_low || {};
          title = t('drivers.list.a_low', { name, count: low.stars || 1, defaultValue: '{{name}} got a {{count}} star rating' });
          sub = low.comment ? `“${low.comment.length > 80 ? `${low.comment.slice(0, 80)}…` : low.comment}”`
            : t('drivers.list.a_low_sub', { number: low.order_number || '', defaultValue: 'Order {{number}}, this week' });
          action = <button type="button" onClick={() => onOpen(d, 'reviews')}>{t('drivers.list.see_review', 'See review')}</button>;
        }
        return (
          <div key={`${a.kind}-${a.driver_id}`} className={`drl-alert is-${a.kind}`}>
            <div className="drl-alert-text"><b>{title}</b>{sub && <span dir="auto">{sub}</span>}</div>
            <div className="drl-alert-act">{action}</div>
          </div>
        );
      })}
      {items.length > 3 && (
        <button type="button" className="drl-alerts-more" onClick={onShowAll}>
          {t('drivers.list.more_attention', { count: items.length - 3, defaultValue: '{{count}} more need attention' })}
        </button>
      )}
    </div>
  );
}

function SortTh({ k, label, sort, onSort, className = '' }) {
  const on = sort?.key === k;
  const Icon = on && sort.dir === 'asc' ? NavArrowUp : NavArrowDown;
  return (
    <th className={className} aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`drl-sort${on ? ' on' : ''}`} onClick={() => onSort(k)}>
        {label}<Icon width={13} height={13} aria-hidden="true" />
      </button>
    </th>
  );
}

/**
 * The table, or cards on phones. Props: rows (already filtered and sorted), health (id → facts), currency, sort,
 * onSort(key), selectedIds, onToggle(id), onToggleAll(ids), onOpen(driver, tab), onEdit, onMove, onRunSheet,
 * onStatus(id, status), statusOptions [[key, label]], footer (node under the rows)
 */
export default function DriversTable({ rows, health, currency, sort, onSort, selectedIds, onToggle, onToggleAll,
  onOpen, onEdit, onMove, onRunSheet, onStatus, statusOptions, footer }) {
  const x = useRowText();
  const { t } = x;
  const narrow = useNarrow();
  const money = (v) => moneyOf(v, currency);
  const allIds = rows.map(d => d.id);
  const allOn = allIds.length > 0 && allIds.every(id => selectedIds.includes(id));

  const cells = (d) => {
    const h = health?.[d.id];
    const active = isActiveDriver(d);
    const today = h ? (h.given_today > 0
      ? { main: t('drivers.list.of', { done: h.done_today, given: h.given_today, defaultValue: '{{done}} of {{given}}' }), pct: Math.round((h.done_today / h.given_today) * 100) }
      : { main: null }) : { main: '—' };
    const onTime = h?.on_time?.pct;
    const papers = x.papers(h);
    return { h, active, today, onTime, papers };
  };

  const statusSelect = (d) => (
    <select className="drl-status" value={d.status} aria-label={t('drivers.list.change_status', { name: d.full_name, defaultValue: 'Status of {{name}}' })}
      onClick={e => e.stopPropagation()} onChange={e => { e.stopPropagation(); onStatus(d.id, e.target.value); }}>
      {statusOptions.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
    </select>
  );

  if (narrow) {
    return (
      <div className="drl-cards">
        {rows.map(d => {
          const { h, active, today, onTime, papers } = cells(d);
          return (
            <article key={d.id} className={`drl-cardrow${active ? '' : ' is-off'}${selectedIds.includes(d.id) ? ' is-sel' : ''}`}
              tabIndex={0} onClick={() => onOpen(d)} onKeyDown={e => { if (e.key === 'Enter') onOpen(d); }}>
              <div className="drl-cardrow-top">
                <label className="drl-check" onClick={e => e.stopPropagation()}>
                  <input type="checkbox" checked={selectedIds.includes(d.id)} onChange={() => onToggle(d.id)}
                    aria-label={t('drivers.select_driver_aria', { name: d.full_name, defaultValue: 'Select {{name}}' })} />
                </label>
                <DriverAvatar driver={d} size={44} />
                <div className="drl-who">
                  <b className="drl-name">{d.full_name}</b>
                  <span className="drl-sub"><span className="drl-dot" style={{ background: active ? STATUS_DOT[d.status] : '#cbd5e1' }} />{x.status(d)}{x.nowSub(d, h) ? ` · ${x.nowSub(d, h)}` : ''}</span>
                </div>
                <VehicleIcon type={d.vehicle_type} size="sm" />
              </div>
              <dl className="drl-facts">
                <div><dt>{t('drivers.list.c_today', 'Today')}</dt><dd>{today.main ?? <span className="drl-muted">{t('drivers.list.none_today', 'None yet')}</span>}</dd></div>
                <div><dt>{t('drivers.list.c_on_time', 'On time')}</dt><dd className={onTime != null && onTime < 85 ? 'is-bad' : ''}>{onTime != null ? `${onTime}%` : '—'}</dd></div>
                <div><dt>{t('drivers.list.c_rating', 'Rating')}</dt><dd>{h ? <RatingStars rating={h.rating} size={11} showCount={false} /> : '—'}</dd></div>
                <div><dt>{t('drivers.list.c_cash', 'Cash')}</dt><dd className={h?.cash?.over ? 'is-bad' : ''}>{h?.cash?.held > 0 ? money(h.cash.held) : <span className="drl-muted">{t('drivers.list.cash_none', 'None')}</span>}</dd></div>
              </dl>
              <div className="drl-cardrow-foot">
                <span className="drl-sub" title={zoneTitle(d)}><MapPin width={13} height={13} aria-hidden="true" /> {zoneShort(d, t) || t('drivers.zone_history.no_zone', 'No zone')}{d.vehicle_plate ? <> · <bdi dir="ltr">{d.vehicle_plate}</bdi></> : null}</span>
                <span className={`drl-chip is-${papers.tone}`}>{papers.text}</span>
              </div>
            </article>
          );
        })}
        {footer}
      </div>
    );
  }

  return (
    <div className="drl-card">
      <div className="drl-scroll">
        <table className="drl-table">
          <thead>
            <tr>
              <th className="drl-c-check">
                <input type="checkbox" checked={allOn} onChange={() => onToggleAll(allOn ? [] : allIds)}
                  aria-label={t('drivers.select_all_visible', 'Select all visible')} />
              </th>
              <SortTh k="name" label={t('drivers.list.c_driver', 'Driver')} sort={sort} onSort={onSort} />
              <th>{t('drivers.list.c_vehicle', 'Vehicle')}</th>
              <th>{t('drivers.list.c_now', 'Now')}</th>
              <th className="drl-c-based">{t('drivers.list.c_based', 'Based at')}</th>
              <SortTh k="today" label={t('drivers.list.c_today', 'Today')} sort={sort} onSort={onSort} />
              <SortTh k="on_time" label={t('drivers.list.c_on_time', 'On time')} sort={sort} onSort={onSort} />
              <SortTh k="rating" label={t('drivers.list.c_rating', 'Rating')} sort={sort} onSort={onSort} />
              <SortTh k="cash" label={t('drivers.list.c_cash', 'Cash')} sort={sort} onSort={onSort} />
              <th>{t('drivers.list.c_papers', 'Papers')}</th>
              <th className="drl-c-act"><span className="drl-sr">{t('common.actions', 'Actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(d => {
              const { h, active, today, onTime, papers } = cells(d);
              const nowSub = x.nowSub(d, h);
              return (
                <tr key={d.id} tabIndex={0} className={`${active ? '' : 'is-off'}${selectedIds.includes(d.id) ? ' is-sel' : ''}`}
                  onClick={() => onOpen(d)} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(d); }}>
                  <td className="drl-c-check" onClick={e => e.stopPropagation()}>
                    <input type="checkbox" checked={selectedIds.includes(d.id)} onChange={() => onToggle(d.id)}
                      aria-label={t('drivers.select_driver_aria', { name: d.full_name, defaultValue: 'Select {{name}}' })} />
                  </td>
                  <td>
                    <div className="drl-driver">
                      <DriverAvatar driver={d} />
                      <div className="drl-who">
                        <b className="drl-name">{d.full_name}</b>
                        <span className="drl-sub"><bdi dir="ltr">{d.phone}</bdi></span>
                        <span className="drl-sub drl-zone-inline" title={zoneTitle(d)}><MapPin width={12} height={12} aria-hidden="true" />{zoneShort(d, t) || t('drivers.zone_history.no_zone', 'No zone')}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <div className="drl-vehicle">
                      <VehicleIcon type={d.vehicle_type} />
                      <div className="drl-who">
                        <span className="drl-v-name">{x.vehicle(d)}</span>
                        {d.vehicle_plate && <span className="drl-sub"><bdi dir="ltr">{d.vehicle_plate}</bdi></span>}
                      </div>
                    </div>
                  </td>
                  <td>
                    {active ? statusSelect(d) : <span className="drl-off">{x.status(d)}</span>}
                    {nowSub && <span className="drl-sub">{nowSub}</span>}
                  </td>
                  <td className="drl-c-based">
                    <span className="drl-v-name">{d.zone_name || <span className="drl-muted">{t('drivers.zone_history.no_zone', 'No zone')}</span>}</span>
                    {otherZoneNames(d).length > 0 && (
                      <span className="drl-sub drl-also" title={zoneTitle(d)}>{t('drivers.list.also_zones', { zones: otherZoneNames(d).join(', '), defaultValue: 'Also {{zones}}' })}</span>
                    )}
                    {d.return_zone_name && <span className="drl-sub">{t('drivers.list.returns_to', { zone: d.return_zone_name, defaultValue: 'Returns to {{zone}}' })}</span>}
                  </td>
                  <td>
                    {today.main === null ? <span className="drl-muted">{t('drivers.list.none_today', 'None yet')}</span> : <span className="drl-v-name">{today.main}</span>}
                    {today.pct != null && <span className="drl-prog" aria-hidden="true"><span style={{ width: `${Math.min(100, today.pct)}%` }} /></span>}
                  </td>
                  <td>
                    {onTime != null
                      ? <><span className={`drl-v-name${onTime < 85 ? ' is-bad' : ''}`}>{onTime}%</span><span className="drl-sub">{t('drivers.list.on_time_n', { n: h.on_time.delivered, defaultValue: '{{n}} delivered' })}</span></>
                      : <span className="drl-muted">—</span>}
                  </td>
                  <td>{h ? <RatingStars rating={h.rating} size={12} stacked /> : <span className="drl-muted">—</span>}</td>
                  <td>
                    {h?.cash?.held > 0
                      ? <><span className={`drl-v-name${h.cash.over ? ' is-bad' : ''}`}>{money(h.cash.held)}</span>{h.cash.over && <span className="drl-sub is-bad">{t('drivers.list.over_limit', 'Over the limit')}</span>}</>
                      : <span className="drl-muted">{h ? t('drivers.list.cash_none', 'None') : '—'}</span>}
                  </td>
                  <td><span className={`drl-chip is-${papers.tone}`}>{papers.text}</span></td>
                  <td className="drl-c-act" onClick={e => e.stopPropagation()}>
                    <span className="drl-acts">
                      <button type="button" title={t('common.edit')} aria-label={`${t('common.edit')}: ${d.full_name}`} onClick={() => onEdit(d)}><EditPencil width={15} height={15} /></button>
                      {active && <button type="button" title={t('drivers.move.title', 'Move to zone')} aria-label={`${t('drivers.move.title', 'Move to zone')}: ${d.full_name}`} onClick={() => onMove(d)}><MapPin width={15} height={15} /></button>}
                      {active && <button type="button" title={t('runSheet.button', 'Run sheet')} aria-label={`${t('runSheet.button', 'Run sheet')}: ${d.full_name}`} onClick={() => onRunSheet(d)}><Notes width={15} height={15} /></button>}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}

export { moneyOf };

/** Nothing on a tab or after filters: a short line; the first driver: the icons and the two ways in */
export function DriversEmpty({ kind, onAdd, onImport, onClear }) {
  const { t } = useTranslation();
  if (kind === 'first') {
    return (
      <div className="drl-first">
        <span className="drl-first-icons" aria-hidden="true">
          {['motorcycle', 'car', 'van'].map(v => <VehicleIcon key={v} type={v} size="lg" />)}
        </span>
        <h3>{t('drivers.list.first_title', 'Add your first driver')}</h3>
        <p>{t('drivers.list.first_body', 'Drivers sign in to the Traseallo Driver app with the login you create here, then take orders, share their location and collect cash.')}</p>
        <div className="drl-first-acts">
          <button type="button" className="drl-btn primary" onClick={onAdd}>{t('drivers.add_driver', 'Add driver')}</button>
          <button type="button" className="drl-btn" onClick={onImport}>{t('drivers.list.import', 'Import')}</button>
        </div>
      </div>
    );
  }
  const text = {
    attention: t('drivers.list.empty_attention', 'Nothing needs your attention. Every driver looks good.'),
    road: t('drivers.list.empty_road', 'No driver is on the road right now.'),
    inactive: t('drivers.list.empty_inactive', 'No switched off drivers.'),
    filtered: t('drivers.list.empty_filtered', 'No driver matches these filters.'),
  }[kind] || t('drivers.list.empty_filtered', 'No driver matches these filters.');
  return (
    <div className="drl-empty">
      {kind === 'attention' && <CheckCircle width={22} height={22} aria-hidden="true" />}
      <span>{text}</span>
      {kind === 'filtered' && onClear && <button type="button" onClick={onClear}>{t('common.clear', 'Clear')}</button>}
    </div>
  );
}
