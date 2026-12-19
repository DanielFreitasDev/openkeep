import addSvg from '@material-symbols/svg-700/outlined/add.svg?raw';
import chevronLeftSvg from '@material-symbols/svg-700/outlined/chevron_left.svg?raw';
import chevronRightSvg from '@material-symbols/svg-700/outlined/chevron_right.svg?raw';
import closeSvg from '@material-symbols/svg-700/outlined/close.svg?raw';
import drawSvg from '@material-symbols/svg-700/outlined/draw.svg?raw';
import imageSvg from '@material-symbols/svg-700/outlined/image.svg?raw';
import printSvg from '@material-symbols/svg-700/outlined/print.svg?raw';
import removeSvg from '@material-symbols/svg-700/outlined/remove.svg?raw';
import zoomOutSvg from '@material-symbols/svg-700/outlined/zoom_out.svg?raw';
import type { Attachment } from '@openkeep/shared';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useNotesCorpus } from '../../hooks/use-notes-corpus.js';
import { attachmentFileUrl } from '../../lib/attachments-api.js';
import { canEditContent } from '../../lib/note-permissions.js';
import { selectImageStack } from '../../lib/note-selectors.js';
import { printImage } from '../../lib/print-note.js';
import { Icon } from '../Icon.js';
import { IconButton } from '../IconButton.js';

const EMPTY_BINDINGS: Record<string, (e: KeyboardEvent) => void> = {};

const ZOOM_MIN = 1;
const ZOOM_MAX = 5;
const ZOOM_STEP = 1.25;

/** Route-driven: mounted when `?viewer=<attachmentId>` rides along with `?note`. */
export function PhotoViewer() {
  const search = useSearch({ strict: false }) as { note?: string; viewer?: string };
  if (!search.note || !search.viewer) return null;
  return <Viewer noteId={search.note} attachmentId={search.viewer} />;
}

/**
 * Keep's picture viewer: one image on a dark screen, the rest of the note's
 * pictures an arrow away, with zoom for the ones whose detail matters. The
 * note editor stands down while this is up (see EditorModal), so closing it
 * lands back on the note it came from.
 */
function Viewer({ noteId, attachmentId }: { noteId: string; attachmentId: string }) {
  const { t } = useTranslation('notes');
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
  // surface with no fields of its own should behave.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
        drawing: current.kind === 'drawing' ? current.id : 'new',
        photo: current.kind === 'drawing' ? undefined : current.id,
      }),
      resetScroll: false,
    });

  const barButton = (
    svg: string,
    label: string,
    onClick: () => void,
    disabled = false,
    size = 48,
  ) => (
    <IconButton
      svg={svg}
      label={label}
      size={size}
      iconSize={24}
      disabled={disabled}
      className="text-white hover:bg-white/15 focus-visible:bg-white/15 disabled:opacity-40"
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

  return (
    /* biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes, and it is bound above */
    <div
      role="dialog"
      aria-modal="true"
      // Keep announces the surface, not the note; the title is on screen anyway.
      aria-label={t('viewerShowing')}
      className="fixed inset-0 z-[70] bg-black/[.83]"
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

      <header className="pointer-events-none absolute inset-x-0 top-0 flex h-16 items-center gap-2 pr-2.5 pl-3 text-white">
        <div className="pointer-events-auto">{barButton(closeSvg, t('common:close'), close)}</div>
        <span className="pointer-events-none flex h-5 w-5 flex-none items-center justify-center rounded-[3px] bg-[#e94235] text-white">
          <Icon svg={imageSvg} size={16} label={t('imageIcon')} />
        </span>
        <span className="min-w-0 truncate font-display text-base">
          {note.title || t('photoNote')}
        </span>
        <div className="pointer-events-auto ml-auto flex items-center gap-0.5">
          {barButton(printSvg, t('editor:print'), print)}
          {canEditContent(note) && barButton(drawSvg, t('drawing:editDrawing'), draw)}
        </div>
      </header>

      <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center rounded-full bg-[#0b0b0b] p-0.5">
        {barButton(
          removeSvg,
          t('drawing:zoomOut'),
          () => zoomBy(1 / ZOOM_STEP),
          zoom <= ZOOM_MIN,
          40,
        )}
        {barButton(
          zoomOutSvg,
          t('drawing:fitToScreen'),
          fitToScreen,
          zoom === 1 && pan.x === 0,
          40,
        )}
        {barButton(addSvg, t('drawing:zoomIn'), () => zoomBy(ZOOM_STEP), zoom >= ZOOM_MAX, 40)}
      </div>
    </div>
  );
}
