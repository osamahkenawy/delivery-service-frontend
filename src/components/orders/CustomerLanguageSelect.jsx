/**
 * The customer's language for WhatsApp messages (release T, D202): empty = the company's default. Our 12
 * languages first, then every other language WhatsApp has (lib/waLanguages.js), named in the dashboard's language.
 */
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { WA_LANGS, READY, waLangName } from '../../lib/waLanguages';

export default function CustomerLanguageSelect({ id, value, onChange, className }) {
  const { t, i18n } = useTranslation();
  const ui = i18n.language;
  const [ours, rest] = useMemo(() => {
    const named = WA_LANGS.map(([code]) => ({ code, name: waLangName(code, ui) }));
    const byName = (a, b) => a.name.localeCompare(b.name, ui);
    return [named.filter((l) => READY.includes(l.code)).sort(byName), named.filter((l) => !READY.includes(l.code)).sort(byName)];
  }, [ui]);
  return (
    <select id={id} className={className} value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('orders.sheet.lang_default', 'Your default language')}</option>
      <optgroup label={t('orders.sheet.lang_ready', 'Ready text')}>
        {ours.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
      </optgroup>
      <optgroup label={t('orders.sheet.lang_more', 'More languages')}>
        {rest.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
      </optgroup>
    </select>
  );
}
