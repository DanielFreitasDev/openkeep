/**
 * Keep's text buttons ("Close", "Done", "Cancel", "Save"): Google Sans 14px
 * medium in 36px, over a wash that grows from 4% under the pointer to 12% with
 * the focus, however it got there, and 15.7% with both (its stylesheet, and
 * measured on 2026-12-23).
 */
export const textButtonFace =
  'rounded-[4px] py-2 font-display font-medium text-sm leading-5 tracking-[0.25px]';
export const greyWash =
  'hover:bg-(--k-text-button-hover) focus:bg-(--k-text-button-focus) focus:hover:bg-(--k-text-button-both)';
export const blueWash =
  'hover:bg-(--k-blue-button-hover) focus:bg-(--k-blue-button-focus) focus:hover:bg-(--k-blue-button-both)';
/** The same over a coloured ground: a snackbar, a tip's band. */
export const whiteWash =
  'hover:bg-(--k-white-button-hover) focus:bg-(--k-white-button-focus) focus:hover:bg-(--k-white-button-both)';

export const textButtonClass = `${textButtonFace} ${greyWash} px-6 text-(--k-close-text) outline-none`;
export const blueButtonClass = `${textButtonFace} ${blueWash} px-6 text-primary outline-none`;

/** In a dialog of Keep's the button with the focus is framed as well. */
export const dialogFrame = 'outline-offset-2 outline-(--k-focus-frame) focus:outline-2';
export const dialogButtonClass = `${textButtonFace} ${greyWash} ${dialogFrame} px-6 text-(--k-close-text)`;
export const dialogBlueButtonClass = `${textButtonFace} ${blueWash} ${dialogFrame} px-6 text-primary`;
