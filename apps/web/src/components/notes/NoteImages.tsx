import closeSvg from '@material-symbols/svg-700/outlined/close.svg?raw';
import drawSvg from '@material-symbols/svg-700/outlined/draw.svg?raw';
import type { Attachment, FullNote } from '@openkeep/shared';
import { useNavigate } from '@tanstack/react-router';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import deleteKeepSvg from '../../assets/icons/delete-48.svg?raw';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';
import { useExtras } from '../../hooks/use-extras.js';
import { attachmentFileUrl, attachmentThumbUrl } from '../../lib/attachments-api.js';
import { isLocalMedia } from '../../lib/media-outbox.js';
import { selectImageStack } from '../../lib/note-selectors.js';
import { IconButton } from '../IconButton.js';
import { AudioTranscript } from './AudioTranscript.js';
import { rememberViewerOpener } from './PhotoViewer.js';

/**
 * Keep's collage rows: three across, then two when only four are left, and
 * never a lone image stranded on a row of its own.
 */
function collageRows(images: Attachment[]): Attachment[][] {
  const rows: Attachment[][] = [];
  for (let i = 0; i < images.length; ) {
    const take = images.length - i === 4 ? 2 : Math.min(3, images.length - i);
    rows.push(images.slice(i, i + take));
    i += take;
  }
  return rows;
}

/**
 * Keep's "Remove image" over a picture in the open note (measured on
 * keep.google.com): a 30px square with 2px corners, black at 80% with an 18px
 * white bin, 5px in from the picture's bottom-right corner. It fades in to 75%
 * while the pointer is on the picture and to full on the control itself,
 * linearly over 218ms; the keyboard finds it too.
 */
export const PICTURE_ACTION =
  'inline-flex flex-none cursor-pointer items-center justify-center rounded-[2px] bg-black/80 text-white opacity-0 transition-opacity duration-[218ms] ease-linear group-hover/img:opacity-75 hover:opacity-100! focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--primary)';

/**
 * Attachment stack above the title (Keep) — images and drawings. Cards use
 * thumbs; the editor uses originals, offers per-image delete, and tapping a
 * drawing reopens the drawing editor. Audio renders a player.
 *
 * One image shows whole, at its own proportions; several tile into a collage
 * of equal-height rows, because stacking them full-width turns a note with
 * three photos into a scroll of its own.
 */
export function NoteImages({
  note,
  editable = false,
  viewable = false,
  transcripts = null,
}: {
  note: FullNote;
  editable?: boolean;
  /** Tapping a picture opens it full screen (the editor; cards open the note). */
  viewable?: boolean;
  /**
   * Show the transcript control under each recording (an extra, in the
   * editor): `engineOn` says whether this instance can transcribe. Null hides it.
   */
  transcripts?: { engineOn: boolean } | null;
}) {
  const { t } = useTranslation('notes');
  const navigate = useNavigate();
  const m = useAttachmentMutations();
  const extras = useExtras();
  // The same note can be on the board and open in the editor at once.
  const uid = useId();
  const images = selectImageStack(note.attachments);
  const audios = note.attachments.filter((a) => a.kind === 'audio');
  if (images.length === 0 && audios.length === 0) return null;

  const editDrawing = (att: Attachment) =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, drawing: att.id, photo: undefined }),
      resetScroll: false,
    });

  /** Open a fresh drawing over this photo; the photo itself stays attached. */
  const drawOnImage = (att: Attachment) =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, drawing: 'new', photo: att.id }),
      resetScroll: false,
    });

  /**
   * Keep replaces a photo with the drawing made over it, so removing that
   * drawing leaves no picture behind. With the extras on, the photo stays
   * attached underneath and comes back instead.
   */
  const removePicture = (att: Attachment) => {
    const withPhoto = !extras && att.photoAttachmentId ? [att.photoAttachmentId] : [];
    // Keep says "Image deleted" for a photo (with ink or not), "Drawing deleted" for a drawing.
    const message = t(
      att.kind === 'drawing' && !att.photoAttachmentId ? 'drawingDeleted' : 'imageDeleted',
    );
    m.removeWithUndo(note.id, [att.id, ...withPhoto], message);
  };

  /** The picture on its own, full screen, with the note's others alongside. */
  const openViewer = (att: Attachment) =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, viewer: att.id }),
      resetScroll: false,
    });

  const tiled = images.length > 1;

  /**
   * Keep's pictures have no text alternative at all; here each one says what
   * it is and where it sits in the stack ("Image 2 of 3"). Nothing about the
   * file — a photo's name or metadata is not the reader's business.
   */
  const altOf = (att: Attachment) =>
    t(att.kind === 'drawing' ? 'drawingAlt' : 'imageAlt', {
      count: images.length,
      index: images.indexOf(att) + 1,
    });

  const picture = (att: Attachment) => (
    <img
      id={`${uid}-${att.id}`}
      // updatedAt busts the immutable URL cache when a drawing is re-saved.
      src={
        editable
          ? attachmentFileUrl(att.id, att.updatedAt)
          : attachmentThumbUrl(att.id, att.updatedAt)
      }
      alt={altOf(att)}
      // The recorded size, as attributes and never as an `aspect-ratio` rule:
      // attributes hold the space open while the picture is on its way and then
      // stand aside for its true proportions, where the rule would outrank them
      // and squash a photo whose stored numbers have gone stale.
      width={att.width ?? undefined}
      height={att.height ?? undefined}
      loading="lazy"
      className={tiled ? 'block h-full w-full object-cover' : 'block h-auto w-full'}
    />
  );

  const tile = (att: Attachment) => (
    <div key={att.id} className={`group/img relative ${tiled ? 'min-w-0 flex-1' : ''}`}>
      {/* A drawing goes back to the ink that made it; a photo opens on its own. */}
      {(editable && att.kind === 'drawing') || viewable ? (
        <button
          type="button"
          aria-label={
            editable && att.kind === 'drawing' ? t('drawing:editDrawing') : t('openImage')
          }
          // The action is the name; which picture it acts on is the description.
          aria-describedby={`${uid}-${att.id}`}
          className={`block w-full outline-none focus-visible:ring-2 focus-visible:ring-(--primary) ${
            tiled ? 'h-full' : ''
          }`}
          onClick={(e) => {
            e.stopPropagation();
            if (editable && att.kind === 'drawing') editDrawing(att);
            else {
              rememberViewerOpener(e.currentTarget);
              openViewer(att);
            }
          }}
        >
          {picture(att)}
        </button>
      ) : (
        picture(att)
      )}
      {editable && (
        <div className="absolute right-[5px] bottom-[5px] flex gap-1">
          {/* Keep draws on a photo from the viewer's pen; this shortcut is ours. */}
          {extras && att.kind === 'image' && (
            <IconButton
              svg={drawSvg}
              label={t('drawing:drawOnImage')}
              size={30}
              iconSize={18}
              bare
              className={PICTURE_ACTION}
              onClick={(e) => {
                e.stopPropagation();
                drawOnImage(att);
              }}
            />
          )}
          <IconButton
            svg={deleteKeepSvg}
            label={t('removeImage')}
            size={30}
            iconSize={18}
            bare
            className={PICTURE_ACTION}
            onClick={(e) => {
              e.stopPropagation();
              removePicture(att);
            }}
          />
        </div>
      )}
    </div>
  );

  return (
    // `flex-none`: inside the editor's scroller this is a flex item, and a
    // shrinking one would squeeze the picture into a hidden scroll box of its
    // own instead of letting the note scroll past it.
    <div className="flex-none overflow-hidden rounded-t-lg">
      {tiled
        ? collageRows(images).map((row) => (
            // Every row is the same height whatever it holds, so the collage
            // reads as a block rather than a ladder.
            <div key={row[0]?.id} className="flex aspect-[12/5] gap-px mt-px first:mt-0">
              {row.map(tile)}
            </div>
          ))
        : images.map(tile)}
      {audios.map((att) => (
        <div key={att.id}>
          <div className="flex items-center gap-1 px-2">
            {/* biome-ignore lint/a11y/useMediaCaption: user-recorded audio notes have no caption track */}
            <audio
              controls
              preload="none"
              src={attachmentFileUrl(att.id)}
              // On a card the content lets the pointer through to the open
              // control; the player takes it back.
              className="pointer-events-auto relative my-1 min-w-0 flex-1"
              onClick={(e) => e.stopPropagation()}
            />
            {editable && (
              // Always visible, unlike the one over an image: a native player
              // fills its row, so there is no quiet corner to reveal it in.
              <IconButton
                svg={closeSvg}
                label={t('removeAudio')}
                size={32}
                iconSize={16}
                className="flex-none text-on-surface-variant"
                onClick={(e) => {
                  e.stopPropagation();
                  m.remove.mutate({ noteId: note.id, attachmentId: att.id });
                }}
              />
            )}
          </div>
          {/* A recording still waiting in this browser has nothing to transcribe yet. */}
          {transcripts && !isLocalMedia(att.id) && (transcripts.engineOn || att.text !== null) && (
            <AudioTranscript
              noteId={note.id}
              attachment={att}
              editable={editable}
              engineOn={transcripts.engineOn}
            />
          )}
        </div>
      ))}
    </div>
  );
}
