/**
 * The languages a customer can get WhatsApp messages in (release T): Meta's template languages, the same list
 * as the backend's lib/whatsapp-langs.js. Names are shown in the dashboard's language with Intl.DisplayNames,
 * else in English.
 */
export const WA_LANGS = [
  ['af', 'Afrikaans'], ['sq', 'Albanian'], ['ar', 'Arabic'], ['ar_EG', 'Arabic (Egypt)'], ['ar_AE', 'Arabic (UAE)'],
  ['ar_LB', 'Arabic (Lebanon)'], ['ar_MA', 'Arabic (Morocco)'], ['ar_QA', 'Arabic (Qatar)'], ['az', 'Azerbaijani'],
  ['be_BY', 'Belarusian'], ['bn', 'Bengali'], ['bn_IN', 'Bengali (India)'], ['bg', 'Bulgarian'], ['ca', 'Catalan'],
  ['zh_CN', 'Chinese (China)'], ['zh_HK', 'Chinese (Hong Kong)'], ['zh_TW', 'Chinese (Taiwan)'], ['hr', 'Croatian'],
  ['cs', 'Czech'], ['da', 'Danish'], ['prs_AF', 'Dari'], ['nl', 'Dutch'], ['nl_BE', 'Dutch (Belgium)'], ['en', 'English'],
  ['en_GB', 'English (UK)'], ['en_US', 'English (US)'], ['en_AE', 'English (UAE)'], ['en_AU', 'English (Australia)'],
  ['en_CA', 'English (Canada)'], ['en_GH', 'English (Ghana)'], ['en_IE', 'English (Ireland)'], ['en_IN', 'English (India)'],
  ['en_JM', 'English (Jamaica)'], ['en_MY', 'English (Malaysia)'], ['en_NZ', 'English (New Zealand)'], ['en_QA', 'English (Qatar)'],
  ['en_SG', 'English (Singapore)'], ['en_UG', 'English (Uganda)'], ['en_ZA', 'English (South Africa)'], ['et', 'Estonian'],
  ['fil', 'Filipino'], ['fi', 'Finnish'], ['fr', 'French'], ['fr_BE', 'French (Belgium)'], ['fr_CA', 'French (Canada)'],
  ['fr_CH', 'French (Switzerland)'], ['fr_CI', 'French (Côte d’Ivoire)'], ['fr_MA', 'French (Morocco)'], ['ka', 'Georgian'],
  ['de', 'German'], ['de_AT', 'German (Austria)'], ['de_CH', 'German (Switzerland)'], ['el', 'Greek'], ['gu', 'Gujarati'],
  ['ha', 'Hausa'], ['he', 'Hebrew'], ['hi', 'Hindi'], ['hu', 'Hungarian'], ['id', 'Indonesian'], ['ga', 'Irish'],
  ['it', 'Italian'], ['ja', 'Japanese'], ['kn', 'Kannada'], ['kk', 'Kazakh'], ['rw_RW', 'Kinyarwanda'], ['ko', 'Korean'],
  ['ky_KG', 'Kyrgyz'], ['lo', 'Lao'], ['lv', 'Latvian'], ['lt', 'Lithuanian'], ['mk', 'Macedonian'], ['ms', 'Malay'],
  ['ml', 'Malayalam'], ['mr', 'Marathi'], ['nb', 'Norwegian'], ['ps_AF', 'Pashto'], ['fa', 'Persian'], ['pl', 'Polish'],
  ['pt_BR', 'Portuguese (Brazil)'], ['pt_PT', 'Portuguese (Portugal)'], ['pa', 'Punjabi'], ['ro', 'Romanian'], ['ru', 'Russian'],
  ['sr', 'Serbian'], ['si_LK', 'Sinhala'], ['sk', 'Slovak'], ['sl', 'Slovenian'], ['es', 'Spanish'], ['es_AR', 'Spanish (Argentina)'],
  ['es_CL', 'Spanish (Chile)'], ['es_CO', 'Spanish (Colombia)'], ['es_CR', 'Spanish (Costa Rica)'], ['es_DO', 'Spanish (Dominican Republic)'],
  ['es_EC', 'Spanish (Ecuador)'], ['es_HN', 'Spanish (Honduras)'], ['es_MX', 'Spanish (Mexico)'], ['es_PA', 'Spanish (Panama)'],
  ['es_PE', 'Spanish (Peru)'], ['es_ES', 'Spanish (Spain)'], ['es_UY', 'Spanish (Uruguay)'], ['sw', 'Swahili'], ['sv', 'Swedish'],
  ['ta', 'Tamil'], ['te', 'Telugu'], ['th', 'Thai'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['ur', 'Urdu'], ['uz', 'Uzbek'],
  ['vi', 'Vietnamese'], ['zu', 'Zulu'],
];
const EN = Object.fromEntries(WA_LANGS);

/** Our 12 dashboard languages as Meta codes (ready text) */
export const READY = ['en', 'ar', 'es', 'fr', 'hi', 'ja', 'pt_BR', 'sw', 'fil', 'tr', 'ur', 'zh_CN'];
export const isReady = (code) => READY.includes(code) || code === 'pt_PT' || READY.includes(String(code).split('_')[0]);
export const isRtlCode = (code) => ['ar', 'ur', 'fa', 'he', 'ps', 'prs'].includes(String(code || '').split('_')[0]);

const names = new Map();
/** "Arabic (UAE)" in the dashboard's language (Intl), else Meta's English name */
export function waLangName(code, uiLang = 'en') {
  const key = `${uiLang}|${code}`;
  if (names.has(key)) return names.get(key);
  let out = EN[code] || code;
  try {
    const tag = code === 'fil' ? 'fil' : code === 'prs_AF' ? 'prs' : String(code).replace('_', '-');
    const dn = new Intl.DisplayNames([uiLang === 'tl' ? 'fil' : uiLang], { type: 'language' });
    const n = dn.of(tag);
    if (n && n !== tag) out = n.charAt(0).toLocaleUpperCase(uiLang) + n.slice(1);
  } catch { /* keep English */ }
  names.set(key, out);
  return out;
}

/** Short label for chips: EN, AR, PT-BR, FIL, ZH */
export const waLangShort = (code) => (code === 'zh_CN' ? 'ZH' : String(code).replace('_', '-').toUpperCase());

/** The dashboard's own language as a Meta code (the default choice for a customer who writes like the user) */
export const uiToWa = (lang) => ({ en: 'en', ar: 'ar', es: 'es', fr: 'fr', hi: 'hi', ja: 'ja', pt: 'pt_BR', sw: 'sw', tl: 'fil', tr: 'tr', ur: 'ur', zh: 'zh_CN' }[String(lang || '').split('-')[0]] || 'en');
