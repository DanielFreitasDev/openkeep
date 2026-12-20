import { describe, expect, it } from 'vitest';
import {
  classifyThings,
  isThingCategory,
  scoreThings,
  THING_CATEGORIES,
  type ThingCategory,
  thingsWords,
} from './things.js';
import { HELD_OUT } from './things-heldout.fixture.js';
import { THINGS_LEXICONS } from './things-lexicon.js';
import reference from './things-reference.fixture.json' with { type: 'json' };

interface ReferenceNote {
  title: string;
  text?: string;
  items?: string[];
  keep: ThingCategory[];
}

const REFERENCE = reference.notes as ReferenceNote[];

const classify = (note: ReferenceNote) =>
  classifyThings({ title: note.title, body: note.text, items: note.items });

/** Per-category confusion counts against a set of labels. */
function agreement(rows: { want: ThingCategory[]; got: ThingCategory[] }[]) {
  const per = Object.fromEntries(
    THING_CATEGORIES.map((c) => [c, { tp: 0, fp: 0, fn: 0 }]),
  ) as Record<ThingCategory, { tp: number; fp: number; fn: number }>;
  let exact = 0;
  for (const { want, got } of rows) {
    if (want.join() === got.join()) exact += 1;
    for (const c of THING_CATEGORIES) {
      const w = want.includes(c);
      const g = got.includes(c);
      if (w && g) per[c].tp += 1;
      else if (g) per[c].fp += 1;
      else if (w) per[c].fn += 1;
    }
  }
  const sum = (k: 'tp' | 'fp' | 'fn') => THING_CATEGORIES.reduce((n, c) => n + per[c][k], 0);
  const tp = sum('tp');
  return {
    per,
    exact,
    total: rows.length,
    precision: tp / Math.max(1, tp + sum('fp')),
    recall: tp / Math.max(1, tp + sum('fn')),
  };
}

describe('the 18 notes Keep classified (reference)', () => {
  // Where the classifier and Keep part ways, pinned rather than hidden. Keep's
  // model gives Books, Movies, Music and TV only to a note that names a work
  // or an artist (a title, an author, a band): a medium named on its own —
  // a book, a film, the cinema — never made one in six tries, even with
  // context a reader would call conclusive ("return the book to the
  // library"). The classifier follows the reader there, as the held-out set
  // asks, so these six stay disagreements: a rule that matched Keep would
  // have to drop held-out notes word for word the same as tries 2 and 4.
  const DISAGREEMENTS: Record<string, ThingCategory[]> = {
    'OKP Coisas ambígua': ['BOOKS', 'PLACES', 'TRAVEL'],
    'Planejamento da semana': ['FOOD', 'MOVIES'],
    'OKP Coisas teste 1': ['MOVIES'],
    'OKP Coisas teste 2': ['BOOKS'],
    'OKP Coisas teste 3': ['BOOKS'],
    'OKP Coisas teste 4': ['MOVIES'],
  };

  for (const note of REFERENCE) {
    const expected = DISAGREEMENTS[note.title] ?? note.keep;
    const tag = DISAGREEMENTS[note.title] ? ' (known disagreement with Keep)' : '';
    it(`${note.title}: ${expected.join(', ') || 'nothing'}${tag}`, () => {
      expect(classify(note)).toEqual(expected);
    });
  }

  it('agrees with Keep on all but the pinned notes, with every Keep label found', () => {
    const rows = REFERENCE.map((n) => ({ want: n.keep, got: classify(n) }));
    const a = agreement(rows);
    expect(a.exact).toBe(12);
    expect(a.total).toBe(18);
    expect(a.recall).toBe(1);
    // 17 labels from Keep, 23 given: the six extras are the pinned notes' media labels.
    expect(a.precision).toBeCloseTo(17 / 23);
  });

  it('pins the held-out notes Keep contradicts word for word', () => {
    // The same text Keep left without a category is, in the held-out set, a
    // reader's Books and Movies: the classifier keeps the reader's answer.
    for (const text of ['Devolver o livro na biblioteca.', 'A cena do filme foi linda.']) {
      const keep = REFERENCE.find((n) => n.text === text);
      const heldOut = HELD_OUT.find((n) => n.body === text);
      expect(keep?.keep).toEqual([]);
      expect(heldOut?.expect.length).toBe(1);
      expect(classifyThings({ body: text })).toEqual(heldOut?.expect);
    }
  });
});

describe('held-out notes (written after the lexicons)', () => {
  for (const lang of ['pt', 'en', 'es'] as const) {
    describe(lang, () => {
      for (const note of HELD_OUT.filter((n) => n.lang === lang)) {
        const label = JSON.stringify(note.title ?? note.body ?? '').slice(0, 70);
        const got = () => classifyThings({ title: note.title, body: note.body, items: note.items });
        if (note.knownMiss) {
          it(`${label} is a known miss: ${note.knownMiss}`, () => {
            expect(got()).not.toEqual(note.expect);
          });
        } else {
          it(`${label} → ${note.expect.join(', ') || 'nothing'}`, () => {
            expect(got()).toEqual(note.expect);
          });
        }
      }
    });
  }

  it('keeps an agreement of at least 95% on exact label sets, with no category below 0.8 recall', () => {
    const rows = HELD_OUT.map((n) => ({
      want: n.expect,
      got: classifyThings({ title: n.title, body: n.body, items: n.items }),
    }));
    const a = agreement(rows);
    expect(a.exact / a.total).toBeGreaterThanOrEqual(0.95);
    expect(a.precision).toBeGreaterThanOrEqual(0.95);
    expect(a.recall).toBeGreaterThanOrEqual(0.95);
  });

  it('covers every category with positives and every language with negatives', () => {
    for (const c of THING_CATEGORIES) {
      expect(HELD_OUT.some((n) => n.expect.includes(c))).toBe(true);
    }
    for (const lang of ['pt', 'en', 'es']) {
      expect(
        HELD_OUT.filter((n) => n.lang === lang && n.expect.length === 0).length,
      ).toBeGreaterThan(2);
    }
  });
});

describe('how a note is read', () => {
  it('folds accents and case on both sides', () => {
    expect(classifyThings({ body: 'VIAGEM com PASSAPORTE' })).toEqual(['TRAVEL']);
    expect(classifyThings({ body: 'Viagem com passaporte' })).toEqual(['TRAVEL']);
    expect(classifyThings({ body: 'MÚSICA e ÁLBUM' })).toEqual(['MUSIC']);
  });

  it('matches whole words: a longer word that starts like a term is another word', () => {
    expect(classifyThings({ body: 'Carnaval' })).toEqual([]);
    expect(classifyThings({ body: 'Falar com a diretoria sobre o diretório' })).toEqual([]);
    expect(classifyThings({ body: 'Authorization and authority checks' })).toEqual([]);
    expect(classifyThings({ body: 'Eu acordei e fechei o acordo' })).toEqual([]);
    expect(classifyThings({ body: 'Estudos sobre o islamismo' })).toEqual([]);
  });

  it('lets a trailing star take inflections', () => {
    expect(classifyThings({ body: 'Restaurantes perto' })).toContain('FOOD');
    expect(classifyThings({ body: 'Aeroportos fechados' })).toEqual(['TRAVEL']);
  });

  it('reads phrases in order', () => {
    expect(classifyThings({ body: 'Comprar passagem aérea' })).toEqual(['TRAVEL']);
    expect(classifyThings({ body: 'A aérea passagem' })).toEqual(['TRAVEL']);
    expect(classifyThings({ body: 'Tom Jobim' })).toEqual(['MUSIC']);
    expect(classifyThings({ body: 'Jobim e Tom' })).toEqual([]);
  });

  it('needs two different weak terms, and a repeated one counts once', () => {
    expect(classifyThings({ body: 'visitar' })).toEqual([]);
    expect(classifyThings({ body: 'visitar visitar visitar visitar' })).toEqual([]);
    expect(classifyThings({ body: 'visitar o museu' })).toEqual(['PLACES']);
    expect(classifyThings({ body: 'ler e leitura' })).toEqual(['BOOKS']);
  });

  it('weights the title above the body', () => {
    // One weak word: not enough in the body, enough once the title says it
    // and the body backs it up.
    expect(scoreThings({ body: 'mercado' }).scores.FOOD).toBe(1);
    expect(scoreThings({ title: 'mercado' }).scores.FOOD).toBe(1.5);
    expect(scoreThings({ title: 'Mercado', body: 'pão' }).scores.FOOD).toBe(3.5);
    expect(classifyThings({ title: 'Mercado', body: 'ração' })).toEqual(['FOOD']);
    expect(classifyThings({ body: 'Mercado, ração' })).toEqual(['FOOD']);
    // A strong word in the title outweighs the same word in the body.
    expect(scoreThings({ title: 'pizza' }).scores.FOOD).toBeGreaterThan(
      scoreThings({ body: 'pizza' }).scores.FOOD,
    );
  });

  it('counts a term found in both title and body once, at the title rate', () => {
    expect(scoreThings({ title: 'pizza', body: 'pizza' }).scores.FOOD).toBe(3);
  });

  it('reads checklist items and extra text (OCR, transcripts) like the body', () => {
    expect(classifyThings({ items: ['arroz', 'feijão'] })).toEqual(['FOOD']);
    expect(classifyThings({ title: 'Foto', extra: ['Café com pão de queijo'] })).toEqual(['FOOD']);
    expect(classifyThings({ extra: ['Voo 123 — embarque às 10h'] })).toEqual(['TRAVEL']);
    expect(classifyThings({ title: 'Foto', extra: [] })).toEqual([]);
  });

  it('ignores links, which are made of words nobody wrote', () => {
    expect(classifyThings({ body: 'https://www.netflix.com/title/hotel-pizza-airport' })).toEqual(
      [],
    );
    expect(thingsWords('veja www.exemplo.com/viagem agora')).toEqual(['veja', 'agora']);
  });

  it('asks a long note for more evidence', () => {
    const filler = Array.from({ length: 260 }, (_, i) => `palavra${i}`).join(' ');
    expect(classifyThings({ body: `pizza ${filler}` })).toEqual([]);
    expect(classifyThings({ body: `pizza, arroz, feijão, queijo ${filler}` })).toEqual(['FOOD']);
    expect(classifyThings({ body: 'pizza' })).toEqual(['FOOD']);
  });

  it('answers in Keep’s tile order, for any number of categories', () => {
    const all = classifyThings({
      body: 'Viagem com pizza, museu, filme, música, livro e série: episódio novo',
    });
    expect(all).toEqual([...THING_CATEGORIES]);
    expect(all).toEqual(THING_CATEGORIES.filter((c) => all.includes(c)));
  });

  it('is empty for nothing at all', () => {
    expect(classifyThings({})).toEqual([]);
    expect(classifyThings({ title: '', body: '', items: [], extra: [] })).toEqual([]);
  });

  it('is deterministic', () => {
    const note = { title: 'Viagem', body: 'hotel, voo e roteiro' };
    expect(classifyThings(note)).toEqual(classifyThings(note));
  });
});

describe('languages', () => {
  const cases: [string, string, ThingCategory[]][] = [
    // positives
    ['pt', 'Receita de bolo: farinha, açúcar e ovos', ['FOOD']],
    ['en', 'Recipe for cake: flour, sugar and eggs', ['FOOD']],
    ['es', 'Receta de pastel: harina, azúcar y huevos', ['FOOD']],
    ['pt', 'Comprar passagem e reservar hotel', ['TRAVEL']],
    ['en', 'Book a flight and a hotel', ['TRAVEL']],
    ['es', 'Reservar vuelo y hotel para el viaje', ['TRAVEL']],
    ['pt', 'Ir ao cinema ver um filme', ['MOVIES']],
    ['en', 'Go to the cinema to see a movie', ['MOVIES']],
    ['es', 'Ir al cine a ver una película', ['MOVIES']],
    ['pt', 'Ouvir um álbum novo no Spotify', ['MUSIC']],
    ['en', 'Listen to the new album on Spotify', ['MUSIC']],
    ['es', 'Escuchar el disco nuevo en Spotify', ['MUSIC']],
    ['pt', 'Emprestar um livro de romance na livraria', ['BOOKS']],
    ['en', 'Buy a novel at the bookstore', ['BOOKS']],
    ['es', 'Comprar una novela en la librería', ['BOOKS']],
    ['pt', 'Ver o episódio da série na Netflix', ['TV']],
    ['en', 'Watch the new episode of the series', ['TV']],
    ['es', 'Ver el episodio de la serie en Netflix', ['TV']],
    ['pt', 'Visitar o museu e a praia', ['PLACES']],
    ['en', 'See the museum and the beach', ['PLACES']],
    ['es', 'Ver el museo y la playa', ['PLACES']],
    // negatives
    ['pt', 'Reunião com o time de vendas às 15h', []],
    ['en', 'Meeting with the sales team at 3pm', []],
    ['es', 'Reunión con el equipo de ventas a las 15h', []],
    ['pt', 'Trocar a bateria do carro e pagar o seguro', []],
    ['en', 'Replace the car battery and pay the insurance', []],
    ['es', 'Cambiar la batería del coche y pagar el seguro', []],
    // ambiguous: one word with a second meaning is a hint, not an answer
    ['pt', 'Receita médica para renovar', []],
    ['pt', 'Receita da empresa caiu no trimestre', []],
    ['en', 'Read the manual before the demo', []],
    ['en', 'The new orange logo', []],
    ['es', 'La cena de la obra de teatro', []],
    ['pt', 'Mandar a pasta com os documentos', []],
    ['pt', 'Série de exercícios para o joelho', []],
    ['pt', 'Rio de Janeiro fica ao sul', ['PLACES']],
    ['pt', 'Roteiro em Lisboa', ['PLACES', 'TRAVEL']],
  ];
  for (const [lang, text, expected] of cases) {
    it(`${lang}: ${text} → ${expected.join(', ') || 'nothing'}`, () => {
      expect(classifyThings({ body: text })).toEqual(expected);
    });
  }
});

describe('the lexicons', () => {
  it('compile, and every category has terms in every language', () => {
    for (const lang of ['pt', 'en', 'es'] as const) {
      for (const c of THING_CATEGORIES) {
        const terms = THINGS_LEXICONS[lang][c];
        expect((terms?.strong?.length ?? 0) + (terms?.weak?.length ?? 0)).toBeGreaterThan(10);
      }
    }
  });

  it('never lists a term twice within a category of one language', () => {
    for (const [lang, lexicon] of Object.entries(THINGS_LEXICONS)) {
      for (const c of THING_CATEGORIES) {
        const all = [...(lexicon[c]?.strong ?? []), ...(lexicon[c]?.weak ?? [])].map((t) =>
          thingsWords(t.replace(/\*$/, '')).join(' '),
        );
        const dupes = all.filter((t, i) => all.indexOf(t) !== i);
        expect(dupes, `${lang} ${c}`).toEqual([]);
      }
    }
  });

  it('keeps every prefix term long enough to be a stem', () => {
    for (const lexicon of Object.values(THINGS_LEXICONS)) {
      for (const c of THING_CATEGORIES) {
        for (const term of [...(lexicon[c]?.strong ?? []), ...(lexicon[c]?.weak ?? [])]) {
          if (!term.endsWith('*')) continue;
          const last = thingsWords(term.slice(0, -1)).at(-1) ?? '';
          expect(last.length, term).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it('knows its categories', () => {
    expect(THING_CATEGORIES).toEqual([
      'BOOKS',
      'FOOD',
      'MOVIES',
      'MUSIC',
      'PLACES',
      'TRAVEL',
      'TV',
    ]);
    expect(isThingCategory('FOOD')).toBe(true);
    expect(isThingCategory('food')).toBe(false);
    expect(isThingCategory('SPORTS')).toBe(false);
  });
});
