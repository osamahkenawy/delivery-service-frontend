/**
 * JourneyBar: one order's steps on the Tracking page (Nov 18 2026; Figma "Simplify · Tracking" K2 to K4, Tracking/Step):
 * placed, driver assigned, picked up, at the hub (only when it went through one), out for delivery, delivered; a failed,
 * returned or cancelled order ends red. Under each step the time it happened; between steps the time it took (green when
 * done, coral and counting while the order waits there). On phones the steps stand in a column.
 */
import { useTranslation } from 'react-i18next';
import { ClipboardList, UserRound, Package, Warehouse, Truck, House, X, Undo2 } from 'lucide-react';
import { fmtServerTime } from '../../../lib/dates';
import { durationText } from './journey';

const ICON = { placed: ClipboardList, assigned: UserRound, picked_up: Package, at_hub: Warehouse, out_for_delivery: Truck, delivered: House, failed: X, returned: Undo2, cancelled: X };
const WORDS = { placed: 'Placed', assigned: 'Assigned', picked_up: 'Picked up', at_hub: 'At the hub', out_for_delivery: 'Out for delivery', delivered: 'Delivered', failed: 'Failed', returned: 'Returned', cancelled: 'Cancelled' };

export default function JourneyBar({ steps, eta }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const timeOf = (s) => {
    if (Number.isFinite(s.at)) return fmtServerTime(new Date(s.at), lang);
    if (s.key === 'delivered' && eta) return t('trackPage.about_time', { time: fmtServerTime(eta, lang), defaultValue: 'About {{time}}' });
    return '';
  };
  // The full words for the phone column; above the line on wider screens only the time, "so far" goes under the line
  const gapText = (s) => {
    if (!s.gap) return '';
    const d = durationText(t, s.gap.minutes);
    return s.gap.ongoing ? t('trackPage.gap_so_far', { time: d, defaultValue: '{{time}} so far' }) : d;
  };
  return (
    <ol className="trk-jbar" aria-label={t('trackPage.journey_aria', 'Journey')}>
      {steps.map((s, i) => {
        const Icon = ICON[s.key] || Package;
        const next = steps[i + 1];
        const gap = gapText(s);
        return (
          <li key={`${s.key}${i}`} className={`trk-jstep is-${s.state}`} aria-current={s.state === 'current' ? 'step' : undefined}>
            <span className="trk-jstep-main">
              <span className="trk-jstep-dot"><Icon size={18} aria-hidden="true" /></span>
              <span className="trk-jstep-label">{t(`trackPage.step.${s.key}`, WORDS[s.key] || s.key)}</span>
              <span className="trk-jstep-time">{timeOf(s) || ' '}</span>
              {gap && <span className="trk-jstep-after">{gap}</span>}
            </span>
            {next && (
              <span className={`trk-jgap${s.gap?.ongoing ? ' is-ongoing' : ''}${next.state === 'failed' ? ' is-failed' : ''}${!s.gap && next.state === 'next' ? ' is-next' : ''}`} aria-hidden="true">
                <small>{s.gap ? durationText(t, s.gap.minutes) : ' '}</small>
                <i />
                {s.gap?.ongoing && <em>{t('trackPage.so_far', 'so far')}</em>}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
