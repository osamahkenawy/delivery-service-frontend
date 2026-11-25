/**
 * usePopSide: the side a filter popover opens to, so it stays inside the page.
 *
 * Owner, Nov 17 2026 (screenshot of Dispatch after picking 83 zones): the zone panel was pinned to its button's end
 * edge and opened towards the sidebar. Ticking zones made the button wider ("83 zones"), the filter row wrapped, the
 * Zone button moved to the start of the row and the 340px panel slid under the sidebar.
 *
 * The popover keeps the side it prefers ('end': its end edge on the button's end edge, as before) when it fits inside
 * the closest <main> (the page beside the sidebar), else takes the other side. Checked after every render while open
 * (the row can wrap while it is open) and on window resize. Below 768px the page's CSS shows popovers as a bottom
 * sheet, so the preferred side is kept. Right to left pages count too: 'end' is then the left edge.
 *   const side = usePopSide(open, wrapRef, popRef, 'end');  →  className={`… is-${side}`}
 */
import { useEffect, useLayoutEffect, useState } from 'react';

const MARGIN = 8;
const PHONE = 768;

export function popSide(wrap, pop, prefer = 'end') {
  if (!wrap || !pop || typeof window === 'undefined' || window.innerWidth < PHONE) return prefer;
  const b = wrap.getBoundingClientRect();
  const w = pop.offsetWidth;
  const area = (wrap.closest('main') || document.documentElement).getBoundingClientRect();
  const minX = Math.max(area.left, 0) + MARGIN;
  const maxX = Math.min(area.right, window.innerWidth) - MARGIN;
  const rtl = getComputedStyle(wrap).direction === 'rtl';
  const fits = (side) => {
    // Left to right, 'end' lines the popover up with the button's right edge, so it grows to the left
    const growsLeft = (side === 'end') !== rtl;
    return growsLeft ? b.right - w >= minX : b.left + w <= maxX;
  };
  const other = prefer === 'end' ? 'start' : 'end';
  if (fits(prefer)) return prefer;
  return fits(other) ? other : prefer;
}

export default function usePopSide(open, wrapRef, popRef, prefer = 'end') {
  const [side, setSide] = useState(prefer);
  // No dependency list on purpose: the button can move on any render while the popover is open
  useLayoutEffect(() => {
    if (!open) return;
    const next = popSide(wrapRef.current, popRef.current, prefer);
    if (next !== side) setSide(next);
  });
  useEffect(() => {
    if (!open) return undefined;
    const onResize = () => setSide(popSide(wrapRef.current, popRef.current, prefer));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open, prefer, wrapRef, popRef]);
  return open ? side : prefer;
}
