/*
 * Building blocks of the Home page, after the Figma components (Button, Chip,
 * StatTile, CardHeader, EmptyInline, ProgressBar, Avatar). Styles: pages/Home.css.
 */
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';

const ICON = { strokeWidth: 1.75, absoluteStrokeWidth: true, 'aria-hidden': 'true' };

export function Card({ className = '', children, ...rest }) {
  return <section className={`hm-card${className ? ` ${className}` : ''}`} {...rest}>{children}</section>;
}

/** Title + optional subtitle, one low-emphasis action on the right */
export function CardHeader({ id, title, subtitle, action }) {
  return (
    <div className="hm-card-head">
      <div className="hm-card-titles">
        <h2 className="hm-card-title" id={id}>{title}</h2>
        {subtitle && <p className="hm-card-sub">{subtitle}</p>}
      </div>
      {action && (
        <Link to={action.to} className="hm-card-action">
          {action.label}
          <ChevronRight className="hm-flip" size={16} {...ICON} />
        </Link>
      )}
    </div>
  );
}

/** Status and delta pill — tones: neutral, success, warning, danger, info, accent, brand */
export function Chip({ tone = 'neutral', dot = false, outline = false, className = '', children, ...rest }) {
  return (
    <span className={`hm-chip hm-chip--${tone}${outline ? ' hm-chip--outline' : ''}${className ? ` ${className}` : ''}`} {...rest}>
      {dot && <span className="hm-chip-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Primary (coral, one per view) · secondary (white + border); md or sm */
export function HomeButton({ to, onClick, variant = 'primary', size = 'md', LeadingIcon, TrailingIcon, children, className = '', ...rest }) {
  const cls = `hm-btn hm-btn--${variant} hm-btn--${size}${className ? ` ${className}` : ''}`;
  const iconSize = size === 'sm' ? 16 : 18;
  const content = (
    <>
      {LeadingIcon && <LeadingIcon size={iconSize} {...ICON} />}
      <span>{children}</span>
      {TrailingIcon && <TrailingIcon className="hm-flip" size={iconSize} {...ICON} />}
    </>
  );
  return to
    ? <Link to={to} className={cls} {...rest}>{content}</Link>
    : <button type="button" className={cls} onClick={onClick} {...rest}>{content}</button>;
}

/** KPI tile: overline label → value → delta chip + caption */
export function StatTile({ label, Icon, value, muted = false, chip, caption, title }) {
  return (
    <div className="hm-tile" title={title}>
      <div className="hm-tile-top">
        <span className="hm-overline">{label}</span>
        {Icon && <Icon className="hm-tile-icon" size={18} {...ICON} />}
      </div>
      <div className={`hm-tile-value${muted ? ' is-muted' : ''}`}>{value}</div>
      <div className="hm-tile-bottom">
        {chip && <Chip tone={chip.tone}>{chip.text}</Chip>}
        {caption && <span className="hm-caption" title={caption}>{caption}</span>}
      </div>
    </div>
  );
}

/** In-card empty state: small, inside the card it belongs to, keeps its call to action */
export function EmptyInline({ Icon, title, hint, action }) {
  return (
    <div className="hm-empty">
      {Icon && <span className="hm-empty-glyph"><Icon size={18} {...ICON} /></span>}
      <p className="hm-empty-title">{title}</p>
      {hint && <p className="hm-empty-hint">{hint}</p>}
      {action && (
        <HomeButton to={action.to} size="sm" LeadingIcon={action.Icon} className="hm-empty-cta">{action.label}</HomeButton>
      )}
    </div>
  );
}

export function ProgressBar({ value, label }) {
  const pct = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <span className="hm-progress" role="presentation" title={label}>
      <span className="hm-progress-fill" style={{ width: `${pct}%` }} />
    </span>
  );
}

export function Avatar({ text, tone = 'brand', size = 24 }) {
  return (
    <span className={`hm-avatar hm-avatar--${tone}`} style={{ width: size, height: size }} aria-hidden="true">{text}</span>
  );
}

/** Skeleton block */
export function Sk({ w, h = 14, r = 6, className = '', style }) {
  return <span className={`hm-sk${className ? ` ${className}` : ''}`} style={{ width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />;
}
