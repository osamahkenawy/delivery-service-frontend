/**
 * Settings › Order statuses: the company's own name for each order status, per language
 * (lib/statusLabels.js applies them for the whole company; GET/PUT /api/status-labels).
 * An empty box keeps the default name. toast(type, message) is the Settings page's.
 */
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../../lib/api';
import { STATUS_ORDER, defaultStatusLabel, saveStatusLabels } from '../../lib/statusLabels';
import './StatusNames.css';

const LANGS = [
  ['en', 'English'], ['ar', 'العربية'], ['es', 'Español'], ['fr', 'Français'], ['pt', 'Português'], ['tr', 'Türkçe'],
  ['ur', 'اردو'], ['hi', 'हिन्दी'], ['zh', '中文'], ['ja', '日本語'], ['sw', 'Kiswahili'], ['tl', 'Tagalog'],
];
const RTL = ['ar', 'ur'];
const COLORS = {
  pending: '#d97706', confirmed: '#2563eb', pickup_assigned: '#7e22ce', assigned: '#7c3aed', accepted: '#1565C0',
  picked_up: '#be185d', in_transit: '#0369a1', delivery_assigned: '#4338ca', out_for_delivery: '#c2410c',
  delivered: '#16a34a', failed: '#dc2626', returned: '#ea580c', cancelled: '#64748b',
};

export default function StatusNames({ toast }) {
  const { t, i18n } = useTranslation();
  const uiLang = String(i18n.resolvedLanguage || i18n.language || 'en').slice(0, 2);
  const [lang, setLang] = useState(LANGS.some(([c]) => c === uiLang) ? uiLang : 'en');
  const [labels, setLabels] = useState(null); // as saved: { lang: { status: name } }
  const [draft, setDraft] = useState({});     // this language's boxes
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/status-labels')
      .then(res => { if (res?.success) setLabels(res.data?.labels || {}); else setError(t('statusNames.load_failed', 'Couldn’t load the status names. Try again.')); })
      .catch(() => setError(t('statusNames.load_failed', 'Couldn’t load the status names. Try again.')));
  }, []);
  useEffect(() => { if (labels) setDraft({ ...(labels[lang] || {}) }); }, [labels, lang]);

  const changed = useMemo(() => {
    const saved = labels?.[lang] || {};
    return STATUS_ORDER.some(s => (draft[s] || '').trim() !== (saved[s] || ''));
  }, [draft, labels, lang]);

  if (!labels) {
    return <div className="stg-content"><div className="stg-loader" style={{ minHeight: 200 }}>{error || t('settings.loading')}</div></div>;
  }

  const save = async (next) => {
    setSaving(true);
    try {
      const mine = {};
      for (const s of STATUS_ORDER) { const v = (next[s] || '').trim(); if (v) mine[s] = v; }
      const all = { ...labels, [lang]: mine };
      if (!Object.keys(mine).length) delete all[lang];
      const res = await saveStatusLabels(all);
      if (res?.success) { setLabels(res.data.labels || {}); toast('success', t('statusNames.saved', 'Status names saved')); }
      else toast('error', res?.message || t('statusNames.save_failed', 'Couldn’t save the names. Try again.'));
    } catch {
      toast('error', t('statusNames.save_failed', 'Couldn’t save the names. Try again.'));
    } finally { setSaving(false); }
  };

  const dir = RTL.includes(lang) ? 'rtl' : 'ltr';
  return (
    <div className="stg-content">
      <div className="stg-section">
        <div className="stg-section-body">
          <p className="sln-note">{t('statusNames.note', 'Your names show for your whole team, your drivers and your merchants in the merchant portal. Leave a box empty to keep the default name. Customers’ tracking page keeps its own wording.')}</p>
          <label className="sln-lang">
            <span>{t('statusNames.language', 'Names in')}</span>
            <select value={lang} onChange={e => setLang(e.target.value)} disabled={saving}>
              {LANGS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <div className="sln-table" role="table" aria-label={t('settings.tabs.statuses', 'Order statuses')}>
            <div className="sln-row sln-head" role="row">
              <span role="columnheader">{t('statusNames.col_default', 'Default name')}</span>
              <span role="columnheader">{t('statusNames.col_custom', 'Your name')}</span>
            </div>
            {STATUS_ORDER.map(s => {
              const def = defaultStatusLabel(lang, s);
              return (
                <div className="sln-row" role="row" key={s}>
                  <span className="sln-default" role="cell" dir={dir}>
                    <span className="sln-dot" style={{ background: COLORS[s] }} aria-hidden="true" />{def}
                  </span>
                  <span role="cell">
                    <input type="text" value={draft[s] || ''} maxLength={40} dir={dir} placeholder={def} disabled={saving}
                      aria-label={t('statusNames.custom_for', 'Your name for {{status}}', { status: def })}
                      onChange={e => setDraft(d => ({ ...d, [s]: e.target.value }))} />
                  </span>
                </div>
              );
            })}
          </div>
          <div className="sln-actions">
            <button type="button" className="stg-btn-ghost" disabled={saving || !Object.keys(labels[lang] || {}).length}
              onClick={() => { setDraft({}); save({}); }}>
              {t('statusNames.reset', 'Back to the default names')}
            </button>
            <button type="button" className="stg-btn-primary" disabled={saving || !changed} onClick={() => save(draft)}>
              {saving ? t('settings.saving', 'Saving…') : t('statusNames.save', 'Save names')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
