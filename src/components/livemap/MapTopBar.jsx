/**
 * MapTopBar: the live map's page toolbar, a 60px white bar under the shell top bar.
 *
 *   [Orders 4 | Drivers 2 | Routes]  [Search orders and drivers]   [All days v] [All places v] [select on map] (Live) [+ New order]
 *
 * The From filter ("All places") shows only when the page passes more than two choices (all places, the main
 * address and at least one pickup place). The city filter (CityFilter, Nov 16 2026) shows when the page passes onCity
 * and the company has cities; on phones it becomes an icon button like the other two.
 *
 * Narrow bars give way one step at a time. The steps follow the bar's own width, not the window, because
 * the shell sidebar (full, rail or none) changes how much room the bar gets at one window size:
 *   1  below 1100px  the live status hides
 *   2  below  900px  the search collapses to an icon that opens the field over the bar
 *   3  below  600px  the panel switch shows icons only (labels stay for screen readers)
 *   4  below  600px  New order shows only the plus icon (aria-label stays)
 *   5  below  440px  tighter gaps, the day and From filters drop their icons and may shrink
 * The row is also measured: while it still overflows (a sidebar leaves less room, a longer translation,
 * a bigger badge) the bar takes the next step. In English that turns the panel switch to icons below
 * about 750px of bar. A resize, a content change (badge, live text, buttons, language) or a web font
 * arriving starts again from the width's own step, so the bar also steps back when room returns.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  Package, DeliveryTruck, PathArrow, Search, Xmark, Calendar, NavArrowDown, NavArrowLeft, Pentagon, Plus, Building,
} from 'iconoir-react';
import { formatServerDate } from '../../lib/dates';
import CityFilter from '../CityFilter';
import './lv-top.css';

const PANELS = [
  { key: 'orders', Icon: Package, labelKey: 'liveMap.room.top.orders', labelDefault: 'Orders' },
  { key: 'drivers', Icon: DeliveryTruck, labelKey: 'liveMap.room.top.drivers', labelDefault: 'Drivers' },
  { key: 'routes', Icon: PathArrow, labelKey: 'liveMap.room.top.routes', labelDefault: 'Routes' },
];

/** Seconds between polls while the socket is down (useLiveDrivers polls every 10 s then, 15 s when connected) */
const POLL_SECONDS_DISCONNECTED = 10;

const asCount = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const badgeText = (n) => (n > 99 ? '99+' : String(n));
/** How many characters a badge takes (0 when it is hidden): what changes its width */
const badgeSize = (n) => (n > 0 ? badgeText(n).length : 0);

/** Bar widths below which one more compact step applies (see the header comment) */
const STEP_WIDTHS = [1100, 900, 600, 600, 440];
const MAX_STEP = STEP_WIDTHS.length;
const stepForWidth = (w) => (w > 0 ? STEP_WIDTHS.filter((x) => w < x).length : 0);

export default function MapTopBar({
  panel = null,
  onPanel,
  counts,
  search = '',
  onSearch,
  day = 'all',
  onDay,
  from = 'all',
  onFrom,
  fromOptions = [],
  city = '',
  onCity,
  lassoOn = false,
  onLasso,
  onNewOrder,
  canCreate = true,
  live,
  canAssign = true,
}) {
  const { t, i18n } = useTranslation();
  const [searchOpen, setSearchOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [fitPass, setFitPass] = useState(0);
  const passRef = useRef(0);
  const barRef = useRef(null);
  const rowRef = useRef(null);
  const widthRef = useRef(0);
  const inputRef = useRef(null);
  const toggleRef = useRef(null);
  const wrapRef = useRef(null);
  const refocusToggle = useRef(false);
  const inputId = useId();

  const text = search == null ? '' : String(search);

  // Start again from the step the width asks for; the overflow check below takes it further if needed.
  // It leaves searchOpen alone: that follows the field's focus (below), and on a wide bar it changes
  // nothing on screen, so someone typing keeps the field while the bar refits around it.
  const refit = (width) => {
    widthRef.current = width;
    const base = stepForWidth(width);
    setStep(base);
    passRef.current += 1;
    setFitPass(passRef.current);
  };

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return undefined;
    refit(Math.round(bar.clientWidth));
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect?.width ?? bar.clientWidth);
      if (!w || w === widthRef.current) return;
      // Synchronous, so the bar never paints a frame with its controls clipped
      flushSync(() => refit(w));
    });
    ro.observe(bar);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Web fonts (Poppins, Cairo) can arrive after the first measure and widen every label
  useEffect(() => {
    const fonts = typeof document !== 'undefined' ? document.fonts : null;
    if (!fonts) return undefined;
    let alive = true;
    const again = () => { if (alive && barRef.current) refit(Math.round(barRef.current.clientWidth)); };
    if (fonts.status !== 'loaded' && fonts.ready) fonts.ready.then(again, () => {});
    if (fonts.addEventListener) fonts.addEventListener('loadingdone', again);
    return () => {
      alive = false;
      if (fonts.removeEventListener) fonts.removeEventListener('loadingdone', again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lang = i18n.language;

  // Closing the narrow search with Esc or the back button returns focus to the icon
  useEffect(() => {
    if (searchOpen || !refocusToggle.current) return;
    refocusToggle.current = false;
    toggleRef.current?.focus();
  }, [searchOpen]);

  // Focus inside the tap itself: iOS only opens the keyboard for a focus() made during the gesture
  const openSearch = () => {
    flushSync(() => setSearchOpen(true));
    inputRef.current?.focus();
  };

  const closeSearch = (refocus) => {
    refocusToggle.current = !!refocus;
    setSearchOpen(false);
  };

  const onSearchKeyDown = (e) => {
    if (e.key !== 'Escape') return;
    if (text) {
      e.preventDefault();
      e.stopPropagation();
      onSearch?.('');
      return;
    }
    // Only the narrow search closes on Esc; on a wide bar an empty field lets Esc through (the lasso uses it)
    if (searchOpen && step >= 2) {
      e.preventDefault();
      e.stopPropagation();
      closeSearch(true);
    }
  };

  // The narrow search closes when focus leaves it (the text stays; the icon shows a dot while it filters)
  const onSearchBlur = (e) => {
    if (!searchOpen) return;
    if (e.relatedTarget && wrapRef.current?.contains(e.relatedTarget)) return;
    closeSearch(false);
  };

  const clearSearch = () => {
    onSearch?.('');
    inputRef.current?.focus();
  };

  // Safari does not focus buttons on click, so the field's blur would close the narrow search before
  // the click on Clear or Close lands; keeping the focus in the field avoids that
  const keepFieldFocus = (e) => e.preventDefault();

  // Live status
  let liveState = null;
  if (live) liveState = live.failed ? 'failed' : live.connected ? 'live' : 'polling';
  let liveText = '';
  if (liveState === 'failed') liveText = t('liveMap.room.top.failed', "Could not refresh");
  else if (liveState === 'live') liveText = t('liveMap.room.top.live', 'Live');
  else if (liveState === 'polling') {
    liveText = t('liveMap.room.top.polling', {
      seconds: asCount(live.pollSeconds) || POLL_SECONDS_DISCONNECTED,
      defaultValue: 'Updating every {{seconds}} s',
    });
  }
  const updatedAt = live?.lastUpdate
    ? formatServerDate(live.lastUpdate, { hour: '2-digit', minute: '2-digit', second: '2-digit' }, i18n.language)
    : '';
  const liveTitle = updatedAt
    ? t('liveMap.room.top.last_update', { time: updatedAt, defaultValue: 'Last update {{time}}' })
    : liveText;

  const waiting = asCount(counts?.waiting);
  const onDuty = asCount(counts?.onDuty);
  const searchLabel = t('liveMap.room.top.search_placeholder', 'Search orders and drivers');
  const toggleLabel = text
    ? t('liveMap.room.top.search_active', { text, defaultValue: 'Search: {{text}}' })
    : searchLabel;
  const closeLabel = t('liveMap.room.top.close_search', 'Close search');
  const clearLabel = t('liveMap.room.top.clear_search', 'Clear search');
  const dayLabel = t('liveMap.room.top.day_label', 'Day');
  const lassoLabel = t('liveMap.room.top.lasso', 'Select on map');
  const newLabel = t('liveMap.room.top.new_order', 'New order');

  const showLasso = !!(canAssign && onLasso);
  const showNew = !!(canCreate && onNewOrder);

  // From: all places, the main address, then each pickup place (the page builds the list)
  const fromList = (Array.isArray(fromOptions) ? fromOptions : [])
    .filter((o) => o && o.value != null)
    .map((o) => ({ value: String(o.value), label: o.label == null ? '' : String(o.label) }));
  const showFrom = fromList.length > 2;
  const fromValue = fromList.some((o) => o.value === String(from)) ? String(from) : 'all';
  const fromLabel = t('liveMap.room.top.from_label', 'Sent from');
  const fromTitle = fromList.find((o) => o.value === fromValue)?.label || '';
  const showCity = !!onCity;

  // Start again from the width's own step whenever the row's content changes width (a badge shows or
  // grows, the live text changes, a button shows or hides, another language). The overflow check below
  // only ever adds steps, so without this the bar could not step back once there is room again (the
  // live status stayed hidden after the first, longer "Updating every 10 s" text gave way to "Live").
  const fitKey = [
    badgeSize(waiting), badgeSize(onDuty), liveText, showLasso, showNew, lang,
    showFrom ? fromList.map((o) => o.label).join('|') : '',
    showCity ? `city:${city}` : '',
  ].join('|');
  const firstFitKey = useRef(true);
  useLayoutEffect(() => {
    if (firstFitKey.current) { firstFitKey.current = false; return; }
    if (barRef.current) refit(Math.round(barRef.current.clientWidth));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  // One more step while the row still overflows, measured after each refit and each step
  useLayoutEffect(() => {
    // A refit queued in this commit renders first; measure after it
    if (passRef.current !== fitPass) return;
    const row = rowRef.current;
    if (!row || step >= MAX_STEP) return;
    if (row.scrollWidth - row.clientWidth > 1) setStep((s) => Math.min(MAX_STEP, s + 1));
  }, [fitPass, step]);

  let fitClass = '';
  for (let i = 1; i <= step; i += 1) fitClass += ` lv-top--s${i}`;

  return (
    <div ref={barRef} className={`lv-top${fitClass}`}>
      <div ref={rowRef} className="lv-top-in">
        <div
          className="lv-top-seg"
          role="group"
          aria-label={t('liveMap.room.top.panel_switch', 'Side panel')}
          data-tour="panel-switch"
        >
          {PANELS.map(({ key, Icon, labelKey, labelDefault }) => {
            const active = panel === key;
            const label = t(labelKey, labelDefault);
            const n = key === 'orders' ? waiting : key === 'drivers' ? onDuty : 0;
            const srCount = key === 'orders'
              ? t('liveMap.room.top.waiting_count', { count: n, defaultValue: '{{count}} waiting' })
              : t('liveMap.room.top.on_duty_count', { count: n, defaultValue: '{{count}} on duty' });
            return (
              <button
                key={key}
                type="button"
                className={`lv-seg-btn lv-top-seg-btn${active ? ' is-active' : ''}`}
                aria-pressed={active}
                title={label}
                onClick={() => onPanel?.(active ? null : key)}
              >
                <Icon className="lv-top-seg-icon" width={18} height={18} aria-hidden="true" />
                <span className="lv-top-seg-label">{label}</span>
                {n > 0 && (
                  <>
                    <span className={`lv-top-badge lv-top-badge--${key}`} aria-hidden="true">{badgeText(n)}</span>
                    <span className="sr-only">{` ${srCount}`}</span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        <button
          ref={toggleRef}
          type="button"
          className="lv-iconbtn lv-top-search-toggle"
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-expanded={searchOpen}
          aria-controls={inputId}
          onClick={openSearch}
        >
          <Search width={20} height={20} aria-hidden="true" />
          {text ? <span className="lv-top-search-dot" aria-hidden="true" /> : null}
        </button>

        <div
          ref={wrapRef}
          className={`lv-top-search${searchOpen ? ' is-open' : ''}`}
          role="search"
          onBlur={onSearchBlur}
        >
          <button
            type="button"
            className="lv-iconbtn lv-top-search-close"
            aria-label={closeLabel}
            title={closeLabel}
            onMouseDown={keepFieldFocus}
            onClick={() => closeSearch(true)}
          >
            <NavArrowLeft className="lv-top-flip" width={20} height={20} aria-hidden="true" />
          </button>
          <div className="lv-top-field">
            <Search className="lv-top-field-icon" width={18} height={18} aria-hidden="true" />
            <input
              ref={inputRef}
              id={inputId}
              type="search"
              className={`lv-top-input${text ? ' has-value' : ''}`}
              value={text}
              onChange={(e) => onSearch?.(e.target.value)}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={onSearchKeyDown}
              placeholder={searchLabel}
              aria-label={searchLabel}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
            />
            {text ? (
              <button
                type="button"
                className="lv-top-clear"
                aria-label={clearLabel}
                title={clearLabel}
                onMouseDown={keepFieldFocus}
                onClick={clearSearch}
              >
                <Xmark width={16} height={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        <div className={`lv-top-end${showFrom || showCity ? ' has-from' : ''}`}>
          <div className={`lv-top-day${day === 'today' ? ' is-set' : ''}`}>
            <Calendar className="lv-top-day-icon" width={16} height={16} aria-hidden="true" />
            <select
              className="lv-top-day-select"
              value={day === 'today' ? 'today' : 'all'}
              onChange={(e) => onDay?.(e.target.value)}
              aria-label={dayLabel}
              title={dayLabel}
            >
              <option value="all">{t('liveMap.room.top.day_all', 'All days')}</option>
              <option value="today">{t('liveMap.room.top.day_today', 'Today')}</option>
            </select>
            <NavArrowDown className="lv-top-day-caret" width={14} height={14} aria-hidden="true" />
          </div>

          {/* Same look and phone rules as the day select (lv-top-day), with a max width */}
          {showFrom ? (
            <div className={`lv-top-day lv-top-from${fromValue !== 'all' ? ' is-set' : ''}`}>
              <Building className="lv-top-day-icon" width={16} height={16} aria-hidden="true" />
              <select
                className="lv-top-day-select lv-top-from-select"
                value={fromValue}
                onChange={(e) => onFrom?.(e.target.value)}
                aria-label={fromLabel}
                title={fromValue === 'all' ? fromLabel : t('liveMap.room.top.from_title', { place: fromTitle, defaultValue: 'Sent from {{place}}' })}
              >
                {fromList.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              <NavArrowDown className="lv-top-day-caret" width={14} height={14} aria-hidden="true" />
            </div>
          ) : null}

          {showCity ? <CityFilter variant="map" value={city} onChange={onCity} /> : null}

          {showLasso ? (
            <button
              type="button"
              className={`lv-iconbtn lv-top-tool${lassoOn ? ' is-on' : ''}`}
              aria-pressed={!!lassoOn}
              aria-label={lassoLabel}
              title={lassoLabel}
              onClick={onLasso}
            >
              <Pentagon width={20} height={20} aria-hidden="true" />
            </button>
          ) : null}

          {liveState ? (
            <div className={`lv-top-live lv-top-live--${liveState}`} role="status" title={liveTitle}>
              <span className="lv-top-live-dot" aria-hidden="true" />
              <span className="lv-top-live-text">{liveText}</span>
            </div>
          ) : null}

          {showNew ? (
            <button
              type="button"
              className="lv-btn lv-btn--primary lv-top-new"
              onClick={onNewOrder}
              aria-label={newLabel}
              title={newLabel}
              data-tour="new-order"
            >
              <Plus width={18} height={18} strokeWidth={2} aria-hidden="true" />
              <span className="lv-top-new-text">{newLabel}</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
