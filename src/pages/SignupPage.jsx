import { useState, useRef, useEffect, useLayoutEffect, useMemo, useContext } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useTranslation, Trans } from 'react-i18next';
import { Eye, EyeClosed, WarningTriangle, Xmark, Language } from 'iconoir-react';
import { PHONE_CODES as SHARED_CODES, loadCountries } from '../components/PhoneInput';
import { passwordError } from '../lib/validation';
import { newConversionId, metaRequestFields, trackConversion, trackTrialStart } from '../lib/tracking';
import { ACCOUNT_COUNTRIES } from '../lib/accountCountries';
import { SIGNUP_READY_KEY } from '../lib/authSession';
import { AuthContext } from '../context/AuthContext';
import LanguageSwitcher, { SUPPORTED_LANGUAGES, applyDocumentLanguage } from '../components/LanguageSwitcher';
import { flagEmoji, canDrawFlags } from '../lib/flags';
import { scorePassword } from '../components/PasswordStrength';
import CapsLockHint, { useCapsLock } from '../components/CapsLockHint';
import CodeBoxes, { CODE_LENGTH } from '../components/CodeBoxes';
import ConnectBanner from '../components/ai/ConnectBanner';
import './SignupPage.css';

const API_URL = import.meta.env.VITE_API_URL || '/api';

/* ────────────────────────────────────────────────────────────
   Phone Input with Country Code Dropdown
   ──────────────────────────────────────────────────────────── */
// Several countries share a dial code (+1 alone covers 22 of them), so the list is
// keyed and the selection tracked by ISO code. Keying rows by dial code made React
// leave stale rows on screen, so the search looked like it wasn't filtering.
// Fold what people type and the country names the same way: lower-case; drop accents,
// Arabic diacritics/hamza marks (الإمارات = الامارات) and the Hindi nukta; unify
// Arabic/Persian/Urdu letter variants; turn full-width, Arabic-Indic and Devanagari
// digits into 0-9; and treat hyphens and apostrophes as spaces ("etats unis").
const foldText = (s) => (s || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f\u0610-\u061a\u064b-\u065f\u0670\u0640\u093c]/g, '')
  .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
  .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
  .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x0966))
  .replace(/\u0131/g, 'i')
  .replace(/[\u0649\u06cc]/g, '\u064a')
  .replace(/\u06a9/g, '\u0643')
  .replace(/[\u0629\u06c1\u06c3\u06be\u06d5]/g, '\u0647')
  .toLowerCase()
  .replace(/[-\u2010-\u2015'\u2019`]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const COUNTRY_ALIASES = { uae: 'AE', usa: 'US', america: 'US', uk: 'GB', england: 'GB', britain: 'GB', ksa: 'SA', holland: 'NL' };
// A query of just "+" or "00" (the start of any dial code) matches every country
const isBareDialPrefix = (query) => /^(\+|00)?$/.test(query);

// How well a country fits the query: 0 = no match, higher = better. The list is
// sorted by this, so the top row (the one Enter picks) is the obvious choice:
// "us" gives United States, not Austria; "niger" gives Niger, not Nigeria.
function countryScore(c, query, localName) {
  if (/^(\+|00)?[\d ]*$/.test(query)) {
    const digits = query.replace(/ /g, '').replace(/^(\+|00)/, '');
    const code = c.code.replace('+', '');
    if (!digits) return 1;
    return code === digits ? 3 : code.startsWith(digits) ? 2 : 0;
  }
  if (c.iso && (c.iso.toLowerCase() === query || COUNTRY_ALIASES[query] === c.iso)) return 6;
  let best = 0;
  for (const name of [c.name, localName]) {
    const full = foldText(name);
    if (!full) continue;
    // Arabic names carry an attached article (الهند); people often search without it
    for (const n of new Set([full, full.replace(/(^| )\u0627\u0644(?=\S{2})/g, '$1')])) {
      if (n === query) best = Math.max(best, 5);
      else if (n.startsWith(query)) best = Math.max(best, 4);
      else if (n.split(/[ (]+/).some((w) => w.startsWith(query))) best = Math.max(best, 3);
      else if (n.includes(query)) best = Math.max(best, 2);
    }
  }
  return best;
}

// Also used by the confirmation page's "change your mobile number" form (SignupSuccess.jsx)
export function PhoneInput({ value, onChange, phoneCode, phoneIso, onPhoneCodeChange, placeholder, id, searchPlaceholder, invalid }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  const searchRef = useRef(null);
  const telRef = useRef(null);
  const [search, setSearch] = useState('');
  const [codes, setCodes] = useState(SHARED_CODES);
  const ref = useRef(null);

  useEffect(() => { loadCountries().then(() => setCodes([...SHARED_CODES])); }, []);

  const selected = codes.find(c => c.iso === phoneIso && c.code === phoneCode)
    || codes.find(c => c.code === phoneCode) || codes[0];

  // Closing always clears the search, so the list opens unfiltered next time
  const closeList = () => { setOpen(false); setSearch(''); };

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) closeList(); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Country names come from the API in English; also match the standard name in the
  // UI language (in English that adds Côte d'Ivoire, Czechia, Türkiye, Cabo Verde...)
  const lang = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  const regionNames = useMemo(() => {
    try { return new Intl.DisplayNames([lang], { type: 'region' }); } catch { return null; }
  }, [lang]);
  const localName = (c) => {
    if (!regionNames || !c.iso) return '';
    try { return regionNames.of(c.iso); } catch { return ''; }
  };

  const query = foldText(search);
  const filtered = query
    ? codes.map((c, i) => ({ c, i, score: countryScore(c, query, localName(c)) }))
      .filter(r => r.score > 0)
      .sort((a, b) => b.score - a.score || (b.c === selected) - (a.c === selected) || a.i - b.i)
      .map(r => r.c)
    : codes;
  // The row Enter picks, outlined in the list; none until the query names something
  const enterTarget = isBareDialPrefix(query) ? null : filtered[0];

  // A new query starts at the top of the list, where the Enter row is
  const listRef = useRef(null);
  useLayoutEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [query]);

  const pick = (c) => {
    onPhoneCodeChange(c.code, c.iso);
    closeList();
    telRef.current?.focus();
  };

  return (
    <div className="sp-phone-wrap" ref={ref} dir="ltr" style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>
      <button type="button" className="sp-phone-code-btn" onClick={() => (open ? closeList() : setOpen(true))} ref={btnRef}
        aria-label={t('signup.country_code', 'Country code: {{code}}', { code: selected.code })}
        title={t('signup.country_code', 'Country code: {{code}}', { code: selected.code })}
        aria-haspopup="listbox" aria-expanded={open}>
        <span className="sp-phone-flag" aria-hidden="true">{selected.flag}</span>
        <span className="sp-phone-code-text">{selected.code}</span>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}>
          <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
      </button>
      {open && (
        <div className="sp-phone-dropdown"
          onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeList(); btnRef.current?.focus(); } }}>
          <div className="sp-phone-search-wrap">
            <input
              ref={searchRef}
              aria-label={searchPlaceholder || t('signup.search_country', 'Search country...')}
              type="text"
              className="sp-phone-search"
              placeholder={searchPlaceholder || "Search country..."}
              value={search}
              onChange={e => setSearch(e.target.value)}
              // Enter picks the top match instead of submitting the step form
              onKeyDown={e => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return; // 229: IME confirming a word
                e.preventDefault();
                if (enterTarget) pick(enterTarget);
              }}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="search"
              autoFocus
            />
            {search && (
              <button type="button" className="sp-phone-search-clear"
                aria-label={t('signup.clear_search', 'Clear search')} title={t('signup.clear_search', 'Clear search')}
                onClick={() => { setSearch(''); searchRef.current?.focus(); }}>
                <Xmark width={14} height={14} />
              </button>
            )}
          </div>
          <div className="sp-phone-list" ref={listRef}>
            {filtered.map(c => (
              <button
                key={c.iso || `${c.code}-${c.name}`}
                type="button"
                className={`sp-phone-option${c === selected ? ' active' : ''}${c === enterTarget ? ' sp-phone-option-next' : ''}`}
                onClick={() => pick(c)}
              >
                <span className="sp-phone-flag">{c.flag}</span>
                <span className="sp-phone-option-name">{c.name}</span>
                <span className="sp-phone-option-code">{c.code}</span>
              </button>
            ))}
            {filtered.length === 0 && (
              <p className="sp-phone-empty" role="status" dir={i18n.dir()} style={{ direction: i18n.dir() }}>
                {t('signup.no_country_match', 'No country matches "{{query}}"', { query: `\u2068${search.trim()}\u2069` })}
              </p>
            )}
          </div>
        </div>
      )}
      <input
        ref={telRef}
        id={id}
        type="tel"
        className="sp-phone-input"
        autoComplete="tel-national"
        aria-invalid={invalid || undefined}
        value={value}
        onChange={e => onChange(e.target.value.replace(/[^0-9]/g, ''))}
        placeholder={placeholder || 'Phone number'}
      />
    </div>
  );
}

/* ────────────────────────────────────────────────────────────
   Signup: three screens, from Figma ("Signup — 3 screens", file RMbN…, 2026-11-06).
   1 work email → 2 the 6-digit code → 3 workspace. The address is proved first, so the account
   is created verified and the trial starts at once. The company email is the work email; the
   phones are set later in Settings. An old-form account left unverified is taken over here.
   Links out of this page are plain <a>, and it leaves by a full page load: the ad tags load
   here, and the Meta Pixel has no off switch, so a route change would carry it into the app.
   ──────────────────────────────────────────────────────────── */
const TOTAL_STEPS = 3;
const NARROW_QUERY = '(max-width: 1023px)';
const IMAGE_DIR = '/assets/images/signup';
const STEP_PHOTOS = { 1: 'courier', 2: 'team', 3: 'depot' };
const PHOTO_SIZES = '(max-width: 1023px) 100vw, 592px';
const photoSrcSet = (name) => `${IMAGE_DIR}/photo-${name}-780.webp 780w, ${IMAGE_DIR}/photo-${name}.webp 1184w`;
// Where Traseallo works (owner, 2026-10-19), under the panel. Names come from the browser.
const PANEL_MARKETS = ['AE', 'SA', 'EG', 'SY', 'IT', 'ES', 'BR'];

// Emails inside Arabic/Urdu sentences: keep them left-to-right (LRI … PDI)
const ltr = (v) => `${String.fromCharCode(0x2066)}${v}${String.fromCharCode(0x2069)}`;
const emailKey = (v) => v.trim().toLowerCase();
const isEmail = (v) => /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(v) && v.length <= 100; // as the API's normaliseSignupEmail
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function useIsNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW_QUERY);
    const onChange = (e) => setNarrow(e.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

// Country names in the UI language; the English name if the browser has none
function useRegionName() {
  const { i18n } = useTranslation();
  const lang = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  const names = useMemo(() => {
    try { return new Intl.DisplayNames([lang], { type: 'region' }); } catch { return null; }
  }, [lang]);
  return (iso, fallback = iso) => {
    try { return names?.of(iso) || fallback; } catch { return fallback; }
  };
}

const knownCountry = (raw) => {
  const iso = String(raw || '').toUpperCase();
  return ACCOUNT_COUNTRIES.some((c) => c.code === iso) ? iso : '';
};

// The new account's country: ?cc=XX from the link (traseallo.es sends cc=ES; that domain can't share
// the cookie), else the tr_cc cookie traseallo.com sets from Cloudflare's country header, else the
// browser's locale. English locales say little ("en-US" is common everywhere), so those are skipped.
// The locale is only a guess (`firm: false`): the API's answer on step 1 replaces it, or fills in
// for an empty iso, because that is where the visitor really is.
function detectCountry(search) {
  const fromLink = new URLSearchParams(search).get('cc');
  const fromCookie = document.cookie.match(/(?:^|;\s*)tr_cc=([A-Za-z]{2})(?:;|$)/)?.[1];
  let fromLocale = '';
  try {
    const locale = new Intl.Locale(navigator.language);
    if (locale.language !== 'en') fromLocale = locale.region || '';
  } catch { /* an odd locale tag: nothing to learn from it */ }
  const firm = knownCountry(fromLink) || knownCountry(fromCookie);
  return firm ? { iso: firm, firm: true } : { iso: knownCountry(fromLocale), firm: false };
}

function SignupLogo({ onPhoto = false }) {
  const { t } = useTranslation();
  return (
    <a href="/login" className={`su-logo${onPhoto ? ' on-photo' : ''}`} aria-label={t('signup.logo_link')}>
      {/* The brand file's approved lockup (Logo › Primary lockup, logo-full-color@3x.png, and the white one
          on photos), pin, wordmark and "DELIVER WITHOUT LIMITS" as one image: never redrawn (owner, Nov 18 2026).
          160px wide is the brand's smallest size for this lockup on screens. */}
      <img src={`${IMAGE_DIR}/${onPhoto ? 'logo-brand-white' : 'logo-brand'}.webp`} alt="Traseallo" width={onPhoto ? 160 : 186} height={onPhoto ? 38 : 44} />
    </a>
  );
}

function StepProgress({ step }) {
  const { t } = useTranslation();
  return (
    <div className="su-step">
      <div className="su-progress" aria-hidden="true">
        {Array.from({ length: TOTAL_STEPS }, (_, i) => {
          const n = i + 1;
          return <span key={n} className={n === step ? 'is-current' : n < step ? 'is-done' : ''} />;
        })}
      </div>
      <p>{t('signup.flow.step_of', { current: step, total: TOTAL_STEPS })}</p>
    </div>
  );
}

function Field({ id, label, error, children }) {
  return (
    <div className="su-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && <p id={`${id}-error`} className="su-error" role="alert">{error}</p>}
    </div>
  );
}

function SubmitButton({ busy, busyLabel, children }) {
  return (
    <button type="submit" className="su-btn" disabled={busy}>
      {busy && <span className="su-spinner" aria-hidden="true" />}
      <span>{busy ? busyLabel : children}</span>
    </button>
  );
}

// A flag for a country: the emoji, or the two letters in a small badge where the device draws no
// flag emoji (Windows)
function Flag({ iso }) {
  if (!iso) return <img className="su-flag-globe" src={`${IMAGE_DIR}/globe.svg`} alt="" width="16" height="16" />;
  return canDrawFlags()
    ? <span className="su-flag" aria-hidden="true">{flagEmoji(iso)}</span>
    : <span className="su-flag su-flag-code" aria-hidden="true">{iso.toUpperCase()}</span>;
}

// Open/close for a field's own list: a click outside or Esc closes it (Esc puts focus back on the
// field's button), and so does focus leaving the field
function usePickerMenu() {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const wrapProps = {
    ref: wrapRef,
    // Only when focus really moved elsewhere. Safari's buttons take no focus, so a click on a row
    // blurs the search box with no target: closing then would lose the click.
    onBlur: (e) => { if (open && e.relatedTarget && !wrapRef.current?.contains(e.relatedTarget)) setOpen(false); },
    onKeyDown: (e) => {
      if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); buttonRef.current?.focus(); }
    },
  };
  return { open, setOpen, wrapProps, buttonRef };
}

const Chevron = () => (
  <svg className="su-pick-chev" width="12" height="12" viewBox="0 0 10 10" fill="none" aria-hidden="true">
    <path d="M2 3.5L5 6.5L8 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// The account's country (it sets the currency): every country the phone picker has, with flags,
// names in the UI language and a search. It starts on the detected country; with none, it asks.
function CountryField({ iso, onChange, error }) {
  const { t, i18n } = useTranslation();
  const regionName = useRegionName();
  const { open, setOpen, wrapProps, buttonRef } = usePickerMenu();
  const [search, setSearch] = useState('');
  const close = () => { setOpen(false); setSearch(''); };

  const rows = useMemo(() => {
    const collator = new Intl.Collator(i18n.resolvedLanguage || 'en');
    return ACCOUNT_COUNTRIES
      .map((c) => ({ iso: c.code, name: c.name, code: '', local: regionName(c.code, c.name) }))
      .sort((a, b) => collator.compare(a.local, b.local));
  }, [i18n.resolvedLanguage]); // eslint-disable-line react-hooks/exhaustive-deps

  const query = foldText(search);
  const filtered = query
    ? rows.map((c) => ({ c, score: countryScore(c, query, c.local) }))
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.c)
    : rows;

  // The chosen country shows at the top of the list when it opens
  const listRef = useRef(null);
  useEffect(() => {
    if (open) listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
  }, [open]);

  const pick = (c) => { onChange(c.iso); close(); buttonRef.current?.focus(); };
  const name = iso ? regionName(iso) : '';

  return (
    <div className="su-field su-pick-field" {...wrapProps}>
      <label id="signupCountry-label" htmlFor="signupCountry">{t('signup.flow.country_label', 'Country')}</label>
      <button type="button" id="signupCountry" ref={buttonRef} className={`su-input su-pick${iso ? '' : ' is-empty'}`}
        aria-haspopup="listbox" aria-expanded={open} aria-invalid={!!error || undefined}
        aria-describedby={error ? 'signupCountry-error' : 'signupPlace-hint'}
        onClick={() => (open ? close() : setOpen(true))}>
        <Flag iso={iso} />
        <span className="su-pick-text">{name || t('signup.flow.country_choose', 'Select country')}</span>
        <Chevron />
      </button>
      {open && (
        <div className="su-country-menu su-pick-menu is-wide">
          <input
            className="su-country-search"
            aria-label={t('signup.search_country')}
            placeholder={t('signup.search_country')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            // Enter picks the top match instead of submitting the form
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229) return;
              e.preventDefault();
              if (query && filtered[0]) pick(filtered[0]);
            }}
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            autoFocus
          />
          <div className="su-country-list" role="listbox" aria-labelledby="signupCountry-label" ref={listRef}>
            {filtered.map((c) => (
              <button key={c.iso} type="button" role="option" aria-selected={c.iso === iso}
                className={c.iso === iso ? 'is-selected' : ''} onClick={() => pick(c)}>
                <Flag iso={c.iso} />
                <span>{c.local}</span>
              </button>
            ))}
            {filtered.length === 0 && (
              <p role="status">{t('signup.no_country_match', { query: ltr(search.trim()) })}</p>
            )}
          </div>
        </div>
      )}
      {error && <p id="signupCountry-error" className="su-error" role="alert">{error}</p>}
    </div>
  );
}

// The language of the dashboard: the whole page switches as soon as one is picked, and the choice
// carries into the dashboard after signup (i18next keeps it). The same 12 languages as the switcher.
function LanguageField() {
  const { t, i18n } = useTranslation();
  const { open, setOpen, wrapProps, buttonRef } = usePickerMenu();
  const current = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  const chosen = SUPPORTED_LANGUAGES.find((l) => l.code === current) || SUPPORTED_LANGUAGES[0];
  const names = useMemo(() => {
    try { return new Intl.DisplayNames([current], { type: 'language' }); } catch { return null; }
  }, [current]);
  const nameIn = (code) => { try { return names?.of(code) || ''; } catch { return ''; } };

  const listRef = useRef(null);
  useEffect(() => {
    if (open) listRef.current?.querySelector('[aria-selected="true"]')?.focus();
  }, [open]);

  const pick = (code) => {
    i18n.changeLanguage(code);
    applyDocumentLanguage(code);
    setOpen(false);
    buttonRef.current?.focus();
  };
  // Up and Down move between the languages
  const onListKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...(listRef.current?.querySelectorAll('button') || [])];
    const at = items.indexOf(document.activeElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <div className="su-field su-pick-field" {...wrapProps}>
      <label id="signupLanguage-label" htmlFor="signupLanguage">{t('signup.flow.language_label', 'Language')}</label>
      <button type="button" id="signupLanguage" ref={buttonRef} className="su-input su-pick"
        aria-haspopup="listbox" aria-expanded={open} aria-describedby="signupPlace-hint"
        onClick={() => setOpen((o) => !o)}>
        <Language className="su-pick-icon" width={17} height={17} aria-hidden="true" />
        <span className="su-pick-text" lang={chosen.code} dir={chosen.dir}>{chosen.label}</span>
        <Chevron />
      </button>
      {open && (
        <div className="su-country-menu su-pick-menu is-end">
          <div className="su-country-list su-lang-list" role="listbox" aria-labelledby="signupLanguage-label" ref={listRef} onKeyDown={onListKey}>
            {SUPPORTED_LANGUAGES.map((l) => {
              const local = l.code === current ? '' : nameIn(l.code);
              return (
                <button key={l.code} type="button" role="option" aria-selected={l.code === chosen.code}
                  className={l.code === chosen.code ? 'is-selected' : ''} onClick={() => pick(l.code)}>
                  <span lang={l.code} dir={l.dir}>{l.label}</span>
                  {local && local !== l.label && <small>{local}</small>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Desktop: the photo for this step, with the words around it. The white card has the design's
// testimonial layout (statement, who, wordmark), filled with product facts: the design's quotes,
// people and logos are invented and marked as placeholders that must not ship. Real quotes with
// written permission go in the same keys.
function PanelCard({ step, short = false }) {
  const { t } = useTranslation();
  return (
    <div className={short ? 'su-card su-mcard' : 'su-card'}>
      <p className="su-card-quote">{t(`signup.flow.panel_${step}_${short ? 'short' : 'statement'}`)}</p>
      <div className="su-card-by">
        <div className="su-card-who">
          <p className="su-card-name">{t(`signup.flow.panel_${step}_point`)}</p>
          <p className="su-card-role">{t(`signup.flow.panel_${step}_detail`)}</p>
        </div>
        {!short && <span className="su-card-tag">{t(`signup.flow.panel_${step}_tag`)}</span>}
      </div>
    </div>
  );
}

function BrandPanel({ step }) {
  const { t } = useTranslation();
  const regionName = useRegionName();
  return (
    <aside className="su-panel" aria-label={t('signup.why_title')}>
      <h2>{t(`signup.flow.panel_${step}_title`)}</h2>
      <p className="su-panel-text">{t(`signup.flow.panel_${step}_text`)}</p>
      <div className="su-showcase">
        <div className="su-photo">
          <img key={step} srcSet={photoSrcSet(STEP_PHOTOS[step])} sizes={PHOTO_SIZES}
            src={`${IMAGE_DIR}/photo-${STEP_PHOTOS[step]}.webp`} alt="" width="592" height="300" fetchpriority="high" />
        </div>
        <PanelCard step={step} />
      </div>
      <div className="su-trust">
        <p>{t('signup.flow.trust')}</p>
        <ul>{PANEL_MARKETS.map((iso) => <li key={iso}>{regionName(iso)}</li>)}</ul>
      </div>
    </aside>
  );
}

// Phones and tablets: the panel becomes a photo banner with the logo over it, and a short card
// floating over its lower edge
function PhotoBanner({ step }) {
  return (
    <>
      <div className="su-banner">
        <img key={step} srcSet={photoSrcSet(STEP_PHOTOS[step])} sizes={PHOTO_SIZES}
          src={`${IMAGE_DIR}/photo-${STEP_PHOTOS[step]}-780.webp`} alt="" fetchpriority="high" />
        <SignupLogo onPhoto />
      </div>
      <PanelCard step={step} short />
    </>
  );
}

// What's typed is kept for this browser tab, so leaving signup by accident (the back gesture on
// mobile) and coming back doesn't wipe it. Passwords are never saved.
const DRAFT_KEY = 'traseallo.signupDraft';
function readDraft() {
  try {
    const d = JSON.parse(sessionStorage.getItem(DRAFT_KEY));
    return d && typeof d === 'object' ? d : {};
  } catch { return {}; }
}
const draftText = (d, key, fallback = '') => (typeof d[key] === 'string' ? d[key] : fallback);
const browserTimezone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined; } catch { return undefined; }
};

export default function SignupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const { login } = useContext(AuthContext);
  const lang = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0];
  const isRTL = ['ar', 'ur'].includes(lang);
  const isNarrow = useIsNarrow();
  const [draft] = useState(readDraft);

  const [email, setEmail] = useState(draftText(draft, 'email'));
  const [codeSentTo, setCodeSentTo] = useState(draftText(draft, 'codeSentTo'));  // who the code went to
  const [resendAt, setResendAt] = useState(Number(draft.resendAt) || 0);         // when Resend unlocks (ms)
  const [ticket, setTicket] = useState(draftText(draft, 'ticket'));              // proof the address is verified
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [shake, setShake] = useState(0);
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(Date.now);

  const [companyName, setCompanyName] = useState(draftText(draft, 'companyName'));
  const [country, setCountry] = useState(() => (draftText(draft, 'countryIso')
    ? { iso: draft.countryIso, firm: draft.countryFirm === true }
    : detectCountry(location.search))); // iso '' = not known yet
  const [adminName, setAdminName] = useState(draftText(draft, 'adminName'));
  // The WhatsApp number (owner, Nov 18 2026). Its dial code follows the country above until the person
  // picks another in the phone field (firm); then it stays theirs.
  const [phone, setPhone] = useState(draftText(draft, 'phone'));
  const [phonePick, setPhonePick] = useState(() => (draftText(draft, 'phoneCode')
    ? { code: draft.phoneCode, iso: draftText(draft, 'phoneIso') } : null));
  const [, setCodesLoaded] = useState(0);
  useEffect(() => { loadCountries().then(() => setCodesLoaded((n) => n + 1)); }, []);
  const countryDial = country.iso ? SHARED_CODES.find((c) => c.iso?.toUpperCase() === country.iso.toUpperCase()) : null;
  const dial = phonePick || (countryDial ? { code: countryDial.code, iso: countryDial.iso } : { code: '', iso: '' });
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const pwCaps = useCapsLock();

  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false); // a code is being checked (a resend is `loading`)
  const [globalError, setGlobalError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  // Each step is its own history entry (?step=2), so browser Back/Forward and the mobile back
  // gesture move between steps instead of leaving signup. A step only opens once the one before
  // it passed. A verified address never sees the code screen again.
  const wantedStep = Number(new URLSearchParams(location.search).get('step')) || 1;
  const step = codeSentTo && wantedStep >= 2 ? (ticket ? 3 : 2) : 1;
  const stepUrl = (n) => ({ pathname: location.pathname, search: n > 1 ? `?step=${n}` : '' });
  useEffect(() => {
    if (wantedStep !== step) navigate(stepUrl(step), { replace: true });
  }, [wantedStep, step]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
        email, codeSentTo, resendAt, ticket, companyName, countryIso: country.iso, countryFirm: country.firm, adminName,
        phone, phoneCode: phonePick?.code || '', phoneIso: phonePick?.iso || '',
      }));
    } catch { /* storage blocked: the form still works, it just isn't restored */ }
  }, [email, codeSentTo, resendAt, ticket, companyName, country, adminName, phone, phonePick]);

  // The next screens' photos are fetched early, so a step change never shows an empty frame
  useEffect(() => {
    Object.values(STEP_PHOTOS).forEach((name) => {
      const img = new Image();
      img.sizes = PHOTO_SIZES;
      img.srcset = photoSrcSet(name);
    });
  }, []);

  // Requests outlive the page, and react-router's navigate still works after unmount, so an answer
  // only counts if nothing changed while it ran (unmounting, changing step and editing the email
  // all bump this)
  const requestRef = useRef(0);
  // A resend has its own: checking a code while one runs must not cancel it
  const resendRef = useRef(0);
  useEffect(() => () => { requestRef.current += 1; resendRef.current += 1; }, []);

  // Back to the email screen. An entry we pushed is popped (not replaced), so history never holds
  // two email screens; pendingBackRef stops a double click from popping twice.
  const pendingBackRef = useRef(null);
  useEffect(() => {
    if (pendingBackRef.current !== location.key) pendingBackRef.current = null;
  }, [location.key]);
  const goToEmailStep = () => {
    if (pendingBackRef.current === location.key) return;
    if (location.state?.fromEmailStep) { pendingBackRef.current = location.key; navigate(-1); }
    else navigate(stepUrl(1), { replace: true });
  };

  // On every step change: drop the last step's messages and put the cursor in the first field.
  // On a phone the first screen waits for a tap, so the keyboard doesn't cover the page on arrival.
  const emailRef = useRef(null);
  const codeRef = useRef(null);
  const companyRef = useRef(null);
  const keepErrorsRef = useRef(false);
  const shownStepRef = useRef(null);
  useEffect(() => {
    const firstPaint = shownStepRef.current === null;
    if (shownStepRef.current === step) return;
    shownStepRef.current = step;
    requestRef.current += 1;
    resendRef.current += 1;
    setLoading(false);
    setChecking(false);
    if (keepErrorsRef.current) keepErrorsRef.current = false;
    else if (!firstPaint) { setFieldErrors({}); setGlobalError(''); setNotice(''); }
    if (firstPaint && isNarrow) return;
    ({ 1: emailRef, 2: codeRef, 3: companyRef })[step].current?.focus({ preventScroll: true });
    if (!firstPaint) window.scrollTo(0, 0);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  // Countdown to Resend
  const secondsLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));
  useEffect(() => {
    setNow(Date.now());
    if (step !== 2 || resendAt <= Date.now()) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step, resendAt]);

  const clearFieldError = (field) => {
    setFieldErrors((prev) => { const n = { ...prev }; delete n[field]; return n; });
  };

  /* ── The API's answers for sending a code; true when one is on its way ── */
  const requestCode = async (key) => {
    const res = await fetch(`${API_URL}/public/signup-email/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: key }),
    });
    const data = await res.json();
    return { ...data, rateLimited: res.status === 429 };
  };
  const sendFailure = (data, fallback) => {
    if (data.rateLimited) return t('signup_success.change_email_rate_limited');
    return data.code === 'EMAIL_FAILED' ? t('signup.flow.email_failed') : fallback;
  };

  /* ── Step 1: send the code ── */
  const editEmail = (value) => {
    setEmail(value);
    clearFieldError('email');
    setGlobalError('');
    // A code or ticket proves one address; a different address starts again
    if (emailKey(value) !== codeSentTo) {
      requestRef.current += 1;
      setLoading(false);
      setCodeSentTo(''); setTicket(''); setCode(''); setCodeError('');
    }
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    const key = emailKey(email);
    if (!key) { setFieldErrors({ email: t('signup.flow.email_required') }); return; }
    if (!isEmail(key)) { setFieldErrors({ email: t('signup.flow.email_invalid') }); return; }
    const forward = { state: { fromEmailStep: true } };
    // Came back without changing anything: carry on where they were
    if (key === codeSentTo && (ticket || Date.now() < resendAt)) { navigate(stepUrl(ticket ? 3 : 2), forward); return; }

    setLoading(true);
    setGlobalError('');
    const request = ++requestRef.current;
    try {
      const data = await requestCode(key);
      if (request !== requestRef.current) return;
      if (data.success) {
        setEmail(key);
        setCodeSentTo(key);
        setResendAt(Date.now() + (data.resend_in ?? 30) * 1000);
        setCode(''); setCodeError('');
        setCountry((c) => (!c.firm && knownCountry(data.country) ? { iso: knownCountry(data.country), firm: false } : c));
        navigate(stepUrl(2), forward);
      } else if (data.code === 'EMAIL_INVALID') setFieldErrors({ email: t('signup.flow.email_invalid') });
      else setGlobalError(sendFailure(data, t('signup.signup_failed')));
    } catch {
      if (request === requestRef.current) setGlobalError(t('signup.connection_error'));
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  };

  /* ── Step 2: check the code. Runs by itself on the sixth digit ── */
  const submitCode = async (value) => {
    if (checking) return;
    if (value.length !== CODE_LENGTH) { setCodeError(t('signup_success.code_incomplete')); return; }
    setChecking(true);
    setCodeError('');
    setNotice('');
    const request = ++requestRef.current;
    try {
      const res = await fetch(`${API_URL}/public/signup-email/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: codeSentTo, code: value }),
      });
      const data = await res.json();
      if (request !== requestRef.current) return;
      if (data.success) {
        setTicket(data.ticket);
        navigate(stepUrl(3), { replace: true }); // Back from step 3 skips the used code screen
        return;
      }
      // Our failure, not theirs: a right code must not read as a wrong one
      if (res.status >= 500) { setCodeError(t('signup.connection_error')); return; }
      const messages = {
        CODE_EXPIRED: 'signup_success.code_expired',
        CODE_LOCKED: 'signup_success.code_locked',
        RATE_LIMITED: 'signup_success.change_email_rate_limited',
      };
      // A 429 from the limit on all of /api/public has no code of its own
      setCodeError(t(res.status === 429 ? messages.RATE_LIMITED : messages[data.code] || 'signup_success.code_invalid'));
      setShake((n) => n + 1);
    } catch {
      if (request === requestRef.current) setCodeError(t('signup.connection_error'));
    } finally {
      if (request === requestRef.current) setChecking(false);
    }
  };

  // The boxes stay usable meanwhile: this can take seconds, and the earlier code still works
  const resendCode = async () => {
    if (loading || checking || secondsLeft > 0) return;
    setLoading(true);
    setCode('');
    setCodeError('');
    setNotice('');
    codeRef.current?.focus({ preventScroll: true });
    const resend = ++resendRef.current;
    try {
      const data = await requestCode(codeSentTo);
      if (resend !== resendRef.current) return;
      if (data.success) {
        setResendAt(Date.now() + (data.resend_in ?? 30) * 1000);
        setNotice(t('signup.flow.code_resent'));
      } else setCodeError(sendFailure(data, t('signup_success.resend_error')));
    } catch {
      if (resend === resendRef.current) setCodeError(t('signup.connection_error'));
    } finally {
      if (resend === resendRef.current) setLoading(false);
    }
  };

  /* ── Step 3: create the account ── */
  const validateWorkspace = () => {
    const errors = {};
    if (!companyName.trim()) errors.company_name = t('signup.company_name_required');
    if (!adminName.trim()) errors.full_name = t('signup.flow.name_required');
    if (!country.iso) errors.country = t('signup.flow.country_required', 'Choose your country');
    // A rough check here; the API checks the length for the dial code (lib/validation.js phoneProblem)
    const national = phone.replace(/^0+/, '');
    if (!phone) errors.phone = t('signup.flow.whatsapp_required', 'Enter your WhatsApp number.');
    else if (!dial.code || national.length < 6 || dial.code.replace(/\D/g, '').length + national.length > 15) {
      errors.phone = t('signup.flow.whatsapp_invalid', 'Check the number: it looks incomplete.');
    }
    // Shared policy (src/lib/validation.js) plus the stricter owner-account rule that
    // POST /public/signup-complete also enforces: upper + lower case and a number
    const pwError = passwordError(password, t);
    if (!password) errors.password = t('signup.password_required');
    else if (pwError) errors.password = pwError;
    else if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) errors.password = t('signup.password_complexity');
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // The address has to be proved again (ticket expired, or it got an account in the meantime)
  const backToEmailWith = (message) => {
    setTicket(''); setCodeSentTo(''); setCode('');
    keepErrorsRef.current = true;
    setGlobalError(message);
    navigate(stepUrl(1), { replace: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading || !validateWorkspace()) return;
    setLoading(true);
    setGlobalError('');
    const conversionId = newConversionId('reg');
    let leaving = false;
    try {
      const res = await fetch(`${API_URL}/public/signup-complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: codeSentTo,
          ticket,
          company_name: companyName.trim(),
          full_name: adminName.trim(),
          password,
          // Leading zeros of the national number dropped: +971 050 … is +971 50 …
          phone: `${dial.code}${phone.replace(/^0+/, '')}`,
          country_iso: country.iso,
          timezone: browserTimezone(),
          lang,
          meta: metaRequestFields(conversionId),
        }),
      });
      const data = await res.json();
      if (data.success) {
        try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* nothing saved */ }
        // The API sends Meta's server copy with the same ID (lib/tracking.js). Waits only for
        // the details to be hashed (enhanced conversions), one event after the other, so each
        // carries its own and the hits are queued before the page is left.
        try {
          await trackConversion(conversionId, {
            meta: 'CompleteRegistration',
            ga: 'sign_up',
            gaParams: { method: 'email' },
            ads: 'sign_up',
            user: { email: codeSentTo, fullName: adminName },
          });
          await trackTrialStart({ email: codeSentTo, verifiedBy: 'code' });
        } catch { /* tracking never blocks the signup */ }
        // Straight into the dashboard. The sign-in call gives the tags' hits time to leave.
        leaving = true;
        const session = await login(codeSentTo, password, { leavingPage: true });
        if (!session.success) {
          try { sessionStorage.setItem(SIGNUP_READY_KEY, codeSentTo); } catch { /* the page just won't be filled in */ }
        }
        window.location.replace(session.success ? '/live-map?welcome=1' : '/login');
      } else if (data.code === 'TICKET_INVALID') backToEmailWith(t('signup.flow.ticket_expired'));
      else if (data.code === 'EMAIL_TAKEN') backToEmailWith(t('signup.flow.email_taken'));
      else if (data.code === 'COMPANY_TAKEN') setFieldErrors({ company_name: t('signup.flow.company_taken') });
      else if (data.code === 'PHONE_INVALID') setFieldErrors({ phone: t('signup.flow.whatsapp_invalid', 'Check the number: it looks incomplete.') });
      else if (data.field) setFieldErrors({ [data.field]: data.message });
      else setGlobalError(data.message || t('signup.signup_failed'));
    } catch {
      setGlobalError(t('signup.connection_error'));
    } finally {
      if (!leaving) setLoading(false);
    }
  };

  const passwordScore = scorePassword(password, { requireMixedCase: true });
  const passwordLevel = passwordScore
    ? `${t(`resetPassword.strength_${['weak', 'fair', 'good', 'strong'][passwordScore - 1]}`)}: `
    : '';

  return (
    <div className="su-page" dir={isRTL ? 'rtl' : 'ltr'}>
      {isNarrow && <PhotoBanner step={step} />}

      {/* Language Switcher (shared with the dispatch + merchant auth pages) */}
      <div className="su-lang"><LanguageSwitcher /></div>

      <main className="su-side">
        {!isNarrow && <SignupLogo />}

        <div className="su-form-wrap">
          <ConnectBanner mode="signup" />
          {globalError && (
            <div className="su-alert" role="alert">
              <WarningTriangle width={18} height={18} /><span>{globalError}</span>
            </div>
          )}

          {/* ══════════ 1 · Your email ══════════ */}
          {step === 1 && (
            <form className="su-form su-fade-in" onSubmit={handleEmailSubmit} noValidate>
              <StepProgress step={1} />
              <div className="su-heading">
                <h1>{t('signup.start_free_trial')}</h1>
                <p>{t('signup.flow.email_subtitle')}</p>
              </div>
              <Field id="signupEmail" label={t('signup.admin_email')} error={fieldErrors.email}>
                <input
                  ref={emailRef}
                  id="signupEmail"
                  className="su-input"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  dir="ltr"
                  value={email}
                  onChange={(e) => editEmail(e.target.value)}
                  placeholder={t('signup.admin_email_placeholder')}
                  aria-invalid={!!fieldErrors.email || undefined}
                  aria-describedby={fieldErrors.email ? 'signupEmail-error' : undefined}
                />
              </Field>
              <SubmitButton busy={loading} busyLabel={t('signup.checking')}>{t('signup.continue')}</SubmitButton>
              <p className="su-alt">
                {t('signup.already_have_account')}{' '}
                <a href="/login">{t('signup.sign_in')}</a>
              </p>
            </form>
          )}

          {/* ══════════ 2 · Verify email ══════════ */}
          {step === 2 && (
            <form className="su-form su-fade-in" onSubmit={(e) => { e.preventDefault(); submitCode(code); }} noValidate>
              <StepProgress step={2} />
              <div className="su-heading">
                <h1>{t('signup.flow.code_title')}</h1>
                <p>{t('signup_success.code_sent_email', { email: ltr(codeSentTo) })}</p>
              </div>
              <p className="su-alt">
                {t('signup.flow.wrong_address')}{' '}
                <button type="button" onClick={goToEmailStep}>{t('signup_success.change_email')}</button>
              </p>
              <div>
                <CodeBoxes
                  id="signupCode"
                  prefix="su"
                  value={code}
                  // Edits wait for the check to finish; making the field read only instead would
                  // close the keyboard on Android, and leave it closed after a wrong code
                  onChange={(v) => {
                    if (checking) return;
                    setCode(v);
                    setCodeError('');
                    if (v.length === CODE_LENGTH) submitCode(v);
                  }}
                  invalid={!!codeError}
                  inputRef={codeRef}
                  label={t('signup_success.code_label')}
                  describedBy={codeError ? 'signupCode-error' : undefined}
                  shake={shake}
                />
                {codeError && <p id="signupCode-error" className="su-error su-code-error" role="alert">{codeError}</p>}
              </div>
              <SubmitButton busy={checking} busyLabel={t('signup.checking')}>{t('signup.flow.verify_btn')}</SubmitButton>
              <p className="su-alt">
                {t('signup.flow.no_code')}{' '}
                {secondsLeft > 0
                  ? <span className="su-wait">{t('signup.flow.resend_in', { time: clock(secondsLeft) })}</span>
                  : <button type="button" onClick={resendCode} disabled={loading}>{t('signup_success.resend_code_btn')}</button>}
              </p>
              {notice && <p className="su-notice" role="status">{notice}</p>}
              {/* An address with an account gets an email instead of a code, and the page can't
                  say so without giving away who has one, so these two lines are for everybody */}
              <div className="su-hint">
                <p>{t('signup_success.tip_spam')}</p>
                <p>{t('signup.already_have_account')} <a href="/login">{t('signup.sign_in')}</a></p>
              </div>
            </form>
          )}

          {/* ══════════ 3 · Your workspace ══════════ */}
          {step === 3 && (
            <form className="su-form su-fade-in" onSubmit={handleSubmit} noValidate>
              <StepProgress step={3} />
              <div className="su-heading">
                <h1>{t('signup.flow.workspace_title')}</h1>
                <p>{t('signup.flow.workspace_subtitle')}</p>
              </div>
              {/* Lets password managers save the new login under the right address */}
              <input type="email" name="username" autoComplete="username" value={codeSentTo} readOnly hidden />
              <Field id="companyName" label={t('signup.company_name')} error={fieldErrors.company_name}>
                <input
                  ref={companyRef}
                  id="companyName"
                  className="su-input"
                  type="text"
                  autoComplete="organization"
                  value={companyName}
                  onChange={(e) => { setCompanyName(e.target.value); clearFieldError('company_name'); }}
                  placeholder={t('signup.company_name_placeholder')}
                  aria-invalid={!!fieldErrors.company_name || undefined}
                  aria-describedby={fieldErrors.company_name ? 'companyName-error' : undefined}
                />
              </Field>
              <div className="su-pick-block">
                <div className="su-pick-row">
                  <CountryField iso={country.iso} error={fieldErrors.country}
                    onChange={(iso) => { setCountry({ iso, firm: true }); clearFieldError('country'); }} />
                  <LanguageField />
                </div>
                <p id="signupPlace-hint" className="su-pick-hint">{t('signup.flow.place_hint', 'Your country sets the currency. You can change both later.')}</p>
              </div>
              <Field id="adminName" label={t('signup.flow.your_name')} error={fieldErrors.full_name}>
                <input
                  id="adminName"
                  className="su-input"
                  type="text"
                  autoComplete="name"
                  value={adminName}
                  onChange={(e) => { setAdminName(e.target.value); clearFieldError('full_name'); }}
                  placeholder={t('signup.admin_name_placeholder')}
                  aria-invalid={!!fieldErrors.full_name || undefined}
                  aria-describedby={fieldErrors.full_name ? 'adminName-error' : undefined}
                />
              </Field>
              <Field id="adminPhone" label={t('signup.flow.whatsapp_label', 'WhatsApp number')} error={fieldErrors.phone}>
                <PhoneInput
                  id="adminPhone"
                  value={phone}
                  onChange={(v) => { setPhone(v); clearFieldError('phone'); }}
                  phoneCode={dial.code}
                  phoneIso={dial.iso}
                  onPhoneCodeChange={(code, iso) => { setPhonePick({ code, iso }); clearFieldError('phone'); }}
                  placeholder={t('signup.flow.whatsapp_placeholder', 'Mobile number')}
                  searchPlaceholder={t('signup.search_country')}
                  invalid={!!fieldErrors.phone}
                />
                <p id="adminPhone-hint" className="su-pick-hint">{t('signup.flow.whatsapp_hint', 'With the country code. Our team helps you on WhatsApp.')}</p>
              </Field>
              <Field id="password" label={t('signup.password')} error={fieldErrors.password}>
                <div className="su-pw">
                  <input
                    id="password"
                    className="su-input"
                    name="new-password"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); clearFieldError('password'); }}
                    {...pwCaps.inputProps}
                    placeholder={t('signup.password_placeholder')}
                    aria-invalid={!!fieldErrors.password || undefined}
                    aria-describedby={fieldErrors.password ? 'password-error' : 'password-rule'}
                  />
                  <button type="button" className="su-pw-eye" onClick={() => setShowPw((p) => !p)} aria-pressed={showPw}
                    aria-label={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}
                    title={showPw ? t('auth.hide_password', 'Hide password') : t('auth.show_password', 'Show password')}>
                    {showPw ? <EyeClosed width={19} height={19} /> : <Eye width={19} height={19} />}
                  </button>
                </div>
                <CapsLockHint active={pwCaps.on} />
              </Field>
              <div className="su-strength" data-score={passwordScore}>
                <div className="su-strength-bars" aria-hidden="true">
                  {[1, 2, 3, 4].map((n) => <span key={n} className={n <= passwordScore ? 'is-on' : ''} />)}
                </div>
                <p id="password-rule">{passwordLevel}{t('signup.password_hint')}</p>
              </div>
              <SubmitButton busy={loading} busyLabel={t('signup.creating_account')}>{t('signup.start_trial_btn')}</SubmitButton>
            </form>
          )}
        </div>

        <p className="su-terms">
          <Trans i18nKey="signup.flow.terms" components={{
            terms: <a href="https://traseallo.com/terms" target="_blank" rel="noopener noreferrer" />,
            privacy: <a href="https://traseallo.com/privacy-policy" target="_blank" rel="noopener noreferrer" />,
          }} />
        </p>
      </main>

      {!isNarrow && <BrandPanel step={step} />}
    </div>
  );
}
