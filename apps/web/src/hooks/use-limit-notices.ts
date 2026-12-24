import { LIMITS } from '@openkeep/shared';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useSnackbarStore } from '../stores/snackbar.js';

/** The title counts down its last hundred characters; the text and the list only say "0 left". */
const TITLE_COUNTDOWN = 100;

const NOTICES = ['title', 'text', 'items'] as const;
type Notice = (typeof NOTICES)[number];

export interface LimitNotices {
  /** The title has been typed in, and is this long now. */
  title: (length: number) => void;
  /** The caret has come into the title, which is this long, or has left it. */
  titleCaret: (length: number | null) => void;
  /** Whether the text, or the item, that has the caret takes nothing more. */
  text: (full: boolean) => void;
  /** The list has this many items, and whether any is ticked. */
  items: (count: number, ticked: boolean) => void;
  clear: () => void;
}

/**
 * Keep's notices for a note that is running out of room: "99 characters left"
 * and "0 list items left", up for as long as it is so, with the way out next to
 * them. The title's is there only while the title has the caret (its script,
 * checked on screen 2026-12-22; MATRIX LIM-01).
 */
export function useLimitNotices({
  copyToGoogleDocs,
  deleteChecked,
  announce,
}: {
  /** Undefined where the instance has no Google integration. */
  copyToGoogleDocs?: (() => void) | undefined;
  deleteChecked: () => void;
  announce: (text: string) => void;
}): LimitNotices {
  const { t } = useTranslation('editor');
  const stand = useSnackbarStore((s) => s.stand);
  const clearPassing = useSnackbarStore((s) => s.clearPassing);
  const doing = useRef({ copyToGoogleDocs, deleteChecked, announce });
  doing.current = { copyToGoogleDocs, deleteChecked, announce };
  const up = useRef(new Map<Notice, string>());

  const put = useCallback(
    (key: Notice, message: string | null, action?: { label: string; run: () => void }) => {
      if (message === null) {
        if (up.current.delete(key)) stand(key, null);
        return;
      }
      const said = `${message} ${action?.label ?? ''}`;
      if (up.current.get(key) === said) return;
      if (!up.current.has(key)) doing.current.announce(message);
      up.current.set(key, said);
      stand(key, {
        message,
        quiet: true,
        ...(action ? { actionLabel: action.label, onAction: action.run } : {}),
      });
    },
    [stand],
  );

  const clear = useCallback(() => {
    for (const key of NOTICES) put(key, null);
  }, [put]);
  useEffect(() => clear, [clear]);

  return useMemo(() => {
    const charactersLeft = (key: Notice, count: number | null) => {
      if (count === null) return put(key, null);
      const message = t('charactersLeft', { count });
      const canCopy = doing.current.copyToGoogleDocs !== undefined;
      put(
        key,
        message,
        canCopy
          ? {
              label: t('copyToGoogleDocs'),
              run: () => {
                doing.current.copyToGoogleDocs?.();
                // Keep takes the offer away once it is taken.
                put(key, message);
              },
            }
          : undefined,
      );
    };
    const titleCaret = (length: number | null) => {
      const left = length === null ? null : LIMITS.noteTitleMax - length;
      charactersLeft('title', left !== null && left <= TITLE_COUNTDOWN ? Math.max(0, left) : null);
    };
    return {
      title: (length) => {
        clearPassing();
        titleCaret(length);
      },
      titleCaret,
      text: (full) => charactersLeft('text', full ? 0 : null),
      items: (count, ticked) => {
        const left = LIMITS.itemsPerNoteMax - count;
        put(
          'items',
          left > 0 ? null : t('listItemsLeft', { count: 0 }),
          ticked
            ? { label: t('deleteCheckedItems'), run: () => doing.current.deleteChecked() }
            : undefined,
        );
      },
      clear,
    };
  }, [put, clear, clearPassing, t]);
}
