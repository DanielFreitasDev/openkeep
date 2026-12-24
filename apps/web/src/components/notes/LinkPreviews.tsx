import { Menu } from '@base-ui/react/menu';
import type { LinkPreview } from '@openkeep/shared';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import languageSvg from '../../assets/icons/language.svg?raw';
import moreSvg from '../../assets/icons/more-vert.svg?raw';
import openInNewSvg from '../../assets/icons/open-in-new-14.svg?raw';
import { Icon } from '../Icon.js';
import { headerButtonClass } from '../IconButton.js';
import { keepMenuItemClass, keepMenuPopupClass } from '../menu-styles.js';
import { textButtonFace } from '../text-button.js';

/** Keep shows three, on every surface, and counts the rest. */
const SHOWN = 3;

const hostOf = (url: string) => (URL.canParse(url) ? new URL(url).hostname : url);
const titleOf = (preview: LinkPreview) => preview.title ?? hostOf(preview.url);

/** The page's picture filling its square, or Keep's globe where there is none. */
function Picture({ preview, className }: { preview: LinkPreview; className: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span
      className={`flex flex-none items-center justify-center overflow-hidden bg-(--k-preview-picture) ${className}`}
    >
      {preview.imageUrl && !broken ? (
        <img
          src={preview.imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        <Icon svg={languageSvg} size={32} className="text-(--k-glyph) opacity-54" />
      )}
    </span>
  );
}

/** The page's title over its address, a line each. */
function Words({
  preview,
  id,
  className,
}: {
  preview: LinkPreview;
  id?: string;
  className: string;
}) {
  return (
    <span id={id} className={`block min-w-0 flex-1 overflow-hidden px-[10px] ${className}`}>
      <span className="block truncate font-display font-medium text-on-surface text-sm leading-5 tracking-[0.25px]">
        {titleOf(preview)}
      </span>
      <span className="block truncate font-sans text-on-surface-variant text-xs leading-4 tracking-[0.3px]">
        {hostOf(preview.url)}
      </span>
    </span>
  );
}

/**
 * The link previews of a card (MATRIX CARD-17, measured on keep.google.com
 * 2026-12-22): 56px rows at its very foot, under the toolbar, or 88px ones in
 * place of the words when the note says nothing else (`alone`). They let the
 * pointer through to the card, which opens the note; the small button in the
 * corner opens the page.
 */
export function CardLinkPreviews({
  previews,
  alone,
  className = '',
}: {
  previews: LinkPreview[];
  alone: boolean;
  className?: string;
}) {
  const { t } = useTranslation('notes');
  const uid = useId();
  if (previews.length === 0) return null;
  const more = previews.length - SHOWN;
  return (
    <div
      data-link-previews=""
      className={`pointer-events-none relative overflow-hidden ${className}`}
    >
      {previews.slice(0, SHOWN).map((preview, i) => (
        <div
          key={preview.url}
          className={`flex bg-(--k-preview-bg) ${
            alone && i === 0 ? '' : 'border-(--k-preview-line) border-t'
          }`}
        >
          <Picture preview={preview} className={alone ? 'h-[88px] w-[88px]' : 'h-14 w-14'} />
          <Words
            preview={preview}
            id={`${uid}-${i}`}
            className={alone ? 'pt-[27px]' : 'max-h-14 pt-[11px]'}
          />
          <a
            href={preview.url}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={t('goToLink')}
            aria-describedby={`${uid}-${i}`}
            data-tooltip={t('goToLink')}
            onClick={(e) => e.stopPropagation()}
            className={`pointer-events-auto h-[26px] w-[26px] ${headerButtonClass}`}
          >
            <Icon svg={openInNewSvg} size={14} />
          </a>
        </div>
      ))}
      {more > 0 && (
        <div className="border-(--k-preview-line) border-t bg-(--k-preview-bg) px-3 py-2 font-medium font-sans text-(--k-menu-text) text-[13px] leading-[15px]">
          {t('morePreviews', { n: more })}
        </div>
      )}
    </div>
  );
}

/** Faint until pointed at or focused, and without a wash (Keep's stylesheet). */
const faintButtonClass = `${textButtonFace} max-w-full truncate px-6 text-(--k-close-text) opacity-65 outline-none hover:opacity-100 focus:opacity-100`;

/**
 * The link previews of the open note and the composer (MATRIX CARD-17): a
 * floating 56px bar each, that opens the page, with "Remove" and "Copy URL"
 * behind its ⋮. Past three, "+ N MORE" shows the rest and "Remove All" takes
 * them all off. Without `onRemove` (offline, in the Trash) they only open.
 */
export function OpenLinkPreviews({
  previews,
  onRemove,
  announce,
  inComposer = false,
}: {
  previews: LinkPreview[];
  onRemove?: (urls: string[]) => void;
  announce: (text: string) => void;
  inComposer?: boolean;
}) {
  const { t } = useTranslation('notes');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  // One menu for every ⋮, so that it outlives the preview it takes away.
  const [menu] = useState(() => Menu.createHandle<string>());
  /** Where the focus goes when a preview leaves with its ⋮: the next one's (Keep). */
  const nextMenuRef = useRef<HTMLElement | null>(null);
  if (previews.length === 0) return null;
  const more = previews.length - SHOWN;
  const shown = expanded ? previews : previews.slice(0, SHOWN);

  /** Keep hands the focus to the first preview it reveals, and says so. */
  const expand = () => {
    setExpanded((was) => !was);
    if (expanded) return;
    announce(t('previewsExpanded', { n: more }));
    requestAnimationFrame(() =>
      rootRef.current?.querySelectorAll<HTMLElement>('[data-preview-link]')[SHOWN]?.focus(),
    );
  };
  const remove = (url: string) => {
    const at = shown.findIndex((preview) => preview.url === url);
    const menus = rootRef.current?.querySelectorAll<HTMLElement>('[data-preview-menu]');
    // One that stays: the row itself only goes once the note has been written.
    nextMenuRef.current = menus?.[at + 1] ?? menus?.[at - 1] ?? null;
    onRemove?.([url]);
  };

  return (
    <div
      ref={rootRef}
      data-link-previews=""
      className={`flex-none ${more <= 0 ? 'pb-[15px]' : inComposer ? '' : 'pb-5'}`}
    >
      {shown.map((preview) => (
        <div
          key={preview.url}
          className="relative mx-[15px] mt-[15px] flex rounded-lg bg-(--k-preview-bg) shadow-[0_1px_2px_0_rgba(0,0,0,0.12),0_1px_1px_0_rgba(0,0,0,0.12),0_1px_4px_0_rgba(0,0,0,0.12)]"
        >
          <a
            href={preview.url}
            target="_blank"
            rel="noreferrer noopener"
            data-preview-link=""
            aria-label={t('linkPreviewName', {
              title: titleOf(preview),
              host: hostOf(preview.url),
            })}
            className="flex min-w-0 flex-1 rounded-lg focus-visible:outline-2 focus-visible:outline-(--primary)"
          >
            <Picture preview={preview} className="h-14 w-14 rounded-l-lg" />
            <Words preview={preview} className="max-h-14 pt-[11px]" />
          </a>
          {onRemove && (
            <Menu.Trigger
              handle={menu}
              payload={preview.url}
              aria-label={t('linkPreviewOptions')}
              data-tooltip={t('linkPreviewOptions')}
              data-preview-menu=""
              className={`mx-2 my-[11px] h-[34px] w-[34px] ${headerButtonClass}`}
            >
              <Icon svg={moreSvg} size={18} />
            </Menu.Trigger>
          )}
        </div>
      ))}
      <Menu.Root
        handle={menu}
        modal={false}
        onOpenChange={(open) => {
          if (open) nextMenuRef.current = null;
        }}
      >
        {({ payload: url }) => (
          <Menu.Portal>
            <Menu.Positioner className="z-50" sideOffset={0} align="start">
              <Menu.Popup
                data-composer-popover={inComposer ? '' : undefined}
                className={keepMenuPopupClass}
                finalFocus={() => nextMenuRef.current ?? true}
              >
                <Menu.Item className={keepMenuItemClass} onClick={() => url && remove(url)}>
                  {t('removePreview')}
                </Menu.Item>
                <Menu.Item
                  className={keepMenuItemClass}
                  onClick={() => url && void navigator.clipboard?.writeText(url)}
                >
                  {t('copyUrl')}
                </Menu.Item>
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        )}
      </Menu.Root>
      {more > 0 && (
        <div className="mt-[15px] flex h-10 items-start">
          <button
            type="button"
            aria-expanded={expanded}
            className={faintButtonClass}
            onClick={expand}
          >
            {expanded ? t('lessPreviews') : t('morePreviews', { n: more })}
          </button>
          {onRemove && (
            <button
              type="button"
              className={faintButtonClass}
              onClick={() => onRemove(previews.map((preview) => preview.url))}
            >
              {t('removeAllPreviews')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
