import addSvg from '@material-symbols/svg-700/outlined/add.svg?raw';
import chevronLeftSvg from '@material-symbols/svg-700/outlined/chevron_left.svg?raw';
import chevronRightSvg from '@material-symbols/svg-700/outlined/chevron_right.svg?raw';
import closeSvg from '@material-symbols/svg-700/outlined/close.svg?raw';
import inkPenSvg from '@material-symbols/svg-700/outlined/ink_pen.svg?raw';
import landscapeSvg from '@material-symbols/svg-700/outlined/landscape-fill.svg?raw';
import printSvg from '@material-symbols/svg-700/outlined/print-fill.svg?raw';
import removeSvg from '@material-symbols/svg-700/outlined/remove.svg?raw';
import zoomOutSvg from '@material-symbols/svg-700/outlined/zoom_out.svg?raw';
import type { Attachment } from '@openkeep/shared';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useNotesCorpus } from '../../hooks/use-notes-corpus.js';
import { useOfflineLocked } from '../../hooks/use-online.js';
import { attachmentFileUrl } from '../../lib/attachments-api.js';
import { newPageAddress, pageAddress } from '../../lib/drawing-pages.js';
import { canEditContent } from '../../lib/note-permissions.js';
import { selectImageStack } from '../../lib/note-selectors.js';
import { printImage } from '../../lib/print-note.js';
import { Icon } from '../Icon.js';
import { IconButton } from '../IconButton.js';

const EMPTY_BINDINGS: Record<string, (e: KeyboardEvent) => void> = {};

const ZOOM_MIN = 1;
const ZOOM_MAX = 5;
const ZOOM_STEP = 1.25;

/**
 * The control that opened the viewer. Keep hands the focus back to the
 * picture when the viewer closes; the note under the veil is inert until then.
 */
let opener: HTMLElement | null = null;
export function rememberViewerOpener(element: HTMLElement | null) {
  opener = element;
}

/** Keep's chrome over the veil: light glyphs at 87%, dimmed to 47% when they cannot act. */
const GLYPH = 'text-[rgb(227_227_227/0.87)] disabled:text-[rgb(227_227_227/0.47)]';

/** Route-driven: mounted when `?viewer=<attachmentId>` rides along with `?note`. */
export function PhotoViewer() {
  const search = useSearch({ strict: false }) as { note?: string; viewer?: string };
  if (!search.note || !search.viewer) return null;
  return <Viewer noteId={search.note} attachmentId={search.viewer} />;
}

/**
 * Keep's picture viewer: one image on a dark veil, the rest of the note's
 * pictures an arrow away, with zoom for the ones whose detail matters. The note
 * editor stays painted under the veil, inert (see EditorModal), so closing it
 * lands back on the note it came from, with the focus on the picture.
 */
function Viewer({ noteId, attachmentId }: { noteId: string; attachmentId: string }) {
  const { t } = useTranslation('notes');
  const offlineLocked = useOfflineLocked();
  const navigate = useNavigate();
  const { notes, settled } = useNotesCorpus();
  const note = notes?.find((n) => n.id === noteId);
  const images = note ? selectImageStack(note.attachments) : [];
  const index = images.findIndex((a) => a.id === attachmentId);
  const current = images[index];
  useKeyScope('editor', EMPTY_BINDINGS);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // The focus starts on the viewer itself and goes back to the picture that
  // opened it, once the note under the veil takes it again.
  useEffect(() => {
    rootRef.current?.focus();
    return () => {
      // Read, not cleared: a development double mount runs this cleanup once
      // while the opener is still inert, and the real close must find it.
      const back = opener;
      requestAnimationFrame(() => {
        if (back?.isConnected && !back.closest('[inert]')) back.focus();
      });
    };
  }, []);

  const close = () =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, viewer: undefined }),
      resetScroll: false,
    });

  /**
   * The picture just went away (deleted here or by a collaborator) — or never
   * existed. Only once the server has answered: a link to a picture added on
   * another device points past the device's copy the board boots from.
   */
  useEffect(() => {
    if (settled && !current) close();
  });

  // A different picture starts fresh, not at the last one's magnification.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the id IS the trigger
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [attachmentId]);

  const show = (att: Attachment | undefined) => {
    if (!att) return;
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, viewer: att.id }),
      resetScroll: false,
    });
  };
  // Keep's arrows stop at the first and last picture instead of wrapping round.
  const step = (delta: number) => show(images[index + delta]);

  const zoomBy = (factor: number) =>
    setZoom((z) => {
      const next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * factor));
      if (next === ZOOM_MIN) setPan({ x: 0, y: 0 });
      return next;
    });
  const fitToScreen = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Keys reach the viewer wherever the focus sits, the way a full-screen
  // surface with no fields of its own should behave; Tab goes round its own
  // controls only, the page under the veil being out of reach.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        const root = rootRef.current;
        const stops = root ? [...root.querySelectorAll<HTMLElement>('button:not(:disabled)')] : [];
        const first = stops[0];
        const last = stops[stops.length - 1];
        if (!root || !first || !last) return;
        const at = document.activeElement;
        if (e.shiftKey && (at === first || at === root || !root.contains(at))) last.focus();
        else if (!e.shiftKey && (at === last || !root.contains(at))) first.focus();
        else return;
        e.preventDefault();
        return;
      }
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === '+' || e.key === '=') zoomBy(ZOOM_STEP);
      else if (e.key === '-') zoomBy(1 / ZOOM_STEP);
      else if (e.key === '0') fitToScreen();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  });

  if (!note || !current) return null;

  /** The picture alone on a sheet — Keep prints the photograph, not the note. */
  const print = () =>
    void printImage(
      attachmentFileUrl(current.id, current.updatedAt),
      note.title || t('editor:notePlaceholder'),
    );

  /** Ink over this picture — the same door the note's own overlay opens. */
  const draw = () =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({
        ...old,
        viewer: undefined,
        ...(current.kind === 'drawing'
          ? pageAddress(current.id)
          : newPageAddress({ photo: current.id })),
      }),
      resetScroll: false,
    });

  /** Keep's bar and zoom buttons: 40px, a light glyph, a faint disc under the pointer. */
  const barButton = (svg: string, label: string, onClick: () => void, disabled = false) => (
    <IconButton
      svg={svg}
      label={label}
      size={40}
      iconSize={24}
      disabled={disabled}
      bare
      className={`inline-flex flex-none items-center justify-center rounded-full hover:bg-[rgb(227_227_227/0.12)] focus-visible:bg-[rgb(227_227_227/0.12)] focus-visible:outline-2 focus-visible:outline-white disabled:hover:bg-transparent ${GLYPH}`}
      onClick={onClick}
    />
  );
  /** The round arrows at the sides: dark discs that stay legible over a bright picture. */
  const arrow = (svg: string, label: string, side: 'left' | 'right', delta: number) => (
    <IconButton
      svg={svg}
      label={label}
      size={40}
      iconSize={24}
      className={`absolute top-1/2 ${side === 'left' ? 'left-5' : 'right-5'} -translate-y-1/2 bg-[#101011] text-white hover:bg-black focus-visible:bg-black`}
      onClick={() => step(delta)}
    />
  );

  const title = note.title || t('photoNote');

  return (
    /* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes, and it is bound above */
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      // Keep announces the surface, not the note; the title is on screen anyway.
      // Keep's viewer speaks English in every language, and so does this one.
      aria-label={t('viewerShowing')}
      tabIndex={-1}
      // Keep's veil: #1e1f20 at 92%, with the note it came from still under it.
      className="fixed inset-0 z-[70] bg-[rgb(30_31_32/0.92)] outline-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onWheel={(e) => zoomBy(e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP)}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: same surround, same way out */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes, and it is bound above */}
      <div
        className="absolute inset-0 flex items-center justify-center overflow-hidden px-2 py-16"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        {/* The picture is the thing being looked at — drag pans it, double-click zooms; every command has a button too. */}
        <img
          src={attachmentFileUrl(current.id, current.updatedAt)}
          alt={t(current.kind === 'drawing' ? 'drawingAlt' : 'imageAlt', {
            count: images.length,
            index: index + 1,
          })}
          draggable={false}
          className={`max-h-full max-w-full select-none object-contain ${
            zoom > 1 ? 'cursor-grab' : ''
          }`}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transition: dragRef.current ? undefined : 'transform 120ms ease-out',
          }}
          onDoubleClick={() => (zoom > 1 ? fitToScreen() : zoomBy(2))}
          onPointerDown={(e) => {
            if (zoom === 1) return;
            dragRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = dragRef.current;
            if (!d) return;
            setPan({ x: d.panX + (e.clientX - d.x), y: d.panY + (e.clientY - d.y) });
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
        />
      </div>

      {index > 0 && arrow(chevronLeftSvg, t('previousImage'), 'left', -1)}
      {index < images.length - 1 && arrow(chevronRightSvg, t('nextImage'), 'right', 1)}

      {/* Keep's bar, measured at 1440×900: × at (16,12), the picture glyph at
          (67,23), the title at x=96, Print and the pen 8px apart, 16px in. */}
      <header className="pointer-events-none absolute inset-x-0 top-0 h-16">
        <div className="pointer-events-auto absolute top-3 left-4">
          {barButton(closeSvg, t('viewerClose'), close)}
        </div>
        {/* Keep's picture glyph: white hills on a red tile. */}
        <span className="absolute top-[23px] left-[67px] flex h-[18px] w-[18px] items-end justify-center rounded-[2px] bg-[#fc413d] text-white">
          <Icon svg={landscapeSvg} size={14} label={t('imageIcon')} />
        </span>
        <span className="absolute top-5 right-28 left-24 truncate font-display font-medium text-[rgb(196_199_197)] text-base leading-6">
          {title}
        </span>
        <div className="pointer-events-auto absolute top-3 right-4 flex items-center gap-2">
          {barButton(printSvg, t('viewerPrint'), print)}
          {/* Offline Keep takes the pen away; Print stays (MATRIX OFF-08). */}
          {canEditContent(note) &&
            !offlineLocked &&
            barButton(inkPenSvg, t('viewerEditDrawing'), draw)}
        </div>
      </header>

      {/* Keep's zoom pill: 124×44, 16px above the bottom edge. */}
      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center rounded-full bg-[#0b0b0b] p-0.5">
        {barButton(removeSvg, t('viewerZoomOut'), () => zoomBy(1 / ZOOM_STEP), zoom <= ZOOM_MIN)}
        {barButton(zoomOutSvg, t('resetZoom'), fitToScreen, zoom === 1 && pan.x === 0)}
        {barButton(addSvg, t('viewerZoomIn'), () => zoomBy(ZOOM_STEP), zoom >= ZOOM_MAX)}
      </div>
    </div>
  );
}
