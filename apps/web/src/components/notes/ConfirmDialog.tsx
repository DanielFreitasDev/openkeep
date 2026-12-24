import { AlertDialog } from '@base-ui/react/alert-dialog';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import closeSvg from '../../assets/icons/close.svg?raw';
import { Icon } from '../Icon.js';
import { dialogBlueButtonClass, dialogButtonClass } from '../text-button.js';

/**
 * The box of Keep's questions, measured on keep.google.com (2026-12-19 and
 * 2026-12-22): 430px wide (270px below 600px), 24px in, centred on whole
 * pixels, over a 45% veil.
 */
export const alertPopupClass =
  'fixed inset-0 z-50 m-auto h-fit w-[430px] max-w-[calc(100vw-32px)] rounded-lg bg-surface p-6 shadow-(--elevation-3) outline-none compact:w-[270px]';

/** Its title, Google Sans 16px medium with 16px under it. */
export const alertTitleClass =
  'pr-2 pb-4 font-display font-medium text-(--k-menu-text) text-base leading-6 tracking-[0.1px]';

/** Its words, Roboto 14px with 24px under them. */
export const alertTextClass =
  'pb-6 font-sans text-(--k-menu-text) text-sm leading-5 tracking-[0.2px]';

/**
 * The answers, 40px a row, over 16px of the bottom padding; the last one is the
 * blue one, and it goes to a second row where the two do not fit one.
 */
export const alertAnswersClass = '-mb-4 flex flex-wrap items-start justify-end gap-y-1 pb-1';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Most of Keep's questions are a single line of text; a few carry a title over it. */
  title?: string;
  text: string;
  confirmLabel: string;
  /** "Cancel" unless the question has another way to say no; null when it only informs. */
  cancelLabel?: string | null;
  /** An × to call it off with, where both answers do something. */
  closable?: boolean;
  /** Starts with the focus on the blue answer instead of on the question itself. */
  focusAnswer?: boolean;
  onConfirm: () => void;
  onCancel?: () => void;
}

/** One of Keep's yes-or-no questions. Escape and a click beside it call it off. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  text,
  confirmLabel,
  cancelLabel,
  closable = false,
  focusAnswer = false,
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
          onClick={(e) => {
            e.stopPropagation();
            onOpenChange(false);
          }}
        />
        <AlertDialog.Popup
          ref={popupRef}
          // Asked from the composer, it is part of it: a click here is no click away.
          data-composer-popover=""
          initialFocus={focusAnswer ? confirmRef : popupRef}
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
              <AlertDialog.Close
                className={`${dialogButtonClass} mr-4 compact:mr-0`}
                onClick={onCancel}
              >
                {cancelLabel ?? t('cancel')}
              </AlertDialog.Close>
            )}
            <button
              ref={confirmRef}
              type="button"
              className={dialogBlueButtonClass}
              onClick={() => {
                onConfirm();
                onOpenChange(false);
              }}
            >
              {confirmLabel}
            </button>
          </div>
          {closable && (
            <AlertDialog.Close
              aria-label={t('cancel')}
              data-tooltip={t('cancel')}
              className="absolute top-2 right-2 flex h-[26px] w-[26px] items-center justify-center rounded-full border border-transparent text-(--k-glyph) opacity-54 outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-(--k-focus-frame-faint)"
            >
              <Icon svg={closeSvg} size={18} />
            </AlertDialog.Close>
          )}
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
