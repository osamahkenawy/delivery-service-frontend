/**
 * The day a pickup or delivery is planned for (orders.pickup_date / delivery_date): Today, Tomorrow
 * or a chosen date, in the company's time zone. Value: 'YYYY-MM-DD'. kind: 'delivery' | 'pickup' | 'any'.
 */
import { useTranslation } from 'react-i18next';
import { getDisplayTimeZone } from '../../lib/dates';
import './DayField.css';

/** Today (plus `offset` days) where the company is, YYYY-MM-DD */
export function companyDay(offset = 0) {
  let today;
  try { today = new Intl.DateTimeFormat('en-CA', { timeZone: getDisplayTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
  catch { today = new Date().toISOString().slice(0, 10); }
  if (!offset) return today;
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + offset)).toISOString().slice(0, 10);
}

/** "Tue 3 Nov" (or Today / Tomorrow) in the user's language */
export function dayLabel(day, t, lang) {
  if (!day) return '';
  const value = String(day).slice(0, 10);
  if (value === companyDay(0)) return t('assignDay.today', 'Today');
  if (value === companyDay(1)) return t('assignDay.tomorrow', 'Tomorrow');
  try {
    return new Intl.DateTimeFormat(lang || undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`));
  } catch { return value; }
}

export default function DayField({ value, onChange, kind = 'delivery', disabled = false }) {
  const { t } = useTranslation();
  const today = companyDay(0);
  const tomorrow = companyDay(1);
  const label = kind === 'pickup' ? t('assignDay.pickup', 'Pickup day')
    : kind === 'any' ? t('assignDay.day', 'Day') : t('assignDay.delivery', 'Delivery day');
  return (
    <div className="dayf" role="group" aria-label={label}>
      <span className="dayf-label">{label}</span>
      <div className="dayf-row">
        <button type="button" className={`dayf-chip${value === today ? ' is-on' : ''}`} aria-pressed={value === today} disabled={disabled} onClick={() => onChange(today)}>
          {t('assignDay.today', 'Today')}
        </button>
        <button type="button" className={`dayf-chip${value === tomorrow ? ' is-on' : ''}`} aria-pressed={value === tomorrow} disabled={disabled} onClick={() => onChange(tomorrow)}>
          {t('assignDay.tomorrow', 'Tomorrow')}
        </button>
        <input type="date" className={`dayf-date${value && value !== today && value !== tomorrow ? ' is-on' : ''}`} value={value || ''} min={today} disabled={disabled}
          aria-label={t('assignDay.other', 'Another day')} onChange={e => e.target.value && onChange(e.target.value)} />
      </div>
    </div>
  );
}
