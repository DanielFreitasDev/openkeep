import type { FullNote, SearchTerm, SearchType, ThingCategory } from '@openkeep/shared';
import {
  findLabelByPath,
  flattenLabelTree,
  formatSearchTerms,
  labelSubtreeIds,
  parseSearchQuery,
  SEARCH_TYPES,
  THING_CATEGORIES,
} from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { Children, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { NotesGrid } from '../../components/grid/NotesGrid.js';
import { SearchHighlightProvider } from '../../components/notes/SearchHighlight.js';
import { SaveSearchButton } from '../../components/shell/SaveSearchButton.js';
import { useAi } from '../../hooks/use-ai.js';
import { usePublishViewOrder } from '../../hooks/use-app-keys.jsx';
import { useExtras } from '../../hooks/use-extras.js';
import { useKeepCompact } from '../../hooks/use-layout.js';
import { useNoteSort } from '../../hooks/use-note-sort.js';
import { useRevealed } from '../../hooks/use-protection.js';
import { semanticSearch } from '../../lib/ai-api.js';
import { formatSearchDay } from '../../lib/dates.js';
import { labelsQuery } from '../../lib/labels-api.js';
import type { SearchFilters } from '../../lib/note-selectors.js';
import {
  noteThings,
  queryWords,
  selectPeople,
  selectSearch,
  selectSearchFacets,
} from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { sessionQuery, settingsQuery } from '../../lib/queries.js';

const searchParams = z.object({
  /** Free text and operators, exactly as typed (see parseSearchQuery). */
  q: z.string().default(''),
  type: z.enum(SEARCH_TYPES).optional(),
  // A "Things" tile (Keep's automatic category), combinable with the rest.
  thing: z.enum(THING_CATEGORIES).optional(),
  label: z.string().optional(),
  color: z.string().optional(),
  // A user id rather than an email: stable, and the chip resolves the name
  // from the corpus the tiles were built from.
  collaborator: z.string().optional(),
});

export const Route = createFileRoute('/_shell/search')({
  validateSearch: searchParams,
  component: SearchView,
});

/** `-is:pinned` reads as `is:unpinned`, so the chip says the opposite word. */
const IS_OPPOSITE: Record<string, string> = {
  pinned: 'unpinned',
  unpinned: 'pinned',
  archived: 'unarchived',
  unarchived: 'archived',
};

/** The query language, shown where the search screen is otherwise idle. */
const OPERATOR_HELP = [
  { syntax: 'label:name', key: 'op_label' },
  { syntax: 'color:blue', key: 'op_color' },
  { syntax: 'has:image', key: 'op_has' },
  { syntax: 'is:pinned', key: 'op_is' },
  { syntax: 'after:2026-01-01', key: 'op_date' },
  { syntax: '-word', key: 'op_minus' },
] as const;

function SearchView() {
  const { t, i18n } = useTranslation('search');
  const params = Route.useSearch();
  const extras = useExtras();
  const compact = useKeepCompact();
  const navigate = useNavigate({ from: Route.fullPath });
  const { data: labels } = useQuery(labelsQuery);
  const { data: settings } = useQuery(settingsQuery);
  const { data: session } = useQuery(sessionQuery);
  const myId = session?.user.id;

  const query = useMemo(() => parseSearchQuery(params.q), [params.q]);

  /**
   * The corpus holds label ids, so `label:` paths are resolved here, where the
   * label list is. Each path becomes the label's whole subtree, because a
   * folder answers for what is filed under it; a path nobody has becomes an
   * empty group and matches nothing, which is the honest answer for a typo.
   */
  const resolveLabels = useCallback(
    (paths: string[]) =>
      paths.map((path) => {
        const found = labels && findLabelByPath(labels, path);
        return found && labels ? labelSubtreeIds(labels, found.id) : [];
      }),
    [labels],
  );
  const labelIds = useMemo(
    () => (params.label ? (resolveLabels([params.label])[0] ?? []) : []),
    [resolveLabels, params.label],
  );
  const labelGroups = useMemo(() => resolveLabels(query.labels), [resolveLabels, query.labels]);
  const notLabelGroups = useMemo(
    () => resolveLabels(query.notLabels),
    [resolveLabels, query.notLabels],
  );

  const hasAny =
    !query.isEmpty ||
    params.type ||
    params.thing ||
    params.label ||
    params.color ||
    params.collaborator;

  const noteSort = useNoteSort();
  const revealed = useRevealed();

  /**
   * The words the cards mark. Only the positive free text: an operator filters
   * the list rather than appearing in it, and a `-word` is precisely what the
   * results do not contain.
   */
  const highlightWords = useMemo(() => queryWords(query.text.join(' ')), [query.text]);

  // Must be referentially stable, or react-query re-runs the whole search on
  // every render of this view rather than only when the filters change.
  const select = useCallback(
    (notes: FullNote[]) => {
      const filters: SearchFilters = {
        q: params.q,
        type: params.type,
        thing: params.thing,
        labelIds,
        color: params.color,
        collaboratorId: params.collaborator,
        labelGroups,
        notLabelGroups,
      };
      return selectSearch(notes, filters, noteSort, revealed);
    },
    [
      params.q,
      params.type,
      params.thing,
      labelIds,
      params.color,
      params.collaborator,
      labelGroups,
      notLabelGroups,
      noteSort,
      revealed,
    ],
  );

  const { data: results } = useQuery({ ...notesQuery, select });

  /**
   * Searching by meaning (an OpenKeep AI extra): with AI on, the free text
   * also goes to the server's hybrid search, which fuses the word matches
   * with the notes closest in meaning. Its order wins once it answers; the
   * cards themselves still come from the corpus, so they stay live. Until it
   * answers — or if the provider fails — the word matches above are shown.
   */
  const ai = useAi();
  // Compared as a string: the search params object need not keep its identity.
  const paramsKey = JSON.stringify(params);
  const settledKey = useSettled(paramsKey, 600);
  const settledParams = useMemo(
    () => JSON.parse(settledKey) as z.infer<typeof searchParams>,
    [settledKey],
  );
  const settledNow = settledKey === paramsKey;
  const semanticOn = ai.embeddings && query.text.join(' ').trim() !== '';
  const semantic = useQuery({
    queryKey: ['semantic-search', settledKey],
    queryFn: ({ signal }) =>
      semanticSearch(
        {
          q: settledParams.q,
          type: settledParams.type,
          label: settledParams.label,
          color: settledParams.color,
          collaborator: settledParams.collaborator,
        },
        signal,
      ),
    enabled: semanticOn && settledNow,
    staleTime: 30_000,
    retry: false,
  });
  const { data: corpus } = useQuery(notesQuery);
  const fused = useMemo(() => {
    if (!semanticOn || !semantic.data || !settledNow) return null;
    const byId = new Map((corpus ?? []).map((n) => [n.id, n]));
    // "Things" are classified here, not on the server, so the tile filters
    // the fused list the same way it filters the word matches.
    const thing = settledParams.thing;
    const notes = semantic.data
      .map((n) => byId.get(n.id) ?? n)
      .filter((n) => n.trashedAt === null && (!thing || noteThings(n).includes(thing)));
    return { active: notes.filter((n) => !n.archived), archived: notes.filter((n) => n.archived) };
  }, [semanticOn, semantic.data, corpus, settledNow, settledParams.thing]);

  const selectPeopleForMe = useCallback((notes: FullNote[]) => selectPeople(notes, myId), [myId]);
  const { data: people } = useQuery({ ...notesQuery, select: selectPeopleForMe });
  const selectFacets = useCallback(
    (notes: FullNote[]) => selectSearchFacets(notes, revealed),
    [revealed],
  );
  const { data: facets } = useQuery({ ...notesQuery, select: selectFacets });
  const labelsInUse = useMemo(
    () =>
      labels && facets
        ? flattenLabelTree(labels).filter(({ label }) => facets.labelIds.has(label.id))
        : [],
    [labels, facets],
  );
  const activePerson = params.collaborator
    ? people?.find((p) => p.userId === params.collaborator)
    : undefined;

  const setParam = (patch: Partial<z.infer<typeof searchParams>>) =>
    void navigate({
      search: (old) => ({ ...old, ...patch }),
      replace: true,
    });

  // Operators live inside `q`, so their chips are removed by rewriting the
  // query without that token — the box and the chips are one state, never two.
  const operatorTerms = query.terms.filter((term) => term.kind !== 'text');
  const dropTerm = (term: SearchTerm) =>
    setParam({
      q: formatSearchTerms(query.terms.filter((t) => t.index !== term.index)) || undefined,
    });

  const operatorChipLabel = (term: SearchTerm): string => {
    const not = (label: string) => (term.negated ? t('chip_not', { term: label }) : label);
    switch (term.kind) {
      case 'label':
        return not(t('chip_label', { value: term.value }));
      case 'color':
        return not(t('chip_color', { value: t(`notes:color_${term.value}`) }));
      case 'has':
        return not(t('chip_has', { value: t(`type_${term.value}`) }));
      // A negated flag is the flag's own opposite word, not "not pinned".
      case 'is':
        return t(`chip_is_${term.negated ? IS_OPPOSITE[term.value] : term.value}`);
      case 'before':
        return t('chip_before', { value: formatSearchDay(term.value, i18n.language) });
      case 'after':
        return t('chip_after', { value: formatSearchDay(term.value, i18n.language) });
      default:
        return term.raw;
    }
  };

  const viewMode = settings?.viewMode ?? 'grid';
  const shown = fused ?? results;
  const active = shown?.active ?? [];
  const archived = shown?.archived ?? [];
  usePublishViewOrder(useMemo(() => [...active, ...archived].map((n) => n.id), [active, archived]));
  const nothing = hasAny && active.length === 0 && archived.length === 0;

  return (
    <div className="px-3 pt-4 pb-6 md:px-0">
      {/* Active filter chips, and the shortcut this whole screen can become.
          Plain words need no chip: Keep shows them only in the box. */}
      {hasAny &&
        (params.collaborator ||
          params.type ||
          params.thing ||
          params.label ||
          params.color ||
          operatorTerms.length > 0 ||
          extras) && (
          <div className="mx-auto mb-6 flex max-w-[960px] flex-wrap items-center gap-2">
            {params.collaborator && (
              <FilterChip
                // A person can leave the last shared note while their filter is
                // still on: fall back to the raw id rather than an empty chip.
                label={activePerson ? activePerson.name || activePerson.email : params.collaborator}
                avatar={activePerson ? activePerson.name || activePerson.email : '?'}
                onClear={() => setParam({ collaborator: undefined })}
              />
            )}
            {params.type && (
              <FilterChip
                label={t(`type_${params.type}`)}
                onClear={() => setParam({ type: undefined })}
              />
            )}
            {params.thing && (
              <FilterChip
                label={t(`thing_${params.thing}`)}
                onClear={() => setParam({ thing: undefined })}
              />
            )}
            {params.label && (
              <FilterChip label={params.label} onClear={() => setParam({ label: undefined })} />
            )}
            {params.color && (
              <FilterChip
                label={t(`notes:color_${params.color}`)}
                swatch={params.color}
                onClear={() => setParam({ color: undefined })}
              />
            )}
            {operatorTerms.map((term) => (
              <FilterChip
                // Two identical tokens are two chips, so position is the identity.
                key={term.index}
                label={operatorChipLabel(term)}
                swatch={term.kind === 'color' && !term.negated ? term.value : undefined}
                onClear={() => dropTerm(term)}
              />
            ))}
            {/* Saving a search as a drawer shortcut is an OpenKeep extra. */}
            {/* A saved search is a query string, and a Things tile has none. */}
            {extras && !params.thing && <SaveSearchButton params={params} />}
          </div>
        )}

      {!hasAny ? (
        // Keep's search screen: one card per kind of filter, each offering
        // only what the notes carry (no lists, no "Lists" tile). "Things" is
        // classified on the client (lib/note-selectors `noteThings`); the
        // operators card is an OpenKeep extra.
        <div
          // Cards 80px in from either side, at most 640px wide; below 600px
          // they run from the rail to the window's edge.
          className={`search-panel ${compact ? '-mx-2' : 'mx-auto w-full max-w-[800px] md:px-20'}`}
        >
          {facets && facets.types.filter((type) => extras || type !== 'file').length > 0 && (
            <FilterCard title={t('typesSection')}>
              {facets.types
                .filter((type) => extras || type !== 'file')
                .map((type) => (
                  <SearchTile
                    key={type}
                    tone="type"
                    label={t(`type_${type}`)}
                    icon={TYPE_ICONS[type]}
                    onClick={() => setParam({ type })}
                  />
                ))}
            </FilterCard>
          )}
          {labelsInUse.length > 0 && (
            <FilterCard title={t('labelsSection')}>
              {/* The tile carries the full path: that is the identifier, and
                  two sub-labels can share a leaf name. */}
              {labelsInUse.map(({ label, path }) => (
                <SearchTile
                  key={label.id}
                  tone="plain"
                  label={path}
                  icon={LABEL_ICON}
                  onClick={() => setParam({ label: path })}
                />
              ))}
            </FilterCard>
          )}
          {facets && facets.things.length > 0 && (
            <FilterCard title={t('thingsSection')}>
              {facets.things.map((thing) => (
                <SearchTile
                  key={thing}
                  tone="plain"
                  label={t(`thing_${thing}`)}
                  icon={THING_ICONS[thing]}
                  onClick={() => setParam({ thing })}
                />
              ))}
            </FilterCard>
          )}
          {people && people.length > 0 && (
            <FilterCard title={t('peopleSection')}>
              {people.map((p) => (
                <SearchTile
                  key={p.userId}
                  tone="plain"
                  label={p.name || p.email}
                  tooltip={`${p.name || p.email} <${p.email}>`}
                  avatar={p.name || p.email}
                  onClick={() => setParam({ collaborator: p.userId })}
                />
              ))}
            </FilterCard>
          )}
          {extras && (
            <FilterCard title={t('operatorsSection')}>
              <dl className="w-full px-2.5 pb-2.5 text-sm">
                {OPERATOR_HELP.map(({ syntax, key }) => (
                  <div key={key} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1">
                    <dt className="rounded bg-surface-container px-1.5 py-0.5 font-mono text-on-surface text-xs">
                      {syntax}
                    </dt>
                    <dd className="text-on-surface-variant">{t(key)}</dd>
                  </div>
                ))}
              </dl>
            </FilterCard>
          )}
          {facets && facets.colors.length > 0 && (
            <FilterCard title={t('colorsSection')} perRow={8}>
              {facets.colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={t(`notes:color_${c}`)}
                  data-tooltip={t(`notes:color_${c}`)}
                  className="group relative aspect-square w-1/8 outline-none"
                  onClick={() => setParam({ color: c })}
                >
                  <span
                    className="absolute inset-[18.75%] rounded-full border border-(--k-search-swatch-border) group-focus-visible:border-(--k-search-swatch-hover)"
                    style={{ background: `var(--note-${c})` }}
                  />
                </button>
              ))}
            </FilterCard>
          )}
        </div>
      ) : nothing ? (
        // Keep says it in one line of body text, 40px under the header.
        <p className="pt-7 text-center font-sans text-(--k-search-none) text-sm">
          {t('noResults')}
        </p>
      ) : (
        <SearchHighlightProvider words={highlightWords}>
          {semanticOn && (fused || semantic.isError) && (
            <p
              className="mx-auto mb-4 max-w-[600px] px-4 text-center text-on-surface-variant text-xs"
              data-testid="semantic-caption"
            >
              {t(fused ? 'ai:searchingByMeaning' : 'ai:meaningUnavailable')}
            </p>
          )}
          {/* The matches from the board, then the archived ones under the
              board's own caption and rhythm, as on Keep. */}
          <div className="mx-auto flex max-w-full flex-col">
            {active.length > 0 && <NotesGrid notes={active} viewMode={viewMode} />}
            {archived.length > 0 && (
              <div className={active.length > 0 ? (compact ? 'mt-14' : 'mt-[72px]') : ''}>
                <NotesGrid
                  notes={archived}
                  viewMode={viewMode}
                  label={t('notes:archivedSection')}
                />
              </div>
            )}
          </div>
        </SearchHighlightProvider>
      )}
    </div>
  );
}

/** An icon drawn into a tile: Keep's are Material Icons, filled. */
interface TileIcon {
  viewBox: string;
  d: string;
}

/**
 * Keep's type icons. "Lists" is read off keep.google.com; the others are the
 * same Material Icons set, as on Keep's Android search screen.
 */
const TYPE_ICONS: Record<SearchType, TileIcon> = {
  list: {
    viewBox: '0 0 48 48',
    d: 'M6 26h4v-4H6zm0 8h4v-4H6zm0-16h4v-4H6zm8 8h28v-4H14zm0 8h28v-4H14zm0-20v4h28v-4z',
  },
  reminder: {
    viewBox: '0 0 24 24',
    d: 'M12 22c1.1 0 2-.9 2-2h-4c0 1.1.89 2 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z',
  },
  image: {
    viewBox: '0 0 24 24',
    d: 'M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z',
  },
  drawing: {
    viewBox: '0 0 24 24',
    d: 'M7 14c-1.66 0-3 1.34-3 3 0 1.31-1.16 2-2 2 .92 1.22 2.49 2 4 2 2.21 0 4-1.79 4-4 0-1.66-1.34-3-3-3zm13.71-9.37-1.34-1.34a.996.996 0 0 0-1.41 0L9 12.25 11.75 15l8.96-8.96a.996.996 0 0 0 0-1.41z',
  },
  url: {
    viewBox: '0 0 24 24',
    d: 'M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7c-2.76 0-5 2.24-5 5s2.24 5 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1zM8 13h8v-2H8v2zm9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1s-1.39 3.1-3.1 3.1h-4V17h4c2.76 0 5-2.24 5-5s-2.24-5-5-5z',
  },
  audio: {
    viewBox: '0 0 24 24',
    d: 'M12 14c1.66 0 2.99-1.34 2.99-3L15 5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z',
  },
  file: {
    viewBox: '0 0 24 24',
    d: 'M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z',
  },
};

/**
 * The "Things" tiles' icons: Material Icons, filled, the set Keep draws from
 * (book, restaurant, movie, music_note, place, flight, tv). Keep's own
 * glyphs for these were not read off its page (only the labels' were).
 */
const THING_ICONS: Record<ThingCategory, TileIcon> = {
  BOOKS: {
    viewBox: '0 0 24 24',
    d: 'M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 4h5v8l-2.5-1.5L6 12V4z',
  },
  FOOD: {
    viewBox: '0 0 24 24',
    d: 'M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z',
  },
  MOVIES: {
    viewBox: '0 0 24 24',
    d: 'M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z',
  },
  MUSIC: {
    viewBox: '0 0 24 24',
    d: 'M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z',
  },
  PLACES: {
    viewBox: '0 0 24 24',
    d: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z',
  },
  TRAVEL: {
    viewBox: '0 0 24 24',
    d: 'M21 16v-2l-8-5V3.5c0-.83-.67-1.5-1.5-1.5S10 2.67 10 3.5V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z',
  },
  TV: {
    viewBox: '0 0 24 24',
    d: 'M21 3H3c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h5v2h8v-2h5c1.1 0 1.99-.9 1.99-2L23 5c0-1.1-.9-2-2-2zm0 14H3V5h18v12z',
  },
};

/** The icon as an image with a size of its own, as Keep's tiles carry it. */
function tileIconUrl(icon: TileIcon): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="${icon.viewBox}"><path d="${icon.d}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Keep's label tile icon, read off keep.google.com. */
const LABEL_ICON: TileIcon = {
  viewBox: '0 0 48 48',
  d: 'M35.27 11.69A4.01 4.01 0 0 0 32 10l-22 .02c-2.21 0-4 1.77-4 3.98v20c0 2.21 1.79 3.98 4 3.98L32 38c1.35 0 2.54-.67 3.27-1.69L44 24z',
};

/**
 * Keep's filter card: square, on the light elevation, a 40px title in Roboto
 * 15 medium, then the tiles flush with its edges.
 *
 * It shows one row of tiles. A card with more than a row carries "More" at the
 * right of its header, which reveals the rest and turns into "Less"; the hidden
 * tiles are not rendered at all, so neither the keyboard nor a screen reader
 * walks through what the page is not showing. `perRow` is how many tiles the
 * row holds: four squares, or eight colour discs.
 */
function FilterCard({
  title,
  perRow = 4,
  children,
}: {
  title: string;
  perRow?: number;
  children: React.ReactNode;
}) {
  const { t } = useTranslation('search');
  const [expanded, setExpanded] = useState(false);
  const bodyId = useId();
  const titleId = useId();
  const items = Children.toArray(children);
  const overflows = items.length > perRow;
  return (
    // Keep names each card's region "Filtros de pesquisa Tipos" ("Types Search Filters").
    <section
      aria-label={t('filtersRegion', { section: title })}
      className="my-4 flow-root bg-(--k-search-card-bg) shadow-(--k-search-card-shadow)"
    >
      <div className="flex items-start justify-between">
        <h2
          id={titleId}
          className="h-10 p-2.5 font-medium font-sans text-(--k-search-card-title) text-[15px] leading-[normal]"
        >
          {title}
        </h2>
        {overflows && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={bodyId}
            aria-describedby={titleId}
            onClick={() => setExpanded((open) => !open)}
            className="h-10 px-4 font-medium font-sans text-(--k-search-focus) text-[13px] leading-[normal] outline-none hover:underline focus-visible:outline-2 focus-visible:outline-(--k-search-focus) focus-visible:-outline-offset-2"
          >
            {expanded ? t('less') : t('more')}
          </button>
        )}
      </div>
      <div id={bodyId} className="-m-0.5 flex flex-wrap">
        {overflows && !expanded ? items.slice(0, perRow) : items}
      </div>
    </section>
  );
}

/**
 * Keep's square tile, four to a card and 2px apart: the icon a quarter of its
 * width, centred; the caption in Roboto 13 from 80% down.
 */
function SearchTile({
  tone,
  label,
  icon,
  avatar,
  tooltip,
  onClick,
}: {
  tone: 'type' | 'plain';
  label: string;
  icon?: TileIcon;
  avatar?: string;
  tooltip?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-tooltip={tooltip}
      className="group w-1/4 border-2 border-(--k-search-card-bg) outline-none"
    >
      <span
        className={`relative block aspect-square group-focus-visible:outline-2 group-focus-visible:outline-(--k-search-focus) group-focus-visible:-outline-offset-2 ${
          tone === 'type'
            ? 'bg-(--k-search-type-bg) text-(--k-search-type-fg)'
            : 'bg-(--k-search-tile-bg) text-(--k-search-tile-fg)'
        }`}
      >
        {icon && (
          // Keep paints the icon as an image, a quarter of the tile wide and
          // centred; a mask of the same picture keeps the theme's colour.
          <span
            aria-hidden="true"
            className={`absolute inset-0 bg-current ${tone === 'plain' ? 'text-(--k-search-label-icon)' : ''}`}
            style={{
              maskImage: `url("${tileIconUrl(icon)}")`,
              maskPosition: '50% 50%',
              maskSize: '25% auto',
              maskRepeat: 'no-repeat',
            }}
          />
        )}
        {avatar && (
          <Initial
            name={avatar}
            className="-translate-x-1/2 -translate-y-1/2 absolute top-1/2 left-1/2 h-1/4 w-1/4 text-lg"
          />
        )}
        <span className="absolute inset-x-0 top-[80%] h-7 truncate px-[5px] text-center font-sans text-[13px] leading-[normal]">
          {label}
        </span>
      </span>
    </button>
  );
}

/** The avatar we have: a monogram, same as the note card's collaborator strip. */
function Initial({ name, className }: { name: string; className: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex flex-none items-center justify-center rounded-full bg-primary font-medium text-on-primary ${className}`}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

function FilterChip({
  label,
  swatch,
  avatar,
  onClear,
}: {
  label: string;
  swatch?: string;
  avatar?: string;
  onClear: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-2 rounded-full bg-accent-container py-1.5 pr-2 pl-3 font-medium text-on-surface text-sm">
      {avatar && <Initial name={avatar} className="-ml-1.5 h-5 w-5 text-[0.625rem]" />}
      {swatch && (
        <span
          className="h-4 w-4 rounded-full border border-(--outline)"
          style={{ background: `var(--note-${swatch})` }}
        />
      )}
      {label}
      <button
        type="button"
        aria-label={`× ${label}`}
        className="rounded-full px-1 text-on-surface-variant hover:text-on-surface"
        onClick={onClear}
      >
        ×
      </button>
    </span>
  );
}

/** The value once it has stopped changing for `ms` — the box is typed into a letter at a time. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}
