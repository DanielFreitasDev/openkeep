import type { NoteColor } from '@openkeep/shared';
import { useTranslation } from 'react-i18next';
import { useMountTransition } from '../../hooks/use-mount-transition.js';

const FADE_MS = 218;

/**
 * Keep's "Drop images here" over the card, the composer or the open note that
 * would take the files (see `hooks/use-file-drop.ts`): the note's own colour at
 * 95% and a dashed frame 4px in. The closed composer's words are smaller.
 */
export function DropCover({
  shown,
  color,
  small = false,
}: {
  shown: boolean;
  color: NoteColor;
  small?: boolean;
}) {
  const { t } = useTranslation('notes');
  const { mounted, entered } = useMountTransition(shown, FADE_MS);
  if (!mounted) return null;
  return (
    <div
      data-drop-cover=""
      style={{ background: `var(--note-${color})` }}
      className={`absolute inset-0 z-30 rounded-[inherit] transition-opacity duration-[218ms] ease-in ${
        entered ? 'opacity-95' : 'opacity-0'
      }`}
    >
      <div
        className={`absolute inset-1 flex items-center justify-center border-4 border-(--k-drop) border-dashed text-center font-bold text-(--k-drop) leading-[normal] ${
          small ? 'text-[14px]' : 'text-[18px]'
        }`}
      >
        {t('dropImagesHere')}
      </div>
    </div>
  );
}
