import { type ReactNode, type SyntheticEvent, useState } from 'react';
import { cardAspects, collageLayout } from '../../lib/collage.js';

export interface CollagePicture {
  key: string;
  /** As recorded with the picture; unknown for a file just picked, until it loads. */
  width?: number | null;
  height?: number | null;
}

/** What the picture's own `<img>` needs to sit in its place. */
export interface CollageImage {
  className: string;
  onLoad: (e: SyntheticEvent<HTMLImageElement>) => void;
}

const share = (value: number) => `${value * 100}%`;

/**
 * Keep's collage (see lib/collage.ts): each picture whole, at its own
 * proportions, the rows justified to the note's width. `onCard` is the board's
 * version: the first six, one beyond 5:1 stretched into it, as Keep draws it.
 */
export function Collage<T extends CollagePicture>({
  pictures,
  onCard = false,
  children,
}: {
  pictures: readonly T[];
  onCard?: boolean;
  /** Draws one picture and the controls over it; the image spreads `image`. */
  children: (picture: T, image: CollageImage) => ReactNode;
}) {
  /** Proportions read from the pictures themselves, where they were not recorded or are off. */
  const [loaded, setLoaded] = useState<Record<string, number>>({});
  const recorded = (p: T) => (p.width && p.height ? p.width / p.height : undefined);
  const read = (p: T) => (e: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    if (!naturalWidth || !naturalHeight) return;
    const aspect = naturalWidth / naturalHeight;
    // A thumbnail's own rounding is no reason to move anything.
    if (Math.abs(aspect / (loaded[p.key] ?? recorded(p) ?? 0) - 1) < 0.03) return;
    setLoaded((now) => ({ ...now, [p.key]: aspect }));
  };

  const known = pictures.map((p) => loaded[p.key] ?? recorded(p));
  // Alone and of unknown size, it takes the room it needs as it loads.
  const natural = known.length === 1 && known[0] === undefined;
  const aspects = known.map((aspect) => aspect ?? 1);
  const placed = onCard ? cardAspects(aspects) : aspects;
  const { boxes, height } = collageLayout(placed);

  return (
    <div className="relative" style={natural ? undefined : { paddingTop: share(height) }}>
      {boxes.map((box, i) => {
        const picture = pictures[i];
        if (!picture) return null;
        return (
          <div
            key={picture.key}
            className={`group/img ${natural ? 'relative' : 'absolute'}`}
            style={
              natural
                ? undefined
                : {
                    left: share(box.x),
                    top: share(box.y / height),
                    width: share(box.width),
                    height: share(box.height / height),
                  }
            }
          >
            {children(picture, {
              className: natural
                ? 'block h-auto w-full'
                : `block h-full w-full ${placed[i] === aspects[i] ? 'object-cover' : 'object-fill'}`,
              onLoad: read(picture),
            })}
          </div>
        );
      })}
    </div>
  );
}
