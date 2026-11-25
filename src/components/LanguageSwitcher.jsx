/**
 * LanguageSwitcher — the one language picker for the auth pages (dispatch login + signup,
 * merchant login + register). A dropdown of every language the app ships, shown in its own
 * script, that switches i18next and keeps <html dir/lang> in sync (Arabic + Urdu are RTL).
 *
 * The parent positions it (e.g. `.lp-lang-dropdown` / `.ca-topbar`); the pill and the menu
 * are styled in LanguageSwitcher.css. i18next's LanguageDetector caches the choice in
 * localStorage, so it survives reloads and carries into the app shell.
 *
 * variant="pill" (default) — globe + native language name + chevron, for the auth pages.
 * variant="compact" — globe + language code (EN / AR …), icon-only on phones; used by the
 *   Dashboard 2.0 preview's account menu.
 * variant="shell" — the redesigned app shell's top bar (Layout): tinted pill, Lucide globe + code.
 */
import { useState, useRef, useEffect, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Language, Check } from 'iconoir-react';
import { Globe } from 'lucide-react';
import './LanguageSwitcher.css';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English',   dir: 'ltr' },
  { code: 'ar', label: 'العربية',   dir: 'rtl' },
  { code: 'es', label: 'Español',   dir: 'ltr' },
  { code: 'pt', label: 'Português', dir: 'ltr' },
  { code: 'zh', label: '中文',       dir: 'ltr' },
  { code: 'ja', label: '日本語',     dir: 'ltr' },
  { code: 'fr', label: 'Français',  dir: 'ltr' },
  { code: 'ur', label: 'اردو',      dir: 'rtl' },
  { code: 'hi', label: 'हिन्दी',      dir: 'ltr' },
  { code: 'tl', label: 'Tagalog',   dir: 'ltr' },
  { code: 'tr', label: 'Türkçe',    dir: 'ltr' },
  { code: 'sw', label: 'Kiswahili', dir: 'ltr' },
];

const findLanguage = (lng = '') =>
  SUPPORTED_LANGUAGES.find(l => l.code === lng)
  || SUPPORTED_LANGUAGES.find(l => lng.split('-')[0] === l.code)
  || SUPPORTED_LANGUAGES[0];

/** Point <html dir> / <html lang> at a language code (RTL for Arabic + Urdu). */
export function applyDocumentLanguage(code) {
  const lang = findLanguage(code);
  document.documentElement.dir = lang.dir;
  document.documentElement.lang = lang.code;
}

export default function LanguageSwitcher({ className = '', variant = 'pill' }) {
  const shell = variant === 'shell';
  const compact = variant === 'compact' || shell;
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const toggleRef = useRef(null);
  const menuRef = useRef(null);
  const menuId = useId();

  const current = findLanguage(i18n.resolvedLanguage || i18n.language);

  // Keep the page direction right on first paint too (e.g. a reload while in Urdu)
  useEffect(() => { applyDocumentLanguage(current.code); }, [current.code]);

  // Close on outside click
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Move focus into the menu (onto the active language) when it opens
  useEffect(() => {
    if (open) menuRef.current?.querySelector('[aria-checked="true"]')?.focus();
  }, [open]);

  const choose = (code) => {
    i18n.changeLanguage(code);
    applyDocumentLanguage(code);
    setOpen(false);
    toggleRef.current?.focus();
  };

  const onMenuKeyDown = (e) => {
    const items = Array.from(menuRef.current?.querySelectorAll('[role="menuitemradio"]') || []);
    const idx = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); toggleRef.current?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(idx + 1) % items.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(idx - 1 + items.length) % items.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); items[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); items[items.length - 1]?.focus(); }
  };

  const label = t('auth.change_language', 'Change language');

  return (
    <div className={`lsw${compact ? ' lsw--compact' : ''}${shell ? ' lsw--shell' : ''}${className ? ` ${className}` : ''}`} ref={rootRef}>
      <button
        ref={toggleRef}
        type="button"
        className="lsw-toggle"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${label}: ${current.label}`}
        title={label}
        onClick={() => setOpen(o => !o)}
        onKeyDown={e => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}
      >
        {shell
          ? <Globe size={17} strokeWidth={1.75} absoluteStrokeWidth aria-hidden="true" />
          : <Language width={compact ? 20 : 16} height={compact ? 20 : 16} aria-hidden="true" />}
        {compact ? (
          <span className="lsw-code" aria-hidden="true">{current.code.toUpperCase()}</span>
        ) : (
          <>
            <span lang={current.code}>{current.label}</span>
            <svg className={`lsw-chevron${open ? ' open' : ''}`} width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </>
        )}
      </button>

      {open && (
        <div id={menuId} className="lsw-menu" role="menu" aria-label={label} ref={menuRef} onKeyDown={onMenuKeyDown}>
          {SUPPORTED_LANGUAGES.map(lang => {
            const active = lang.code === current.code;
            return (
              <button
                key={lang.code}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                lang={lang.code}
                className={`lsw-option${active ? ' active' : ''}`}
                onClick={() => choose(lang.code)}
              >
                {compact && <span className="lsw-option-code" aria-hidden="true">{lang.code.toUpperCase()}</span>}
                <span className="lsw-option-label">{lang.label}</span>
                {active && <Check width={14} height={14} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
