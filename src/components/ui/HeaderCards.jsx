/**
 * HeaderCards: the coloured number cards at the top of a page (owner, Nov 25 2026: "add header cards for each page in a
 * nice way, once i click on it it should go to specific place", "has colors and background images", picked look B "Bold
 * colour", then "make it little bit soft and also make it more attractive"). Figma RMbNWDCmzpG8aAZkVjf0zA, page
 * "Simplify · Header cards" 747:5, component Header card 750:823; docs/header-cards-2026-11/PLAN.md.
 *
 *   <HeaderCards label="Orders in short" loading={!counts} count={4} items={[
 *     { key, label, value, sub, tone, Icon,
 *       pressed, onClick,   // a card that filters this page: a button, pressed = the ring and ×, press again to clear
 *       onClick alone,      // a card that takes you to a place on this page (no pressed: no ring, no toggle)
 *       to,                 // or a card that opens another page (a link)
 *       (none of them)      // a plain number (Reports): no arrow, no click
 *       title },
 *   ]} />
 *
 * Every card goes somewhere: `to` opens a page, `onClick` filters this page. 3 to 5 cards a row.
 * tone by meaning: coral needs a look, blue on the road or open, amber waiting, green money in or done, violet people
 * and places, navy totals. Icon: a lucide icon; the same icon, big and faint, is the card's background picture.
 * The value keeps its own direction (bdi), so amounts read left to right in Arabic. The row follows its own width (a
 * container query): when narrow, two cards share a line and an odd last card takes the whole line; five or more cards in a
 * middle width row go three a line. A number is never cut (owner, Nov 28 2026, a folding phone: "the number is not
 * shown"): when one does not fit its card, every number in the row gets the same smaller size that fits (fitValues).
 * Labels and the line under the number wrap onto a second line instead of being cut.
 * loading: grey cards with bars, `count` of them.
 */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, X } from 'lucide-react';
import './HeaderCards.css';

const TONES = ['coral', 'blue', 'amber', 'green', 'violet', 'navy'];
const MIN_VALUE_PX = 12;

/** Every number in the row at the size the widest one needs to fit its card, never above the stylesheet's own size */
function fitValues(row) {
  if (!row) return;
  const els = Array.from(row.querySelectorAll('.hc-value'));
  if (!els.length) return;
  els.forEach((el) => { el.style.fontSize = ''; });
  let scale = 1;
  const sizes = els.map((el) => {
    const have = el.clientWidth;
    const need = el.scrollWidth;
    if (have > 0 && need > have + 0.5) scale = Math.min(scale, have / need);
    return parseFloat(getComputedStyle(el).fontSize) || 0;
  });
  if (scale >= 1) return;
  els.forEach((el, i) => {
    if (sizes[i]) el.style.fontSize = `${Math.max(MIN_VALUE_PX, Math.floor(sizes[i] * scale * 0.97 * 2) / 2)}px`;
  });
}

const NBSP = ' ';

// perRow (Nov 28 2026, Shipper payouts with the advances): on a wide row at most that many cards a line, all the same width
export default function HeaderCards({ items = [], loading = false, count = 4, label, perRow = 0 }) {
  const { t } = useTranslation();
  const n = loading ? count : items.length;
  const rowRef = useRef(null);
  // After every render (new numbers, a new language) and whenever the row's width changes or the font arrives
  useLayoutEffect(() => { fitValues(rowRef.current); });
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    let alive = true;
    let width = -1;
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect?.width || 0);
      if (w !== width) { width = w; fitValues(row); }
    }) : null;
    ro?.observe(row);
    document.fonts?.ready?.then(() => { if (alive) fitValues(row); });
    return () => { alive = false; ro?.disconnect(); };
  }, [n > 0]);
  if (!n) return null;
  return (
    <div className="hc" role="group" aria-label={label || t('headerCards.label', 'Numbers on this page')} aria-busy={loading || undefined}>
      <div ref={rowRef} className={`hc-row${n % 2 ? ' is-odd' : ''}${n >= 5 ? ' is-many' : ''}${perRow === 4 && n > 4 ? ' is-per-4' : ''}`}>
        {loading
          ? Array.from({ length: n }, (_, i) => <LoadingCard key={i} />)
          : items.map(({ key, ...item }) => <Card key={key} {...item} t={t} />)}
      </div>
    </div>
  );
}

function Card({ label, value, sub, tone, Icon, pressed, onClick, to, title, t }) {
  const filters = !to && typeof onClick === 'function';
  const toggles = filters && typeof pressed === 'boolean';
  const on = toggles && pressed;
  const cls = `hc-card is-${TONES.includes(tone) ? tone : 'navy'}${on ? ' is-on' : ''}`;
  const hint = title || (toggles ? (on ? t('headerCards.show_all', 'Show all again') : t('headerCards.show_only', 'Show only these')) : undefined);
  const inner = (
    <>
      <span className="hc-art" aria-hidden="true">
        <i className="hc-ring" />
        <i className="hc-bubble hc-bubble-a" />
        <i className="hc-bubble hc-bubble-b" />
        {Icon && <Icon className="hc-bg-icon" strokeWidth={1.6} />}
      </span>
      <span className="hc-head">
        <span className="hc-tile" aria-hidden="true">{Icon && <Icon size={20} strokeWidth={2} />}</span>
        {(to || filters) && <span className="hc-go" aria-hidden="true">{on ? <X size={16} strokeWidth={2.4} /> : <ArrowUpRight size={16} strokeWidth={2.2} />}</span>}
      </span>
      <span className="hc-texts">
        <span className="hc-label">{label}</span>
        <span className="hc-value"><bdi>{value}</bdi></span>
        <span className="hc-sub">{sub || NBSP}</span>
      </span>
    </>
  );
  if (to) return <Link to={to} className={cls} title={hint}>{inner}</Link>;
  if (filters) return <button type="button" className={cls} aria-pressed={toggles ? on : undefined} onClick={onClick} title={hint}>{inner}</button>;
  return <div className={cls}>{inner}</div>;
}

function LoadingCard() {
  return (
    <div className="hc-card is-loading" aria-hidden="true">
      <span className="hc-head"><span className="hc-tile" /><span className="hc-go" /></span>
      <span className="hc-texts">
        <i className="hc-sk hc-sk-label" />
        <i className="hc-sk hc-sk-value" />
        <i className="hc-sk hc-sk-sub" />
      </span>
    </div>
  );
}
