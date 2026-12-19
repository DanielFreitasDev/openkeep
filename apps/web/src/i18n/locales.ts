import type { Locale as DateFnsLocale } from 'date-fns';
import { enUS, es, ptBR } from 'date-fns/locale';

/**
 * The one place a language is registered. Adding a locale takes its folder in
 * `./locales/<code>/` (one JSON file per namespace, the same names as `en`)
 * plus one entry here; `index.ts` loads the folder, `parity.test.ts` checks it.
 */
export interface LocaleDef {
  /** BCP 47 tag; also the folder name under `./locales/`. */
  code: string;
  /** The language in its own tongue, for a future language picker. */
  nativeName: string;
  /** date-fns locale: month names, 12/24-hour clock, `PP`/`p` patterns. */
  dateFns: DateFnsLocale;
  /** The word Keep puts in front of the time for yesterday's edits. */
  yesterday: string;
  /**
   * date-fns pattern of a time of day as Keep prints it: Chrome's ICU puts a
   * narrow no-break space (U+202F) before AM/PM ("10:06 AM"), and pt-BR pads
   * the hour ("08:00").
   */
  clock: string;
  /** Keep's creation tooltip around an already formatted stamp. */
  created: (stamp: string) => string;
  /** date-fns patterns of the version-history stamp, this year and any other. */
  historyStamp: { sameYear: string; otherYear: string };
}

export const LOCALES: readonly LocaleDef[] = [
  {
    code: 'en',
    nativeName: 'English',
    dateFns: enUS,
    yesterday: 'yesterday',
    clock: 'h:mm\u202fa',
    created: (stamp) => `Created ${stamp}`,
    historyStamp: { sameYear: 'MMM d, h:mm\u202fa', otherYear: 'MMM d, yyyy, h:mm\u202fa' },
  },
  {
    code: 'pt-BR',
    nativeName: 'Português (Brasil)',
    dateFns: ptBR,
    yesterday: 'ontem',
    clock: 'HH:mm',
    created: (stamp) => `Criação: ${stamp}`,
    historyStamp: { sameYear: "d 'de' MMM'.', HH:mm", otherYear: "d 'de' MMM'.' 'de' yyyy, HH:mm" },
  },
  {
    code: 'es',
    nativeName: 'Español',
    dateFns: es,
    yesterday: 'ayer',
    clock: 'HH:mm',
    created: (stamp) => `Fecha de creación: ${stamp}`,
    historyStamp: { sameYear: 'd MMM, HH:mm', otherYear: 'd MMM yyyy, HH:mm' },
  },
];

export const DEFAULT_LOCALE = 'en';

/**
 * The registered locale for a BCP 47 tag: an exact (case-insensitive) match,
 * else the first locale sharing the language ("es-MX" → es, "pt-PT" → pt-BR).
 */
export function findLocale(tag: string | undefined | null): LocaleDef | undefined {
  if (!tag) return undefined;
  const wanted = tag.toLowerCase().replace(/_/g, '-');
  const exact = LOCALES.find((l) => l.code.toLowerCase() === wanted);
  if (exact) return exact;
  const primary = wanted.split('-')[0];
  return LOCALES.find((l) => l.code.toLowerCase().split('-')[0] === primary);
}

/** `findLocale` that never fails: unknown languages read as English. */
export function localeFor(tag: string | undefined | null): LocaleDef {
  return findLocale(tag) ?? (findLocale(DEFAULT_LOCALE) as LocaleDef);
}
