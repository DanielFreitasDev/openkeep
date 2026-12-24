import type { FullNote, Label } from '@openkeep/shared';
import { flattenLabelTree, labelPathMap } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useExtras } from '../../hooks/use-extras.js';
import { useLabelMutations } from '../../hooks/use-label-mutations.js';
import { useOfflineLocked } from '../../hooks/use-online.js';
import { labelsQuery } from '../../lib/labels-api.js';
import {
  ChipRemove,
  chipClass,
  chipFaceClass,
  chipFaceRoomClass,
  chipTextClass,
  fitOnCard,
  MoreChip,
} from '../notes/ChipRow.js';
import { LabelDot } from './LabelStyleMenu.js';

/** The words make room for the ×: 8px less than the button they are in, from the left. */
const labelTextRoomClass =
  'group-hover/chip:w-[calc(100%-8px)] group-hover/chip:text-left group-has-[:focus-visible]/chip:w-[calc(100%-8px)] group-has-[:focus-visible]/chip:text-left no-hover:w-[calc(100%-8px)] no-hover:text-left';

/** A note's labels in the order Keep shows them, A to Z; the drawer's own order with the extras on. */
export function chipLabels(labels: Label[], labelIds: string[], extras: boolean): Label[] {
  const ordered = extras ? labels : labels.map((l) => ({ ...l, position: '', parentId: null }));
  const mine = new Set(labelIds);
  return flattenLabelTree(ordered)
    .map((row) => row.label)
    .filter((l) => mine.has(l.id));
}

/**
 * A note's labels in its chip row (MATRIX CARD-16). A card shows all of up to
 * three, else two and "+N"; the open note and the composer show every one. A
 * chip leads to its label, and its × (`onRemove`) takes the label off at once.
 */
export function LabelChips({
  labelIds,
  onCard = false,
  onRemove,
}: {
  labelIds: string[];
  onCard?: boolean;
  onRemove?: (labelId: string) => void;
}) {
  const { t } = useTranslation('labels');
  const { data: labels } = useQuery(labelsQuery);
  const navigate = useNavigate();
  const extras = useExtras();

  if (labelIds.length === 0 || !labels) return null;
  // The chip shows the leaf name: a card has no room for `Work/Clients/ACME`.
  // Where labels have a tree (the extras) its tooltip carries the full path.
  const paths = labelPathMap(labels);
  const { shown, more } = fitOnCard(chipLabels(labels, labelIds, extras), onCard);

  return (
    <>
      {shown.map((label) => {
        const path = paths.get(label.id) ?? label.name;
        return (
          <span
            key={label.id}
            data-label-chip=""
            className={chipClass}
            // A label's colour and emoji are OpenKeep extras; Keep's chips are plain.
            style={
              extras && label.color !== 'default'
                ? { background: `var(--note-${label.color})` }
                : undefined
            }
          >
            <button
              type="button"
              className={`cursor-pointer ${chipFaceClass} ${onRemove ? chipFaceRoomClass : ''}`}
              data-tooltip={path === label.name ? undefined : path}
              onClick={(e) => {
                e.stopPropagation();
                void navigate({ to: '/label/$', params: { _splat: path } });
              }}
            >
              {extras && label.emoji && (
                <span className="mr-1 flex-none">
                  <LabelDot label={label} size={14} />
                </span>
              )}
              <span className={`${chipTextClass} ${onRemove ? labelTextRoomClass : ''}`}>
                {label.name}
              </span>
            </button>
            {onRemove && (
              <ChipRemove label={t('removeLabel')} onRemove={() => onRemove(label.id)} />
            )}
          </span>
        );
      })}
      {more > 0 && <MoreChip count={more} />}
    </>
  );
}

/** The chips of a saved note. Its × is gone in the Trash and, as on Keep, while offline. */
export function NoteLabelChips({ note, onCard = false }: { note: FullNote; onCard?: boolean }) {
  const m = useLabelMutations();
  const offlineLocked = useOfflineLocked();
  return (
    <LabelChips
      labelIds={note.labelIds}
      onCard={onCard}
      onRemove={
        offlineLocked || note.trashedAt !== null
          ? undefined
          : (labelId) => m.setNoteLabel.mutate({ noteId: note.id, labelId, on: false })
      }
    />
  );
}
