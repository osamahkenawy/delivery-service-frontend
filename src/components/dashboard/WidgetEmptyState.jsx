/**
 * WidgetEmptyState — zero-state for a dashboard widget: what will show up here,
 * and (optionally) the one action that makes it show up.
 * Styles live in pages/Dashboard.css (.widget-empty*).
 */
import { Link } from 'react-router-dom';
import { ArrowRight } from 'iconoir-react';

export default function WidgetEmptyState({ icon: Icon, title, hint, ctaTo, ctaLabel, compact = false }) {
  return (
    <div className={`widget-empty ${compact ? 'compact' : ''}`}>
      {Icon && (
        <span className="widget-empty-icon" aria-hidden="true">
          <Icon width={22} height={22} />
        </span>
      )}
      {title && <strong className="widget-empty-title">{title}</strong>}
      {hint && <p className="widget-empty-hint">{hint}</p>}
      {ctaTo && ctaLabel && (
        <Link to={ctaTo} className="widget-empty-cta">
          {ctaLabel}
          <ArrowRight width={14} height={14} className="widget-empty-arrow" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
