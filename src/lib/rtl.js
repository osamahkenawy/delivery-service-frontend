/**
 * Right-to-left languages shipped by the app. Layout sets <html dir="rtl"> for these,
 * so inline layout decisions (drawer side, icon padding, tooltip anchors) must use the
 * same list — otherwise Urdu gets LTR positioning inside an RTL page.
 */
export const RTL_LANGS = ['ar', 'ur'];

export const isRtlLang = (lang) => RTL_LANGS.includes(String(lang || '').split('-')[0].toLowerCase());
