import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import en from './locales/en.json';
import fr from './locales/fr.json';

export const defaultNamespace = 'translation';

void i18n.use(initReactI18next).init({
  resources: {
    fr: { [defaultNamespace]: fr },
    en: { [defaultNamespace]: en },
  },
  lng: 'fr',
  fallbackLng: 'fr',
  defaultNS: defaultNamespace,
  interpolation: {
    // React already escapes output.
    escapeValue: false,
  },
});

export default i18n;
