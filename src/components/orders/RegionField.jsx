/**
 * RegionField: the order's region (owner, Nov 13 2026: "add emirates if the company in uae ... and if its in another
 * country based on the country like city in some countries and state in another countries"). A country with a list in
 * lib/regions.js (the UAE's emirates, Saudi regions, Spanish provinces, US states...) gets a select; any other country a
 * free text city. Stored in orders.recipient_emirate (packages.emirate, order_stops.emirate for stops). The caller
 * renders the label with orderRegionLabel(country).
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { getRegions, regionDisplayName } from '../../lib/regions';

export default function RegionField({ id, country, value = '', onChange, className = 'nos-input', disabled = false, ...rest }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const options = useMemo(() => {
    const list = getRegions(country).map(r => ({ value: r, label: regionDisplayName(r, lang) }));
    // Long lists in the reader's order of the names; short ones (the seven emirates) as written
    if (list.length > 10) {
      const collator = new Intl.Collator(lang || 'en', { sensitivity: 'base' });
      list.sort((a, b) => collator.compare(a.label, b.label));
    }
    return list;
  }, [country, lang]);

  if (!options.length) {
    return (
      <input id={id} className={className} maxLength={100} value={value || ''} disabled={disabled} autoComplete="off"
        onChange={e => onChange(e.target.value)} {...rest} />
    );
  }
  // A value from before (typed freely, or another country's) stays visible and selected until it is changed
  const known = !value || options.some(o => o.value === value);
  return (
    <select id={id} className={className} value={value || ''} disabled={disabled} onChange={e => onChange(e.target.value)} {...rest}>
      <option value="">{t('orders.form.select_region', 'Select...')}</option>
      {!known && <option value={value}>{value}</option>}
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
