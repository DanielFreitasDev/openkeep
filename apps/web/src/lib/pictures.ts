import { LIMITS } from '@openkeep/shared';
import type { ClipboardEvent } from 'react';
import i18n from '../i18n/index.js';

/** The types a note keeps as a picture. The server reads the bytes; these are the browser's word. */
const PICTURE_TYPES: readonly string[] = ['image/gif', 'image/jpeg', 'image/png', 'image/webp'];

/** The `accept` of every picture picker. */
export const PICTURE_ACCEPT = PICTURE_TYPES.join(',');

/** Named as in Keep's refusal, which has no WEBP because Keep takes none. */
const TYPE_NAMES = 'GIF, JPEG, JPG, PNG, WEBP';

/** A mega is 1024 × 1024 here, in bytes and in pixels. */
const mega = (n: number) => Math.round(n / 1024 / 1024);

/** What Keep says of a file that is not a picture, or is too large a one. */
export const refusedPicture = () =>
  i18n.t('notes:cannotUploadPicture', {
    types: TYPE_NAMES,
    size: mega(LIMITS.imageMaxBytes),
    pixels: mega(LIMITS.imageMaxPixels),
  });

const isPicture = (file: File) =>
  PICTURE_TYPES.includes(file.type.replace('image/jpg', 'image/jpeg'));

export interface PictureSize {
  width: number;
  height: number;
}

export interface CheckedPicture {
  file: File;
  size: PictureSize;
}

/**
 * The size a browser shows a picture at (an EXIF-rotated photo upright, as the
 * server will record it); null when it shows none. Loaded as the page would and
 * not decoded with `createImageBitmap`, which refuses the photos phones leave
 * with their last bytes missing.
 */
export async function pictureSize(blob: Blob): Promise<PictureSize | null> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
      image.onerror = () => resolve(null);
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function check(file: File): Promise<CheckedPicture | null> {
  if (!isPicture(file) || file.size > LIMITS.imageMaxBytes) return null;
  const size = await pictureSize(file);
  return size && size.width * size.height <= LIMITS.imageMaxPixels ? { file, size } : null;
}

/**
 * Sorts out the files picked, dropped or pasted for a note, as Keep does: the
 * pictures go in, whatever else came with them is `refused`. Reads the list
 * before it waits for anything, because emptying the input empties it too.
 */
export async function checkPictures(
  files: Iterable<File>,
): Promise<{ pictures: CheckedPicture[]; refused: boolean }> {
  const checked = await Promise.all(Array.from(files, check));
  const pictures = checked.filter((picture) => picture !== null);
  return { pictures, refused: pictures.length < checked.length };
}

/**
 * The pictures of a paste into one of a note's own fields (Keep). The title
 * takes any image and nothing else with it, so that a wrong one is refused with
 * a message; the text and the items take the types a note keeps, and the words
 * copied along with them go in as well.
 */
export function pastedPictures(e: ClipboardEvent<HTMLElement>): File[] {
  const target = e.target as HTMLElement;
  // A dialog opened from the note is in its React tree, not in its box.
  if (!e.currentTarget.contains(target)) return [];
  const inTitle = target.closest('[data-note-title]') !== null;
  if (!inTitle && !target.isContentEditable) return [];
  const pictures = Array.from(e.clipboardData.files).filter((file) =>
    inTitle ? file.type.startsWith('image/') : isPicture(file),
  );
  if (pictures.length > 0 && (inTitle || e.clipboardData.getData('text/plain') === '')) {
    e.preventDefault();
    e.stopPropagation();
  }
  return pictures;
}
