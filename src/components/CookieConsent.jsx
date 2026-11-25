/**
 * Cookie consent on the signup pages (window.tlTracking.paths in index.html), the only pages here
 * with tags. Same rules and same tr_consent cookie as traseallo.com (landing lib/consent.ts): it is
 * set for .traseallo.com, so a choice made on the site counts here and the other way round.
 *
 * - No tag loads before the visitor allows it; index.html reads the cookie and loads them.
 * - "Reject all" sits next to "Accept all", same size and same weight.
 * - After choosing, the "Cookie settings" link stays in the corner to change it.
 * - The backend reads the same cookie, so the server copies of the conversions follow it too.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { readConsent, saveConsent, onTrackedPath } from '../lib/tracking';
import './CookieConsent.css';

const SITE_LOCALES = ['ar', 'es', 'pt', 'zh', 'ja', 'fr', 'ur', 'hi', 'sw', 'tr'];
const NONE = { analytics: false, ads: false };
const ALL = { analytics: true, ads: true };

export default function CookieConsent() {
  const { pathname } = useLocation();
  const { t, i18n } = useTranslation();
  const [consent, setConsent] = useState(readConsent);
  const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState(NONE);
  const firstBtn = useRef(null);

  const openSettings = useCallback(() => {
    setDraft(readConsent() ?? NONE);
    setSettings(true);
  }, []);

  useEffect(() => {
    if (!settings) return undefined;
    firstBtn.current?.focus();
    const onKey = (e) => { if (e.key === 'Escape') setSettings(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [settings]);

  if (!onTrackedPath(pathname)) return null;

  const save = (next) => {
    saveConsent(next, consent);
    setConsent(next);
    setSettings(false);
  };

  const lang = (i18n.language || 'en').split('-')[0];
  const policyUrl = `https://traseallo.com${SITE_LOCALES.includes(lang) ? `/${lang}` : ''}/cookie-policy`;

  return (
    <>
      {!consent && !settings && (
        <div className="tlc-banner" role="region" aria-label={t('cookieConsent.regionLabel')}>
          <div>
            <p className="tlc-title">{t('cookieConsent.title')}</p>
            <p>{t('cookieConsent.text')} <a href={policyUrl} target="_blank" rel="noopener noreferrer">{t('cookieConsent.policyLink')}</a></p>
          </div>
          <div className="tlc-btns">
            <button type="button" className="tlc-btn tlc-btn-ghost" onClick={openSettings}>{t('cookieConsent.customise')}</button>
            <button type="button" className="tlc-btn" onClick={() => save(NONE)}>{t('cookieConsent.rejectAll')}</button>
            <button type="button" className="tlc-btn" onClick={() => save(ALL)}>{t('cookieConsent.acceptAll')}</button>
          </div>
        </div>
      )}

      {consent && !settings && (
        <button type="button" className="tlc-link" onClick={openSettings}>{t('cookieConsent.footerSettings')}</button>
      )}

      {settings && (
        <div className="tlc-modal" role="dialog" aria-modal="true" aria-labelledby="tlc-title" onClick={(e) => { if (e.target === e.currentTarget) setSettings(false); }}>
          <div className="tlc-box">
            <div className="tlc-head">
              <h2 id="tlc-title">{t('cookieConsent.settingsTitle')}</h2>
              <button type="button" aria-label={t('cookieConsent.close')} onClick={() => setSettings(false)}>×</button>
            </div>
            <p className="tlc-intro">{t('cookieConsent.settingsIntro')}</p>
            <div className="tlc-pref">
              <div>
                <b>{t('cookieConsent.necessaryTitle')}</b><em>{t('cookieConsent.necessaryBadge')}</em>
                <p>{t('cookieConsent.necessaryText')}</p>
              </div>
              <button type="button" className="tlc-switch" role="switch" aria-checked="true" aria-label={t('cookieConsent.necessaryTitle')} disabled />
            </div>
            <div className="tlc-pref">
              <div><b>{t('cookieConsent.analyticsTitle')}</b><p>{t('cookieConsent.analyticsText')}</p></div>
              <button type="button" className="tlc-switch" role="switch" aria-checked={draft.analytics} aria-label={t('cookieConsent.analyticsTitle')} onClick={() => setDraft((d) => ({ ...d, analytics: !d.analytics }))} />
            </div>
            <div className="tlc-pref">
              <div><b>{t('cookieConsent.adsTitle')}</b><p>{t('cookieConsent.adsText')}</p></div>
              <button type="button" className="tlc-switch" role="switch" aria-checked={draft.ads} aria-label={t('cookieConsent.adsTitle')} onClick={() => setDraft((d) => ({ ...d, ads: !d.ads }))} />
            </div>
            <div className="tlc-modal-btns">
              <button ref={firstBtn} type="button" className="tlc-btn" onClick={() => save(NONE)}>{t('cookieConsent.rejectAll')}</button>
              <button type="button" className="tlc-btn tlc-btn-ghost" onClick={() => save(draft)}>{t('cookieConsent.save')}</button>
              <button type="button" className="tlc-btn" onClick={() => save(ALL)}>{t('cookieConsent.acceptAll')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
