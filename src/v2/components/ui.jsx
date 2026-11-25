/*
 * Dashboard 2.0 building blocks. Each mirrors a Figma component of the same
 * name (Components · Web) and takes its look from styles/v2/v2.css.
 */
import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { orderStatus } from '../lib/status';

const cx = (...parts) => parts.filter(Boolean).join(' ');

/**
 * Button · Web. variant: primary (the one coral next step per view), secondary,
 * tertiary, ghost, destructive, danger. size: s | m | l. Pass `to` for a link.
 */
export const Button = forwardRef(function Button(
  { variant = 'secondary', size = 'm', icon: Icon, trailingIcon: TrailingIcon, to, className, children, ...rest },
  ref,
) {
  const cls = cx('v2-btn', `v2-btn--${variant}`, size !== 'm' && `v2-btn--${size}`, className);
  const content = (
    <>
      {Icon && <Icon aria-hidden="true" strokeWidth={2} />}
      {children}
      {TrailingIcon && <TrailingIcon aria-hidden="true" strokeWidth={2} />}
    </>
  );
  if (to) return <Link ref={ref} to={to} className={cls} {...rest}>{content}</Link>;
  return <button ref={ref} type="button" className={cls} {...rest}>{content}</button>;
});

/** IconButton · Web. Always has an accessible name (`label`), shown as the tooltip too. */
export const IconButton = forwardRef(function IconButton(
  { icon: Icon, label, size = 'm', muted, badge, to, className, ...rest },
  ref,
) {
  const cls = cx('v2-iconbtn', size === 's' && 'v2-iconbtn--s', muted && 'v2-iconbtn--muted', className);
  const content = (
    <>
      <Icon aria-hidden="true" strokeWidth={2} />
      {badge ? <span className="v2-iconbtn__badge v2-num" aria-hidden="true">{badge > 99 ? '99+' : badge}</span> : null}
    </>
  );
  const name = badge ? `${label} (${badge})` : label;
  if (to) return <Link ref={ref} to={to} className={cls} aria-label={name} title={label} {...rest}>{content}</Link>;
  return <button ref={ref} type="button" className={cls} aria-label={name} title={label} {...rest}>{content}</button>;
});

/** Kbd: keyboard hint, never translated or mirrored. */
export function Kbd({ children }) {
  return <kbd className="v2-kbd">{children}</kbd>;
}

/** Badge/Count (neutral) */
export function Count({ children, label }) {
  return <span className="v2-count v2-num" aria-label={label}>{children}</span>;
}

/** StatusChip · Web. Pass an order `status` (API value) or a ready `tone` + `icon` + `label`. */
export function StatusChip({ status, tone, icon, label, size = 's', t }) {
  const meta = status ? orderStatus(status) : null;
  const Icon = icon || meta?.Icon;
  const text = label ?? (meta ? (t ? t(`v2.status.${meta.key}`, meta.label) : meta.label) : '');
  return (
    <span className={cx('v2-chip', `v2-tone--${tone || meta?.tone || 'cancelled'}`, size === 'm' && 'v2-chip--m')}>
      {Icon && <Icon aria-hidden="true" strokeWidth={2} />}
      {text}
    </span>
  );
}

export function initials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : (parts[0][1] || '');
  return (first + last).toUpperCase();
}

/** Avatar: initials in a circle (24 / 32 / 40). */
export function Avatar({ name, size = 32, title }) {
  return (
    <span className={cx('v2-avatar', size !== 32 && `v2-avatar--${size}`)} title={title || name} aria-hidden={title ? undefined : 'true'}>
      {initials(name)}
    </span>
  );
}

/** Feedback/Banner: tone icon + title + one sentence + one action + optional close. */
export function Banner({ tone = 'warning', icon: Icon, title, children, action, onDismiss, dismissLabel = 'Dismiss' }) {
  return (
    <div className={cx('v2-banner', `v2-banner--${tone}`)} role={tone === 'danger' ? 'alert' : 'status'}>
      {Icon && <Icon className="v2-banner__icon" aria-hidden="true" strokeWidth={2} />}
      <div className="v2-banner__content">
        {title && <p className="v2-banner__title">{title}</p>}
        {children && <p className="v2-banner__message">{children}</p>}
      </div>
      {action}
      {onDismiss && <IconButton icon={X} label={dismissLabel} size="s" muted onClick={onDismiss} />}
    </div>
  );
}

export function Skeleton({ width = '100%', height = 16, style }) {
  return <span className="v2-skeleton" style={{ width, height, ...style }} aria-hidden="true" />;
}
