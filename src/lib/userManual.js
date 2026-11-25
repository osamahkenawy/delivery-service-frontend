/*
 * The user manual: one PDF per dashboard language in public/guides/manual
 * (source: docs/user-manual-2026-11). Any other language opens the English one.
 */
const MANUAL_LANGS = ['en', 'ar', 'es', 'fr', 'hi', 'ja', 'pt', 'sw', 'tl', 'tr', 'ur', 'zh'];

export function userManualFile(lang) {
  const code = String(lang || '').toLowerCase().split('-')[0];
  return `traseallo-user-manual-${MANUAL_LANGS.includes(code) ? code : 'en'}.pdf`;
}

export const userManualUrl = (lang) => `/guides/manual/${userManualFile(lang)}`;
