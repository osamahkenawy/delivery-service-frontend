import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from './locales/en.json';
import ar from './locales/ar.json';
import es from './locales/es.json';
import pt from './locales/pt.json';
import hi from './locales/hi.json';
import tl from './locales/tl.json';
import zh from './locales/zh.json';
import ja from './locales/ja.json';
import fr from './locales/fr.json';
import ur from './locales/ur.json';
import tr from './locales/tr.json';
import sw from './locales/sw.json';

const resources = {
  en: { translation: en },
  ar: { translation: ar },
  es: { translation: es },
  pt: { translation: pt },
  hi: { translation: hi },
  tl: { translation: tl },
  zh: { translation: zh },
  ja: { translation: ja },
  fr: { translation: fr },
  ur: { translation: ur },
  tr: { translation: tr },
  sw: { translation: sw }
};

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: 'en',
    debug: false,
    interpolation: {
      escapeValue: false
    },
    detection: {
      // ?lng=es (links from traseallo.es) wins over the stored choice and is then remembered
      order: ['querystring', 'localStorage', 'navigator'],
      lookupQuerystring: 'lng',
      caches: ['localStorage']
    }
  });

export default i18n;


