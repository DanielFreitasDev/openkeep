import { AlertDialog } from '@base-ui/react/alert-dialog';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * The box of Keep's questions, measured on keep.google.com (2026-12-19 and
 * 2026-12-22): 430px wide, 24px in, centred on whole pixels, over a 45% veil.
 */
export const alertPopupClass =
  '-translate-x-1/2 -translate-y-1/2 fixed top-1/2 left-1/2 z-50 w-[430px] max-w-[calc(100vw-32px)] rounded-lg bg-surface p-6 shadow-(--elevation-3) outline-none';

/** Its title, Google Sans 16px medium with 16px under it. */
export const alertTitleClass =
  'pr-2 pb-4 font-display font-medium text-(--k-menu-text) text-base leading-6 tracking-[0.1px]';

/** Its words, Roboto 14px with 24px under them. */
export const alertTextClass =
  'pb-6 font-sans text-(--k-menu-text) text-sm leading-5 tracking-[0.2px]';

/** The answers' row, 40px that eat 16px of the bottom padding; the last answer is the blue one. */
export const alertAnswersClass = '-mb-4 flex h-10 items-start justify-end';
// Keep frames the answer with the focus however it got there, a click included.
const answerClass =
  'rounded-[4px] px-6 py-2 font-display font-medium text-sm leading-5 tracking-[0.25px] outline-offset-2 outline-(--k-focus-frame) focus:outline-2';
/** Keep's plain text button, "Cancel" here and the footer's in the Collaborators dialog. */
export const textButtonClass = `${answerClass} text-(--k-close-text) hover:bg-(--k-alert-button-hover) focus:bg-(--k-alert-button-focus)`;
export const alertCancelClass = `${textButtonClass} mr-4`;
export const alertConfirmClass = `${answerClass} text-primary hover:bg-(--k-alert-primary-hover) focus:bg-(--k-alert-primary-focus)`;

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Most of Keep's questions are a single line of text; a few carry a title over it. */
  title?: string;
  text: string;
  confirmLabel: string;
  /** "Cancel" unless the question has another way to say no; null when it only informs. */
  cancelLabel?: string | null;
  onConfirm: () => void;
  onCancel?: () => void;
}

/**
 * One of Keep's yes-or-no questions. A titled one starts with the focus on its
 * answer, the others on the question itself; only its answers and Escape close
 * it.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  text,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation('common');
  const popupRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog.Root open={open} onOpenChange={onOpenChange}>
      <AlertDialog.Portal>
        {/* Base UI leaves it out over another dialog, and an open note is one. */}
        <AlertDialog.Backdrop
          forceRender
          data-composer-popover=""
          className="fixed inset-0 z-50 bg-(--k-dialog-scrim)"
        />
        <AlertDialog.Popup
          ref={popupRef}
          // Asked from the composer, it is part of it: a click here is no click away.
          data-composer-popover=""
          initialFocus={title ? confirmRef : popupRef}
          className={alertPopupClass}
          // A question asked from a card is a child of the card: its clicks are its own.
          onClick={(e) => e.stopPropagation()}
        >
          {title ? (
            <>
              <AlertDialog.Title className={alertTitleClass}>{title}</AlertDialog.Title>
              <AlertDialog.Description className={alertTextClass}>{text}</AlertDialog.Description>
            </>
          ) : (
            // The words double as the dialog's name: Title wires aria-labelledby.
            <AlertDialog.Title render={<p />} className={alertTextClass}>
              {text}
            </AlertDialog.Title>
          )}
          <div className={alertAnswersClass}>
            {cancelLabel !== null && (
              <AlertDialog.Close className={alertCancelClass} onClick={onCancel}>
                {cancelLabel ?? t('cancel')}
              </AlertDialog.Close>
            )}
            <button
              ref={confirmRef}
              type="button"
              className={alertConfirmClass}
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
            >
              {confirmLabel}
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
