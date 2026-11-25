/**
 * NumberCard: the one number card for every page (Figma RMbNWDCmzpG8aAZkVjf0zA, page "Number cards", set 299:85;
 * docs/number-cards-2026-11). The label on top, the value big with the currency small on the same line, an optional
 * chip and line under it, and a 3D icon at the top corner.
 *
 *   <NumberCards label="…">
 *     <NumberCard label="Open orders" value={3} icon="parcel" onClick={…} selected={…} />
 *     <NumberCard label="COD pending" currency="AED" value="200.00" icon="banknotes" />
 *   </NumberCards>
 *
 * - value: a number or text. Text such as "AED 95.00" is split into the small currency and the amount when no
 *   `currency` is given, so callers that format money as one string still get the design.
 * - tone 'attention': needs action (Unpriced, Overdue, Rejected): the value and its line in coral.
 * - selected: the card is the active filter. With onClick the card is a button (Enter and Space press it).
 * - muted: the value is a placeholder ("—").
 * NumberCards lays them out: one row on a laptop, more rows when narrow, two per row on phones.
 */
import { Children } from 'react';
import { numberIcon } from '../../assets/number-icons';
import './NumberCard.css';

const MONEY = /^([A-Z]{3})\s+(\S.*)$/;

export function splitMoney(value) {
  if (typeof value !== 'string') return [null, value];
  const m = value.trim().match(MONEY);
  return m ? [m[1], m[2]] : [null, value];
}

/** 1234.5 → "1,234.50" (Western digits in every language, as the rest of the dashboard) */
export const money2 = (v) => (Number(v) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function NumberCard({
  label, value, currency, sub, chip, icon, tone = 'default', selected = false, muted = false, onClick, title, className = '',
}) {
  const [cur, val] = currency ? [currency, value] : splitMoney(value);
  const clickable = typeof onClick === 'function';
  const src = numberIcon(icon);
  const press = clickable ? {
    role: 'button',
    tabIndex: 0,
    onClick,
    onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(e); } },
    'aria-pressed': selected || undefined,
  } : {};
  const cls = ['nc-card', clickable && 'is-clickable', selected && 'is-selected', tone === 'attention' && 'is-attention', className]
    .filter(Boolean).join(' ');
  return (
    <div className={cls} title={title} {...press}>
      <div className="nc-top">
        <span className="nc-label">{label}</span>
        {src && <img className="nc-icon" src={src} alt="" width="40" height="40" loading="lazy" decoding="async" draggable="false" />}
      </div>
      <div className={`nc-value${muted ? ' is-muted' : ''}`}>
        {cur && <span className="nc-cur">{cur}</span>}
        <span className="nc-num">{val}</span>
      </div>
      {(chip || sub) && (
        <div className="nc-bottom">
          {chip && <span className={`nc-chip nc-chip--${chip.tone || 'neutral'}`}>{chip.text}</span>}
          {sub && <span className="nc-sub" title={typeof sub === 'string' ? sub : undefined}>{sub}</span>}
        </div>
      )}
    </div>
  );
}

/* The row knows how many cards it holds: one row when they fit (each at least 132 px), else an even split
   (7 → 4 + 3, 6 → 3 + 3, 5 → 3 + 2), two per row on phones. NumberCard.css has the widths. */
export function NumberCards({ label, className = '', children }) {
  const n = Children.toArray(children).filter(Boolean).length;
  return (
    <div className="nc-wrap">
      <div className={`nc-row nc-n${Math.min(n, 8)}${className ? ` ${className}` : ''}`} style={{ '--nc-n': n || 1 }}
        role="group" aria-label={label}>
        {children}
      </div>
    </div>
  );
}
