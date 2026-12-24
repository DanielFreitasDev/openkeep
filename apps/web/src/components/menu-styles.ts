/**
 * Keep web's menu surface, shared by every dropdown (gear, card and editor
 * "More", account): a white sheet with a 4px radius and the two-layer
 * Material shadow, 6px of padding top and bottom, and 32px rows whose label
 * sits 18px in, darkening by 8% black under the pointer. It fades in over
 * 218ms (`ease`), as Keep's does, and goes at once. The fade is an animation
 * rather than a transition so it starts when the popup mounts: Base UI
 * positions it a frame later, and a transition from there settled ~25ms
 * after Keep's (measured with the audit's `menu-open` timeline).
 */
export const keepMenuPopupClass =
  'z-50 min-w-max rounded-[4px] bg-(--k-menu-bg) py-1.5 shadow-(--k-menu-shadow) outline-none animate-[fade-in_218ms_ease] motion-reduce:animate-none';

export const keepMenuItemClass =
  'flex cursor-pointer select-none items-center border border-transparent py-[5px] pr-2.5 pl-[17px] font-display text-(--k-menu-text) text-sm leading-5 tracking-[0.2px] outline-none data-[highlighted]:bg-(--k-menu-hover)';

/** The last item of a note's menu, "Delete note", has a rule over it. */
export const keepMenuLastItemClass = `${keepMenuItemClass} relative mt-1 before:absolute before:-top-0.5 before:right-3 before:left-3 before:h-px before:bg-(--outline-variant)`;

/** Keep's greyed-out item: 54% text, the arrow cursor, no highlight. */
export const keepMenuDisabledClass =
  'data-[disabled]:cursor-default data-[disabled]:bg-transparent data-[disabled]:text-(--k-menu-disabled)';
