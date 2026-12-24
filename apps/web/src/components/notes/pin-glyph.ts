import pinSvg from '../../assets/icons/pin.svg?raw';
import pinFilledSvg from '../../assets/icons/pin-filled.svg?raw';
import pinPictureSvg from '../../assets/icons/pin-picture.svg?raw';
import pinPictureFilledSvg from '../../assets/icons/pin-picture-filled.svg?raw';

/**
 * Keep's pin, outlined or filled. Over a picture it is dark inside a light
 * outline, the same in both themes, so it reads on any of them (MATRIX CARD-15).
 */
export function pinGlyph(pinned: boolean, overPicture: boolean): string {
  if (overPicture) return pinned ? pinPictureFilledSvg : pinPictureSvg;
  return pinned ? pinFilledSvg : pinSvg;
}
