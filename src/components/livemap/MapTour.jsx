/**
 * MapTour: a five stop tour of the live map, started from the first run popup ("See what you can do").
 *
 * Each stop points at an element the page marks with a data-tour attribute:
 *   orders-panel · panel-switch · map-controls · new-order · setup
 * A stop whose element is missing, hidden or off screen is skipped (a viewer without dispatch rights has
 * no New order button, the setup card is gone once setup is done, and so on). With no stop left the tour
 * closes itself.
 *
 * The highlighted element sits in a rounded hole cut out of a navy scrim (a huge box shadow), with a
 * small card beside it. Esc closes, the arrow keys move, and everything is measured again on resize
 * and scroll. Renders in a portal on <body> (or on the full screen element while the map is full screen).
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Xmark } from 'iconoir-react';
import useModalA11y from '../../hooks/useModalA11y';
import { isRtlLang } from '../../lib/rtl';
import './lv-firstrun.css';

const TOUR_STEPS = [
  {
    target: 'orders-panel',
    titleKey: 'firstRun.tour.orders.title', title: 'Orders waiting for a driver',
    textKey: 'firstRun.tour.orders.text', text: 'Every new order lands here and on the map. Assign one, or auto assign them all.',
  },
  {
    target: 'panel-switch',
    titleKey: 'firstRun.tour.panels.title', title: 'Orders, drivers and routes',
    textKey: 'firstRun.tour.panels.text', text: 'Switch the side panel to see your drivers, where they are and where they are heading.',
  },
  {
    target: 'map-controls',
    titleKey: 'firstRun.tour.controls.title', title: 'Your map, your way',
    textKey: 'firstRun.tour.controls.text', text: 'Change the map style, fit everything on screen, or go full screen.',
  },
  {
    target: 'new-order',
    titleKey: 'firstRun.tour.new_order.title', title: 'Create an order',
    textKey: 'firstRun.tour.new_order.text', text: 'Add an order from here. It lands in your waiting list as soon as you save it.',
  },
  {
    target: 'setup',
    // Same words as the setup card's own title (translated already)
    titleKey: 'home.setup.title', title: 'Finish setting up',
    textKey: 'firstRun.tour.setup.text', text: 'A few steps to get your first delivery out. Each one opens the right page.',
  },
];

const HOLE_PAD = 8;   // space between the element and the edge of the hole
const GAP = 14;       // space between the hole and the card
const EDGE = 12;      // the card never comes closer than this to the window edge
const FIND_RETRIES = 4;

/** True when the element is rendered, has a size and is at least partly inside the window */
function isShown(el) {
  if (!el || !el.isConnected) return false;
  if (el.getClientRects().length === 0) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  if (r.bottom <= 0 || r.right <= 0 || r.top >= window.innerHeight || r.left >= window.innerWidth) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) !== 0;
}

function findTarget(name) {
  const all = document.querySelectorAll(`[data-tour="${name}"]`);
  for (const el of all) if (isShown(el)) return el;
  return null;
}

const availableSteps = () => TOUR_STEPS.filter(s => findTarget(s.target));

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/**
 * Where the card goes: below the element, else above, else beside it (the inline end side first),
 * else on whichever of above or below has more room, overlapping the element. Always kept on screen.
 */
function placeCard(rect, w, h, rtl) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const hole = {
    top: rect.top - HOLE_PAD,
    left: rect.left - HOLE_PAD,
    right: rect.left + rect.width + HOLE_PAD,
    bottom: rect.top + rect.height + HOLE_PAD,
  };
  const room = {
    bottom: vh - hole.bottom - GAP - EDGE,
    top: hole.top - GAP - EDGE,
    right: vw - hole.right - GAP - EDGE,
    left: hole.left - GAP - EDGE,
  };
  let side;
  if (room.bottom >= h) side = 'bottom';
  else if (room.top >= h) side = 'top';
  else {
    side = (rtl ? ['left', 'right'] : ['right', 'left']).find(s => room[s] >= w);
    if (!side) side = room.bottom >= room.top ? 'bottom' : 'top';
  }
  const cx = (hole.left + hole.right) / 2;
  const cy = (hole.top + hole.bottom) / 2;
  let top;
  let left;
  if (side === 'bottom') { top = hole.bottom + GAP; left = cx - w / 2; }
  else if (side === 'top') { top = hole.top - GAP - h; left = cx - w / 2; }
  else if (side === 'right') { left = hole.right + GAP; top = cy - h / 2; }
  else { left = hole.left - GAP - w; top = cy - h / 2; }
  return {
    side,
    top: Math.round(clamp(top, EDGE, vh - h - EDGE)),
    left: Math.round(clamp(left, EDGE, vw - w - EDGE)),
  };
}

/* Where the portal goes: the full screen element while the map is full screen (anything outside it is not
   drawn then), else <body>. */
const portalHost = () => (typeof document === 'undefined' ? null : (document.fullscreenElement || document.body));
function usePortalHost() {
  const [host, setHost] = useState(portalHost);
  useEffect(() => {
    const onChange = () => setHost(portalHost());
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  return host;
}

const sameRect = (a, b) => a && b
  && a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height
  && a.vw === b.vw && a.vh === b.vh;

export default function MapTour({ open = false, onClose }) {
  const { t, i18n } = useTranslation();
  const rtl = isRtlLang(i18n.language);
  const [steps, setSteps] = useState([]);
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const [pos, setPos] = useState(null);
  // The card slides between stops, but not on its first placement (it would slide in from the corner)
  const [animate, setAnimate] = useState(false);
  const host = usePortalHost();
  const titleId = useId();
  const textId = useId();
  const nextRef = useRef(null);

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const close = useCallback(() => { closeRef.current?.(); }, []);

  const ready = open && steps.length > 0;
  const cardRef = useModalA11y(ready, close);
  const at = Math.max(0, Math.min(index, steps.length - 1));
  const step = ready ? steps[at] : null;
  const last = ready && at >= steps.length - 1;

  // On open: collect the stops that are on screen. The page may still be opening a panel, so look a few
  // more times before giving up.
  useEffect(() => {
    if (!open) {
      setSteps([]);
      setIndex(0);
      setRect(null);
      setPos(null);
      return undefined;
    }
    let tries = 0;
    let timer = 0;
    const find = () => {
      const list = availableSteps();
      if (list.length) {
        setSteps(list);
        setIndex(0);
        return;
      }
      tries += 1;
      if (tries < FIND_RETRIES) timer = window.setTimeout(find, 250);
      else close();
    };
    const raf = window.requestAnimationFrame(find);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [open, close]);

  // Measure the current stop. When its element went away, move to the next stop that is still there.
  const measure = useCallback(() => {
    if (!step) return;
    const el = findTarget(step.target);
    if (!el) {
      const list = availableSteps();
      if (!list.length) { close(); return; }
      const order = TOUR_STEPS.indexOf(step);
      let j = list.findIndex(s => TOUR_STEPS.indexOf(s) > order);
      if (j === -1) j = list.length - 1;
      setSteps(list);
      setIndex(j);
      return;
    }
    const r = el.getBoundingClientRect();
    const next = {
      top: r.top, left: r.left, width: r.width, height: r.height,
      vw: window.innerWidth, vh: window.innerHeight,
    };
    setRect(prev => (sameRect(prev, next) ? prev : next));
  }, [step, close]);

  useLayoutEffect(() => {
    if (!step) return undefined;
    measure();
    let raf = 0;
    const schedule = () => {
      window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(measure);
    };
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    const el = findTarget(step.target);
    let ro = null;
    if (el && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(el);
    }
    // Panels that slide or grow into place
    const settle = window.setTimeout(schedule, 320);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      if (ro) ro.disconnect();
      window.clearTimeout(settle);
    };
  }, [step, measure]);

  // Place the card once it has its size for this stop
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!rect || !card) return;
    const next = placeCard(rect, card.offsetWidth, card.offsetHeight, rtl);
    setPos(p => (p && p.top === next.top && p.left === next.left && p.side === next.side ? p : next));
  }, [rect, at, rtl, step, cardRef]);

  useEffect(() => {
    if (!pos) { setAnimate(false); return undefined; }
    if (animate) return undefined;
    const raf = window.requestAnimationFrame(() => setAnimate(true));
    return () => window.cancelAnimationFrame(raf);
  }, [pos, animate]);

  const goNext = useCallback(() => {
    if (!ready) return;
    if (at >= steps.length - 1) close();
    else setIndex(at + 1);
  }, [ready, at, steps.length, close]);

  const goBack = useCallback(() => {
    if (!ready) return;
    setIndex(Math.max(0, at - 1));
  }, [ready, at]);

  // Arrow keys move between stops (mirrored in Arabic and Urdu)
  useEffect(() => {
    if (!ready) return undefined;
    const onKey = (e) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
      const forward = rtl ? ['ArrowLeft', 'ArrowDown'] : ['ArrowRight', 'ArrowDown'];
      const backward = rtl ? ['ArrowRight', 'ArrowUp'] : ['ArrowLeft', 'ArrowUp'];
      if (forward.includes(e.key)) { e.preventDefault(); goNext(); }
      else if (backward.includes(e.key)) { e.preventDefault(); goBack(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ready, rtl, goNext, goBack]);

  // Keep keyboard focus on the card's main button as the stops change
  const firstFocus = useRef(true);
  useEffect(() => {
    if (!ready) { firstFocus.current = true; return; }
    if (firstFocus.current) { firstFocus.current = false; return; } // useModalA11y places the first focus
    const btn = nextRef.current;
    if (btn) {
      try { btn.focus({ preventScroll: true }); } catch { btn.focus(); }
    }
  }, [ready, at]);

  if (!ready || !step || !host) return null;

  const hole = rect ? {
    top: rect.top - HOLE_PAD,
    left: rect.left - HOLE_PAD,
    width: rect.width + HOLE_PAD * 2,
    height: rect.height + HOLE_PAD * 2,
  } : null;

  const countText = t('firstRun.tour.count', '{{n}} of {{total}}', { n: at + 1, total: steps.length });
  const closeLabel = t('firstRun.tour.close', 'Close the tour');

  return createPortal(
    <div className="lv-tour">
      {/* Catches clicks on the page behind while the tour is open */}
      <div className="lv-tour-catch" aria-hidden="true" />
      {hole
        ? <div className="lv-tour-spot" style={hole} aria-hidden="true" />
        : <div className="lv-tour-scrim" aria-hidden="true" />}

      <div
        ref={cardRef}
        className={`lv-tour-card lv-tour-card--${pos?.side || 'bottom'}${pos ? '' : ' is-measuring'}${pos && animate ? ' is-anim' : ''}`}
        style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0 }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
      >
        <div className="lv-tour-head">
          <span className="lv-tour-count">{countText}</span>
          <button type="button" className="lv-tour-close" onClick={close} aria-label={closeLabel} title={closeLabel}>
            <Xmark width={18} height={18} />
          </button>
        </div>

        <div aria-live="polite">
          <h2 id={titleId} className="lv-tour-title">{t(step.titleKey, step.title)}</h2>
          <p id={textId} className="lv-tour-text">{t(step.textKey, step.text)}</p>
        </div>

        <div className="lv-tour-foot">
          <span className="lv-tour-bar" aria-hidden="true">
            {steps.map((s, i) => <span key={s.target} className={i === at ? 'is-on' : undefined} />)}
          </span>
          {at > 0 ? (
            <button type="button" className="lv-tour-btn lv-tour-btn--ghost" onClick={goBack}>
              {t('common.back', 'Back')}
            </button>
          ) : null}
          <button
            ref={nextRef}
            type="button"
            className="lv-tour-btn lv-tour-btn--primary"
            onClick={goNext}
            data-autofocus=""
          >
            {last ? t('firstRun.tour.done', 'Done') : t('common.next', 'Next')}
          </button>
        </div>
      </div>
    </div>,
    host,
  );
}
