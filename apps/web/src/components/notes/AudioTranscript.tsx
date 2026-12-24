import type { Attachment } from '@openkeep/shared';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';

const linkButtonClass =
  'rounded-[4px] px-2 py-1 font-display font-medium text-(--primary) text-sm leading-5 outline-none hover:bg-(--k-blue-button-hover) focus-visible:ring-2 focus-visible:ring-(--primary)';

/**
 * The transcript under a recording — an OpenKeep extra (Keep's web app shows
 * none). Collapsed behind "Show transcript" so a note full of voice memos still
 * reads as a note; inside, the words, or where getting them stands, with the
 * retry and remove an editor needs. Viewers read; they do not act.
 */
export function AudioTranscript({
  noteId,
  attachment,
  editable,
  engineOn,
}: {
  noteId: string;
  attachment: Attachment;
  editable: boolean;
  /** This instance can transcribe (otherwise only an existing transcript is shown). */
  engineOn: boolean;
}) {
  const { t } = useTranslation('notes');
  const m = useAttachmentMutations();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const status = attachment.textStatus;
  const ids = { noteId, attachmentId: attachment.id };
  const busy = m.transcribe.isPending || m.removeTranscript.isPending;

  let body: React.ReactNode;
  let action: React.ReactNode = null;
  if (status === 'done') {
    body =
      attachment.text && attachment.text !== '' ? (
        <p className="whitespace-pre-wrap">{attachment.text}</p>
      ) : (
        <p className="text-on-surface-variant">{t('transcriptEmpty')}</p>
      );
    if (editable) {
      action = (
        <button
          type="button"
          className={linkButtonClass}
          disabled={busy}
          onClick={() => m.removeTranscript.mutate(ids)}
        >
          {t('removeTranscript')}
        </button>
      );
    }
  } else if (status === 'pending') {
    body = <p className="text-on-surface-variant">{t('transcribing')}</p>;
  } else if (status === 'failed') {
    body = <p className="text-on-surface-variant">{t('transcriptFailedState')}</p>;
    if (editable && engineOn) {
      action = (
        <button
          type="button"
          className={linkButtonClass}
          disabled={busy}
          onClick={() => m.transcribe.mutate(ids)}
        >
          {t('retryTranscript')}
        </button>
      );
    }
  } else {
    // Never read (no engine when it arrived), or removed on purpose.
    body = <p className="text-on-surface-variant">{t('transcriptNone')}</p>;
    if (editable && engineOn) {
      action = (
        <button
          type="button"
          className={linkButtonClass}
          disabled={busy}
          onClick={() => m.transcribe.mutate(ids)}
        >
          {t('transcribe')}
        </button>
      );
    }
  }

  return (
    <div className="px-2 pb-1">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        className={linkButtonClass}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {open ? t('hideTranscript') : t('showTranscript')}
      </button>
      {open && (
        <section
          id={panelId}
          aria-label={t('transcript')}
          // Announce the words when they arrive while the panel is open.
          aria-live="polite"
          className="mt-1 flex flex-col items-start gap-1 rounded-lg border border-(--outline-variant) px-3 py-2 text-on-surface text-sm"
        >
          {body}
          {action}
        </section>
      )}
    </div>
  );
}
