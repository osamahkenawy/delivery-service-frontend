/**
 * Settings › General › Order numbers (owner, Nov 16 2026: "order number it should start based on company name not TRAS.
 * Order Number VEL-..."). New orders are numbered <letters>-<day>-<number>: the company's own letters, the first 3 of its
 * name until changed here (GET/PUT /settings/order-number, backend lib/order-prefix.js). Orders made before keep theirs.
 * Saves on its own (the General tab's form Save doesn't send it), with an example of the next number.
 */
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Hashtag } from 'iconoir-react';
import api from '../../lib/api';

const clean = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const valid = (v) => /^[A-Z][A-Z0-9]{1,5}$/.test(v);

export default function OrderNumberSettings() {
  const { t } = useTranslation();
  const [state, setState] = useState(null); // { prefix, saved, suggested, example }
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  useEffect(() => {
    let alive = true;
    api.get('/settings/order-number').then((r) => {
      if (!alive) return;
      if (r?.success) { setState(r.data); setValue(r.data.prefix); } else setErr(t('orderNumber.err_load', 'Couldn’t load the order numbers. Try again.'));
    }).catch(() => { if (alive) setErr(t('orderNumber.err_load', 'Couldn’t load the order numbers. Try again.')); });
    return () => { alive = false; };
  }, [t]);

  const day = state?.example?.split('-')[1] || '';
  const shown = valid(value) ? value : state?.prefix || '';
  const changed = !!state && value !== state.prefix;
  const save = async () => {
    if (!changed || busy) return;
    if (!valid(value)) { setErr(t('orderNumber.err_bad', 'Use 2 to 6 letters or digits, starting with a letter.')); return; }
    setBusy(true); setErr(''); setDone('');
    const r = await api.put('/settings/order-number', { prefix: value }).catch(() => null);
    setBusy(false);
    if (!r?.success) { setErr(r?.code === 'BAD_PREFIX' ? t('orderNumber.err_bad', 'Use 2 to 6 letters or digits, starting with a letter.') : t('orderNumber.err_save', 'Couldn’t save. Try again.')); return; }
    setState(r.data); setValue(r.data.prefix);
    setDone(t('orderNumber.saved', { prefix: r.data.prefix, defaultValue: 'Saved. New orders start with {{prefix}}.' }));
  };

  return (
    <div className="stg-section">
      <div className="stg-section-head">
        <div className="stg-section-icon orange"><Hashtag width={18} height={18} /></div>
        <div>
          <div className="stg-section-title">{t('orderNumber.title', 'Order numbers')}</div>
          <div className="stg-section-sub">{t('orderNumber.sub', 'New orders start with your company letters, then the day and a number. Orders made before keep their numbers.')}</div>
        </div>
      </div>
      <div className="stg-grid">
        <div className="stg-field">
          <label htmlFor="stg-order-prefix">{t('orderNumber.label', 'Starts with')}</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input id="stg-order-prefix" value={value} disabled={!state || busy} maxLength={6} autoComplete="off" spellCheck={false}
              dir="ltr" style={{ textTransform: 'uppercase', letterSpacing: '0.04em', fontWeight: 600, maxWidth: 140 }}
              onChange={(e) => { setValue(clean(e.target.value)); setErr(''); setDone(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }}
              aria-describedby="stg-order-prefix-hint" />
            <button type="button" className="stg-btn-ghost" onClick={save} disabled={!changed || busy || !valid(value)}>
              {busy ? t('settings.saving', 'Saving…') : t('orderNumber.save', 'Save')}
            </button>
          </div>
          <div id="stg-order-prefix-hint" className="stg-hint">
            {state ? t('orderNumber.example', { number: `${shown}-${day}-4821`, defaultValue: 'Next orders look like {{number}}' }) : t('common.loading', 'Loading…')}
            {state && state.suggested && value !== state.suggested && ` · ${t('orderNumber.from_name', { prefix: state.suggested, defaultValue: 'From your company name: {{prefix}}' })}`}
          </div>
          {err && <div className="stg-hint" role="alert" style={{ color: '#be123c' }}>{err}</div>}
          {done && <div className="stg-hint" role="status" style={{ color: '#15803d' }}>{done}</div>}
        </div>
      </div>
    </div>
  );
}
