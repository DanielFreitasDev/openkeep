import { Icon } from './Icon.js';

/**
 * Keep's empty state: a 120px glyph at 10% black, 200px under what comes
 * before it (the header, or the composer's edge), and a Google Sans 22px
 * caption 20px below. The phone layer centers it in the view instead.
 */
export function EmptyView({
  svg,
  text,
  afterComposer = false,
  heading = false,
}: {
  svg: string;
  text: string;
  /** The caption is the page's h1 (a page with nothing else to say). */
  heading?: boolean;
  /** Under the composer, whose own 16px margin already counts toward the 200. */
  afterComposer?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center gap-5 text-on-surface-variant max-md:min-h-[60vh] max-md:justify-center max-md:pt-0 ${
        afterComposer ? 'pt-[184px]' : 'pt-[200px]'
      }`}
    >
      <Icon svg={svg} size={120} className="text-(--k-empty-icon)" />
      {heading ? (
        <h1 className="text-center font-display font-normal text-[22px] leading-7">{text}</h1>
      ) : (
        <p className="text-center font-display text-[22px] leading-7">{text}</p>
      )}
    </div>
  );
}
