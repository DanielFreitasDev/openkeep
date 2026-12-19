/**
 * "Things": the automatic grouping Keep draws on its search screen (Books,
 * Food, Movies, Music, Places, Travel, TV). Keep sorts notes with Google's
 * models; OpenKeep uses a deterministic, multi-label, lexicon-based classifier
 * instead, so that it runs offline, in the browser, in a few microseconds per
 * note, and gives the same answer for the same text on every machine.
 *
 * How a note is read:
 *
 * 1. Its title, body, checklist items and any extra text (OCR of a photo, the
 *    transcript of a recording) are folded: accents removed, lower-cased, URLs
 *    dropped, split into words. The match is on whole words, so "carnaval" is
 *    never "carne"; a trailing `*` in a lexicon term is the only prefix match.
 * 2. Every term of every language's lexicon (things-lexicon.ts) that occurs
 *    scores its weight once, however often it repeats: 2 for a strong term and
 *    1 for a weak one. A term found in the title scores half as much again,
 *    because a title says what the note is about.
 * 3. A category is assigned when its score reaches the threshold, 2 for a short
 *    note: one strong term or two different weak ones. The bar rises slowly
 *    with length (a page of mixed errands mentions a little of everything), so
 *    a long note has to be mostly about the thing.
 *
 * A note can belong to several categories or none, as on Keep.
 */

import { type Lexicon, THINGS_LEXICONS } from './things-lexicon.js';

/** Keep's own ids, in the order its tiles appear (alphabetical by id). */
export const THING_CATEGORIES = [
  'BOOKS',
  'FOOD',
  'MOVIES',
  'MUSIC',
  'PLACES',
  'TRAVEL',
  'TV',
] as const;
export type ThingCategory = (typeof THING_CATEGORIES)[number];

export function isThingCategory(value: string): value is ThingCategory {
  return (THING_CATEGORIES as readonly string[]).includes(value);
}

/** What the classifier reads. Every field is plain text. */
export interface ThingsInput {
  title?: string;
  body?: string;
  /** Checklist items. */
  items?: readonly string[];
  /** OCR of images and transcripts of recordings: read like the body. */
  extra?: readonly string[];
}

const STRONG = 2;
const WEAK = 1;
const TITLE_BOOST = 1.5;
/** A note this long (in words) needs no more than the base threshold. */
const BASE_WORDS = 80;
const BASE_THRESHOLD = 2;
/** The shortest prefix a `*` term may have, so `ab*` cannot swallow half a language. */
const MIN_STEM = 3;
const MAX_STEM = 14;

interface Entry {
  category: ThingCategory;
  weight: number;
  words: string[];
  /** The last word is a prefix. */
  prefix: boolean;
}

/** Accent-fold and lower-case, then cut into words (letters and digits). */
export function thingsWords(text: string): string[] {
  const folded = text
    .replace(/\bhttps?:\/\/\S+|\bwww\.\S+/gi, ' ')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  return folded.match(/[\p{L}\p{N}]+/gu) ?? [];
}

interface Index {
  /** Entries by their first word (exact), phrases and single words alike. */
  byFirst: Map<string, Entry[]>;
  /** Single-word prefix entries by stem. */
  byStem: Map<string, Entry[]>;
}

function compile(): Index {
  // The same spelling can come from several languages: keep the strongest.
  const best = new Map<string, Entry>();
  const add = (lexicon: Lexicon) => {
    for (const category of THING_CATEGORIES) {
      const terms = lexicon[category];
      if (!terms) continue;
      for (const [list, weight] of [
        [terms.weak, WEAK],
        [terms.strong, STRONG],
      ] as const) {
        for (const raw of list ?? []) {
          const prefix = raw.endsWith('*');
          const words = thingsWords(prefix ? raw.slice(0, -1) : raw);
          if (words.length === 0) continue;
          if (prefix && (words.at(-1) ?? '').length < MIN_STEM) {
            throw new Error(`things lexicon: stem too short in "${raw}"`);
          }
          const key = `${category}|${words.join(' ')}${prefix ? '*' : ''}`;
          const known = best.get(key);
          if (!known || known.weight < weight) best.set(key, { category, weight, words, prefix });
        }
      }
    }
  };
  for (const lexicon of Object.values(THINGS_LEXICONS)) add(lexicon);

  const byFirst = new Map<string, Entry[]>();
  const byStem = new Map<string, Entry[]>();
  const push = (map: Map<string, Entry[]>, key: string, entry: Entry) => {
    const list = map.get(key);
    if (list) list.push(entry);
    else map.set(key, [entry]);
  };
  for (const entry of best.values()) {
    const [first] = entry.words;
    if (first === undefined) continue;
    if (entry.prefix && entry.words.length === 1) push(byStem, first, entry);
    else push(byFirst, first, entry);
  }
  return { byFirst, byStem };
}

let compiled: Index | undefined;

/** Compiled on first use, so importing the shared package costs nothing. */
function index(): Index {
  compiled ??= compile();
  return compiled;
}

/** The entries that occur in the words, each once. */
function findEntries(words: readonly string[]): Set<Entry> {
  const { byFirst, byStem } = index();
  const found = new Set<Entry>();
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i] as string;
    for (const entry of byFirst.get(word) ?? []) {
      const last = entry.words.length - 1;
      let ok = true;
      for (let k = 1; k <= last && ok; k += 1) {
        const next = words[i + k];
        ok =
          next !== undefined &&
          (k === last && entry.prefix
            ? next.startsWith(entry.words[k] as string)
            : next === entry.words[k]);
      }
      if (ok) found.add(entry);
    }
    for (let len = Math.min(word.length, MAX_STEM); len >= MIN_STEM; len -= 1) {
      for (const entry of byStem.get(word.slice(0, len)) ?? []) found.add(entry);
    }
  }
  return found;
}

export type ThingsScores = Record<ThingCategory, number>;

/** The evidence for each category, and how much a note of this length needs. */
export function scoreThings(input: ThingsInput): { scores: ThingsScores; threshold: number } {
  const titleWords = thingsWords(input.title ?? '');
  const bodyWords = thingsWords(
    [input.body ?? '', ...(input.items ?? []), ...(input.extra ?? [])].join('\n'),
  );
  const inTitle = findEntries(titleWords);
  const inBody = findEntries(bodyWords);

  const scores = Object.fromEntries(THING_CATEGORIES.map((c) => [c, 0])) as ThingsScores;
  for (const entry of new Set([...inTitle, ...inBody])) {
    scores[entry.category] += entry.weight * (inTitle.has(entry) ? TITLE_BOOST : 1);
  }
  const length = titleWords.length + bodyWords.length;
  const threshold = BASE_THRESHOLD + Math.floor(Math.log2(Math.max(1, length / BASE_WORDS)));
  return { scores, threshold };
}

/** The categories a note belongs to, in Keep's tile order. Often empty. */
export function classifyThings(input: ThingsInput): ThingCategory[] {
  const { scores, threshold } = scoreThings(input);
  return THING_CATEGORIES.filter((category) => scores[category] >= threshold);
}
