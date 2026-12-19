import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LOCALE, findLocale, LOCALES } from './locales.js';

/**
 * Every `locales/<code>/<namespace>.json`, bundled eagerly. A new language
 * needs no import here: its folder is picked up, and `LOCALES` registers it.
 */
const files = import.meta.glob<Record<string, unknown>>('./locales/*/*.json', {
  eager: true,
  import: 'default',
});

export const resources: Record<string, Record<string, Record<string, unknown>>> = {};
for (const [path, strings] of Object.entries(files)) {
  const [, code, file] = path.match(/^\.\/locales\/([^/]+)\/([^/]+)\.json$/) ?? [];
  if (!code || !file) continue;
  // Only registered locales ship; the parity test flags a folder nobody registered.
  if (!LOCALES.some((l) => l.code === code)) continue;
  const namespaces = resources[code] ?? {};
  namespaces[file] = strings;
  resources[code] = namespaces;
}

/**
 * The first of the browser's preferred languages that has a translation
 * ("es-MX" → es, "pt-PT" → pt-BR); English when none does.
 */
export function detectLanguage(): string {
  if (typeof navigator === 'undefined') return DEFAULT_LOCALE;
  const preferred = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of preferred) {
    const found = findLocale(tag);
    if (found) return found.code;
  }
  return DEFAULT_LOCALE;
}

/**
 * Keeps <html lang> on the active language (WCAG 3.1.1): index.html ships
 * lang="en", and a screen reader would read pt-BR text with English phonetics.
 */
function syncDocumentLang(lng: string) {
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
}

export function initI18n(lng = detectLanguage()) {
  // off() first: initI18n may run more than once (tests), and one listener is enough.
  i18n.off('languageChanged', syncDocumentLang);
  i18n.on('languageChanged', syncDocumentLang);
  syncDocumentLang(lng);
  return i18n.use(initReactI18next).init({
    resources,
    lng,
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    returnEmptyString: false,
    // A key the active language lacks falls back to English silently; the warning is what
    // lets the Spanish e2e walk (and a developer's console) notice it.
    saveMissing: true,
    missingKeyHandler: (_lngs, ns, key) => console.warn(`[i18n] missing key ${ns}:${key}`),
  });
}

export default i18n;
