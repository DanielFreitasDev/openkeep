import { Dialog } from '@base-ui/react/dialog';
import type { AiNoteAction } from '@openkeep/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { runNoteAction } from '../../lib/ai-api.js';
import { ApiError } from '../../lib/api.js';
import { KeepSpinner } from '../KeepSpinner.js';

/** The message for an AI failure, in the reader's language (the server's detail is English). */
export function aiErrorKey(err: unknown): string {
  if (!(err instanceof ApiError)) return 'errorGeneric';
  switch (err.code) {
    case 'ai_timeout':
      return 'errorTimeout';
    case 'ai_unavailable':
      return 'errorUnavailable';
    case 'rate_limited':
      return 'errorRateLimited';
    case 'ai_not_enabled':
    case 'ai_not_configured':
      return 'errorDisabled';
    default:
      return 'errorGeneric';
  }
}

type State =
  | { kind: 'working' }
  | { kind: 'ready'; text: string }
  | { kind: 'failed'; messageKey: string };

/**
 * The review step of "Summarize note" and "Suggest a title": the request runs
 * while the dialog is open (Cancel aborts it, server side too), the answer is
 * shown as it will be written, and only "Use title"/"Add to note" writes it —
 * through the editor, so it is an ordinary edit with undo and history.
 */
export function AiReviewDialog({
  noteId,
  action,
  host,
  before,
  onApply,
  onClose,
}: {
  noteId: string;
  action: AiNoteAction;
  host: string;
  /** Awaited before the request: the note's own pending saves. */
  before?: () => Promise<void>;
  onApply: (text: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('ai');
  const [state, setState] = useState<State>({ kind: 'working' });
  const controllerRef = useRef<AbortController | null>(null);
  // Through a ref: the caller passes a fresh closure every render, and the
  // request must start once per open, not once per render.
  const beforeRef = useRef(before);
  beforeRef.current = before;

  const run = useCallback(() => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ kind: 'working' });
    (beforeRef.current ?? (() => Promise.resolve()))()
      .then(() => runNoteAction(noteId, action, controller.signal))
      .then(
        ({ text }) => {
          if (!controller.signal.aborted) setState({ kind: 'ready', text });
        },
        (err: unknown) => {
          if (!controller.signal.aborted) setState({ kind: 'failed', messageKey: aiErrorKey(err) });
        },
      );
  }, [noteId, action]);

  useEffect(() => {
    run();
    return () => controllerRef.current?.abort();
  }, [run]);

  const close = () => {
    controllerRef.current?.abort();
    onClose();
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Backdrop forceRender className="fixed inset-0 z-50 bg-(--scrim)" />
        <Dialog.Popup
          data-testid="ai-review"
          className="-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[min(92vw,480px)] overflow-y-auto rounded-lg bg-surface p-6 shadow-(--elevation-3)"
        >
          <Dialog.Title className="font-display text-lg text-on-surface">
            {t(action === 'title' ? 'titleHeading' : 'summaryHeading')}
          </Dialog.Title>
          <div className="mt-4 min-h-12" aria-live="polite" aria-busy={state.kind === 'working'}>
            {state.kind === 'working' && (
              <p className="flex items-center gap-3 text-on-surface-variant text-sm">
                <KeepSpinner className="text-(--primary)" />
                {t('working')}
              </p>
            )}
            {state.kind === 'ready' && (
              <>
                <p
                  data-testid="ai-review-text"
                  className={`whitespace-pre-wrap text-on-surface ${
                    action === 'title' ? 'font-display text-lg' : 'text-sm leading-6'
                  }`}
                >
                  {state.text}
                </p>
                <p className="mt-3 text-on-surface-variant text-xs">{t('reviewHint', { host })}</p>
              </>
            )}
            {state.kind === 'failed' && (
              <p role="alert" className="text-red-600 text-sm dark:text-red-400">
                {t(state.messageKey)}
              </p>
            )}
          </div>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button type="button" className={buttonClass} onClick={close}>
              {t('common:cancel')}
            </button>
            {state.kind !== 'working' && (
              <button type="button" className={buttonClass} onClick={run}>
                {t('tryAgain')}
              </button>
            )}
            {state.kind === 'ready' && (
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  onApply(state.text);
                  onClose();
                }}
              >
                {t(action === 'title' ? 'useTitle' : 'addSummary')}
              </button>
            )}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const buttonClass =
  'rounded px-4 py-2 font-medium text-primary text-sm outline-none hover:bg-(--surface-hover) focus-visible:bg-(--surface-hover)';
