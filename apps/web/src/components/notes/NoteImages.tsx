import drawSvg from '@material-symbols/svg-700/outlined/draw.svg?raw';
import type { Attachment, FullNote } from '@openkeep/shared';
import { onlineManager } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import deleteKeepSvg from '../../assets/icons/delete-48.svg?raw';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useIsOnline } from '../../hooks/use-online.js';
import { attachmentFileUrl, attachmentThumbUrl } from '../../lib/attachments-api.js';
import { inkIsHere, newPageAddress, pageAddress } from '../../lib/drawing-pages.js';
import { retryUploads } from '../../lib/media-outbox.js';
import { canEditContent } from '../../lib/note-permissions.js';
import { selectImageStack } from '../../lib/note-selectors.js';
import { useSnackbarStore } from '../../stores/snackbar.js';
import { useUploadsStore } from '../../stores/uploads.js';
import { IconButton } from '../IconButton.js';
import { Collage, type CollageImage } from './Collage.js';
import { rememberViewerOpener } from './PhotoViewer.js';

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
 * Keep's bar at the foot of a picture on its way to the server: whole from the
 * start, only its stripes move. A picture narrower than it cuts it.
 */
function UploadBar() {
  const { t } = useTranslation('notes');
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden">
      <div
        role="status"
        aria-label={t('uploadingImage')}
        className="w-[324px] border border-[#999] p-px"
      >
        <div className="upload-stripes h-2" />
      </div>
    </div>
  );
}

/**
 * Attachment stack above the title (Keep) — images and drawings, laid out as
 * Keep's collage. Cards use thumbs and show the first six; the editor uses
 * originals and shows them all, offers per-image delete, and tapping a drawing
 * reopens the drawing editor.
 */
export function NoteImages({
  note,
  editable = false,
  viewable = false,
  alone = false,
}: {
  note: FullNote;
  editable?: boolean;
  /** Tapping a picture opens it full screen (the editor; cards open the note). */
  viewable?: boolean;
  /** The pictures are the whole card, so they round its bottom corners too. */
  alone?: boolean;
}) {
  const { t } = useTranslation('notes');
  const navigate = useNavigate();
  const m = useAttachmentMutations();
  const extras = useExtras();
  // The same note can be on the board and open in the editor at once.
  const uid = useId();
  const uploads = useUploadsStore((s) => s.byId);
  const online = useIsOnline();
  const images = selectImageStack(note.attachments);
  if (images.length === 0) return null;

  const openAt = (address: Record<string, unknown>) =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, ...address }),
      resetScroll: false,
    });

  /** Open a fresh drawing over this photo; the photo itself stays attached. */
  const drawOnImage = (att: Attachment) => openAt(newPageAddress({ photo: att.id }));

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
  const openViewer = (att: Attachment, opener: HTMLElement) => {
    rememberViewerOpener(opener);
    openAt({ viewer: att.id });
  };

  /**
   * A drawing goes back to the ink that made it. Keep does that without a
   * connection too, even with the rest of the note locked, when the ink is on
   * this device; when it is not, it says so and shows the picture.
   */
  const editDrawing = async (att: Attachment, opener: HTMLElement) => {
    // The page takes three seconds to call itself offline; this need not.
    if (onlineManager.isOnline() || (await inkIsHere(att))) {
      openAt(pageAddress(att.id));
      return;
    }
    useSnackbarStore.getState().show({ message: t('drawing:availableOnline') });
    openViewer(att, opener);
  };
  const isInk = (att: Attachment) => viewable && att.kind === 'drawing' && canEditContent(note);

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

  // Keep greys a picture out until the server has it. One waiting for the
  // connection is simply there: the page says that it is offline (an extra).
  const isSending = (att: Attachment) => online && uploads[att.id] === 'sending';
  const isStuck = (att: Attachment) => uploads[att.id] === 'failed';

  const picture = (att: Attachment, image: CollageImage) => (
    <img
      {...image}
      className={`${image.className} ${isSending(att) || isStuck(att) ? 'opacity-30' : ''}`}
      id={`${uid}-${att.id}`}
      // updatedAt busts the immutable URL cache when a drawing is re-saved.
      // The open note keeps the original whoever may edit it: going offline
      // must not swap it for a thumbnail the browser may not even hold.
      src={
        viewable
          ? attachmentFileUrl(att.id, att.updatedAt)
          : attachmentThumbUrl(att.id, att.updatedAt)
      }
      alt={altOf(att)}
      loading="lazy"
    />
  );

  const tile = (att: Attachment, image: CollageImage) => (
    <>
      {viewable ? (
        <button
          type="button"
          aria-label={isInk(att) ? t('drawing:editDrawing') : t('openImage')}
          // The action is the name; which picture it acts on is the description.
          aria-describedby={`${uid}-${att.id}`}
          className="block h-full w-full outline-none focus-visible:ring-2 focus-visible:ring-(--primary)"
          onClick={(e) => {
            e.stopPropagation();
            if (isInk(att)) void editDrawing(att, e.currentTarget);
            else openViewer(att, e.currentTarget);
          }}
        >
          {picture(att, image)}
        </button>
      ) : (
        picture(att, image)
      )}
      {isSending(att) && <UploadBar />}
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
    </>
  );

  return (
    // `flex-none`: inside the editor's scroller this is a flex item, and a
    // shrinking one would squeeze the picture into a hidden scroll box of its
    // own instead of letting the note scroll past it.
    <div
      className={`flex-none overflow-hidden ${
        alone
          ? 'min-h-[60px] rounded-[7px] max-md:rounded-[11px]'
          : 'rounded-t-[7px] max-md:rounded-t-[11px]'
      }`}
    >
      <Collage
        pictures={images.map((att) => ({
          key: att.id,
          width: att.width,
          height: att.height,
          att,
        }))}
        onCard={!viewable}
      >
        {({ att }, image) => tile(att, image)}
      </Collage>
      {images.some(isStuck) && (
        <div
          role="status"
          className="flex items-center justify-center bg-(--k-upload-failed) pt-[11px] pb-3 text-[13px] text-on-surface leading-[18px]"
        >
          {t('uploadFailedNotice')}
          <button
            type="button"
            // On a card the content lets the pointer through; the button takes it back.
            className="pointer-events-auto relative h-[18px] rounded-[4px] px-[5px] font-display text-(--k-upload-retry) leading-5 tracking-[0.0178571em] hover:underline focus-visible:outline-2 focus-visible:outline-(--primary)"
            onClick={(e) => {
              e.stopPropagation();
              retryUploads(note.id);
            }}
          >
            {t('retryUpload')}
          </button>
        </div>
      )}
    </div>
  );
}
