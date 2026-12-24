import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { PICTURE_ACCEPT } from '../../lib/pictures.js';
import { announce } from '../../stores/announcer.js';

/**
 * The hidden file field behind every "Add image". It takes several pictures at
 * once, as Keep's does, and Keep says how many went in.
 */
export function PictureInput({
  inputRef,
  onPick,
  say = announce,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  /** Reads the files before it waits for anything: the field is emptied right after. */
  onPick: (files: FileList) => Promise<number>;
  /** The live region at hand. */
  say?: (text: string) => void;
}) {
  const { t } = useTranslation('notes');
  return (
    <input
      ref={inputRef}
      type="file"
      multiple
      accept={PICTURE_ACCEPT}
      className="hidden"
      onChange={(e) => {
        const { files } = e.target;
        if (files) {
          void onPick(files).then((count) => {
            if (count > 0) say(t('imagesAdded', { count }));
          });
        }
        e.target.value = '';
      }}
    />
  );
}
