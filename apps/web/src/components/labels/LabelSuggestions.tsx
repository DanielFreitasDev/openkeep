import addSvg from '@material-symbols/svg-700/outlined/add.svg?raw';
import closeSvg from '@material-symbols/svg-700/outlined/close.svg?raw';
import type { FullNote } from '@openkeep/shared';
import { labelPathMap } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAi } from '../../hooks/use-ai.js';
import { useLabelMutations } from '../../hooks/use-label-mutations.js';
import { labelSuggestions } from '../../lib/ai-api.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { Icon } from '../Icon.js';

/** Characters a note needs before its labels are guessed: "ok" fits every label equally badly. */
export const SUGGEST_MIN_CHARS = 20;

/** Quiet time after the last save before asking — one request per pause, not per keystroke. */
const SETTLE_MS = 3_000;

/** Notes whose suggestions were dismissed in this session. */
const dismissedNotes = new Set<string>();

function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * Up to three of the account's labels that fit an unlabelled note, as chips
 * under it: a tap files the note, the ✕ dismisses them for the session. Asked
 * for once the note has been saved and left alone for a moment, so the guess
 * is about what the note says now. An OpenKeep AI extra (see `useAi`).
 */
export function LabelSuggestions({ note, text }: { note: FullNote; text: string }) {
  const { t } = useTranslation('ai');
  const ai = useAi();
  const { data: labels } = useQuery(labelsQuery);
  const labelM = useLabelMutations();
  const [dismissed, setDismissed] = useState(() => dismissedNotes.has(note.id));
  const version = useSettled(note.updatedAt, SETTLE_MS);

  const enabled =
    ai.embeddings &&
    !dismissed &&
    note.labelIds.length === 0 &&
    note.trashedAt === null &&
    !note.locked &&
    note.role !== 'viewer' &&
    text.trim().length >= SUGGEST_MIN_CHARS &&
    (labels?.length ?? 0) > 0;

  const { data } = useQuery({
    queryKey: ['label-suggestions', note.id, version],
    queryFn: ({ signal }) => labelSuggestions(note.id, signal),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 60_000,
    retry: false,
  });

  if (!enabled || !data || !labels) return null;
  const paths = labelPathMap(labels);
  const chips = data.flatMap((s) => labels.filter((l) => l.id === s.labelId));
  if (chips.length === 0) return null;

  return (
    <fieldset
      aria-label={t('suggestedLabels')}
      data-testid="label-suggestions"
      className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 border-0 px-4 pt-0 pb-2"
    >
      <span className="font-medium text-[0.6875rem] text-on-surface-variant">
        {t('suggestedLabels')}
      </span>
      {chips.map((label) => (
        <button
          key={label.id}
          type="button"
          aria-label={t('addSuggestedLabel', { name: paths.get(label.id) ?? label.name })}
          className="inline-flex h-6 max-w-[10rem] items-center gap-0.5 rounded-full border border-(--outline) border-dashed px-2 font-medium text-[0.6875rem] text-on-surface-variant outline-none hover:bg-(--surface-hover) focus-visible:bg-(--surface-hover) focus-visible:outline-2 focus-visible:outline-(--primary)"
          onClick={() =>
            labelM.setNoteLabel.mutate({ noteId: note.id, labelId: label.id, on: true })
          }
        >
          <Icon svg={addSvg} size={14} />
          <span className="truncate">{label.name}</span>
        </button>
      ))}
      <button
        type="button"
        aria-label={t('dismissSuggestions')}
        data-tooltip={t('dismissSuggestions')}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full text-on-surface-variant outline-none hover:bg-(--surface-hover) focus-visible:bg-(--surface-hover) focus-visible:outline-2 focus-visible:outline-(--primary)"
        onClick={() => {
          dismissedNotes.add(note.id);
          setDismissed(true);
        }}
      >
        <Icon svg={closeSvg} size={14} />
      </button>
    </fieldset>
  );
}
