import addSvg from '@material-symbols/svg-700/outlined/add.svg?raw';
import fitScreenSvg from '@material-symbols/svg-700/outlined/fit_screen.svg?raw';
import removeSvg from '@material-symbols/svg-700/outlined/remove.svg?raw';
import type { DrawingBackground } from '@openkeep/shared';
import { LIMITS } from '@openkeep/shared';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAttachmentMutations } from '../../hooks/use-attachment-mutations.js';
import { useBoardActions } from '../../hooks/use-board-actions.js';
import { useExtras } from '../../hooks/use-extras.js';
import { useKeyScope } from '../../hooks/use-key-scope.js';
import { useCorpusNote } from '../../hooks/use-notes-corpus.js';
import { useRevealed } from '../../hooks/use-protection.js';
import { useTip } from '../../hooks/use-tip.js';
import { exportDrawing, INK_WIDTHS } from '../../lib/drawing.js';
import {
  type DrawingPage,
  drawingLoad,
  drawingPages,
  isBlank,
  newPage,
  newPageAddress,
  pageAddress,
  pageData,
  pageOrder,
  photoPage,
  rulePage,
  savePage,
  showsDrawing,
  storedPage,
} from '../../lib/drawing-pages.js';
import { ZOOM_STEP } from '../../lib/drawing-view.js';
import { currentNoteId } from '../../lib/keep-history.js';
import { focusNoteCard } from '../../lib/note-focus.js';
import { canEditContent } from '../../lib/note-permissions.js';
import { isUntouched } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { announce, announceInNote } from '../../stores/announcer.js';
import { clearBoardHistory } from '../../stores/board-history.js';
import {
  isInkTool,
  lowerDrawingTip,
  raiseDrawingTip,
  stylusSeen,
  type Tool,
  useDrawingSession,
} from '../../stores/drawing-session.js';
import { type StandingSnack, useSnackbarStore } from '../../stores/snackbar.js';
import { Icon } from '../Icon.js';
import { KeepSpinner } from '../KeepSpinner.js';
import { SnackbarHost } from '../SnackbarHost.js';
import { DrawingPager } from './DrawingPager.js';
import { DrawingPaper, type PaperHandle } from './DrawingPaper.js';
import { DrawingToolbar, type PanelId } from './DrawingToolbar.js';

const EMPTY_BINDINGS: Record<string, (e: KeyboardEvent) => void> = {};
/** How long after a stroke the pager comes back (Keep). */
const PAGER_BACK_MS = 1000;
/** No page is smaller than this, however small the window it is made in. */
const PAGE_SIDE_MIN = 320;

/** Route-driven: up while the address names one of a note's drawings. */
export function DrawingScreen() {
  const search = useSearch({ from: '/_shell' });
  const { note, drawing, blank, photo, after } = search;
  if (!showsDrawing(search) || !note || !drawing) return null;
  return (
    <DrawingEditor
      key={note}
      noteId={note}
      id={drawing}
      blank={blank === true}
      photoId={photo}
      after={after}
      isNewNote={search.new === true}
    />
  );
}

/** A page as the toolbar has to see it: the page itself changes in place. */
const lookOf = (page: DrawingPage) => ({
  page,
  canUndo: page.undo.length > 0,
  canRedo: page.redo.length > 0,
  background: page.background,
  load: drawingLoad(page.strokes),
});

/** A notice of the drawing editor's, up for as long as `up`: in its card, or in the window's corner. */
function useNotice(
  key: string,
  up: boolean,
  { message, actionLabel, inCard }: Pick<StandingSnack, 'message' | 'actionLabel' | 'inCard'>,
  act: () => void,
) {
  const stand = useSnackbarStore((s) => s.stand);
  const onAction = useEffectEvent(act);
  useEffect(() => {
    if (!up) return;
    stand(key, { message, actionLabel, inCard, onAction: () => onAction() });
    return () => stand(key, null);
  }, [stand, key, up, message, actionLabel, inCard]);
}

/**
 * Keep's drawing editor over a note (MATRIX DRAW-01…DRAW-08). One is up from
 * the first drawing opened until the note, or the board, is back: turning to
 * another of the note's drawings changes the address, not the editor.
 */
function DrawingEditor({
  noteId,
  id,
  blank,
  photoId,
  after,
  isNewNote,
}: {
  noteId: string;
  /** The drawing the address names. */
  id: string;
  /** It is a new page, unless the note turns out to have it. */
  blank: boolean;
  /** The photo a new page is over. */
  photoId: string | undefined;
  /** The attachment a new page goes after. */
  after: string | undefined;
  /** The note was made for this drawing. */
  isNewNote: boolean;
}) {
  const { t } = useTranslation('drawing');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const extras = useExtras();
  const board = useBoardActions();
  const { removeWithUndo } = useAttachmentMutations();
  const { note, settled, gone } = useCorpusNote(noteId);
  const revealed = useRevealed();
  const { tool, looks, fullscreen, touch, tips } = useDrawingSession();
  const spaceTip = useTip('drawing-space');
  const show = useSnackbarStore((s) => s.show);
  useKeyScope('editor', EMPTY_BINDINGS);

  const rootRef = useRef<HTMLElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<PaperHandle | null>(null);
  const [opened, setOpened] = useState<ReturnType<typeof lookOf> | null>(null);
  const [saving, setSaving] = useState(false);
  const [panel, setPanel] = useState<PanelId>(null);
  const [selected, setSelected] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [drawing, setDrawing] = useState(false);
  const pagerTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** On the way out: whatever else is asked for comes too late. */
  const leavingRef = useRef(false);
  /** Keep says that the page cannot grow any more once per opening. */
  const toldFullRef = useRef(false);
  /** Whose the note was, for when it is gone. */
  const roleRef = useRef(note?.role);

  const here = opened?.page.id === id ? opened : null;
  const page = here?.page;
  const busy = saving || !here;
  const full = here?.load === 'full';
  // A full page takes no more ink: the eraser stands in until there is room again.
  const inHand: Tool = full && isInkTool(tool) ? 'eraser' : tool;
  const look = isInkTool(inHand) ? looks[inHand] : looks.pen;
  const order = note
    ? pageOrder(note.attachments, page ?? { id, after, photoId: photoId ?? null })
    : [];

  const go = (search: Record<string, unknown>) =>
    void navigate({
      to: '.',
      search: (old: Record<string, unknown>) => ({ ...old, ...search }),
      replace: true,
      resetScroll: false,
    });

  const liveNote = () =>
    queryClient.getQueryData(notesQuery.queryKey)?.find((n) => n.id === noteId);

  /** Back to the note, or past it to the board. */
  const exit = (to: 'note' | 'board') => {
    leavingRef.current = true;
    const live = liveNote();
    if (to === 'board') {
      // The note is closed with it (see `EditorDialog`'s own way out).
      clearBoardHistory();
      useSnackbarStore.getState().clearPassing();
    }
    go({
      ...pageAddress(undefined),
      ...(to === 'board' ? { note: undefined } : {}),
      // A note that got something is there to stay.
      ...(to === 'board' || (live && !isUntouched(live)) ? { new: undefined } : {}),
    });
  };

  /** Safe on the note from here on. False when it could not be made into a picture. */
  const keep = (kept: DrawingPage): Promise<boolean> => {
    setSaving(true);
    return savePage(queryClient, noteId, kept)
      .then(
        () => true,
        () => {
          show({ message: t('common:saveFailed') });
          return false;
        },
      )
      .then((done) => {
        setSaving(false);
        return done;
      });
  };

  /** Keep's Back goes to the note; its Escape closes the note as well. */
  const leave = async (to: 'note' | 'board') => {
    if (leavingRef.current || saving) return;
    if (!page) return exit(to);
    if (!isBlank(page)) {
      if (page.changed && !(await keep(page))) return;
      return exit(to);
    }
    exit(to);
    // Nothing was drawn, and a new page over a photo is not even spoken of.
    if (page.photoId) return;
    if (to === 'note') announceInNote(t('emptyDiscarded'));
    show({ message: t('notes:drawingDeleted') });
  };

  /** Another of the note's drawings, once this one is safe on it. */
  const turn = async (address: ReturnType<typeof newPageAddress | typeof pageAddress>) => {
    if (leavingRef.current || saving || !page) return false;
    if (!(await keep(page)) || leavingRef.current) return false;
    go(address);
    return true;
  };
  const turnBy = async (step: 1 | -1) => {
    // Round at the ends, as on Keep.
    const to = order.at((order.indexOf(id) + step) % order.length);
    if (to && to !== id && (await turn(pageAddress(to)))) {
      announce(t(step === 1 ? 'nextOpened' : 'previousOpened'));
    }
  };
  /** A new page goes right after this one: on the note, that is where its photo is. */
  const addPage = async () => {
    if (!note || !page) return;
    const held = note.attachments.some((a) => a.id === id) ? 0 : 1;
    if (note.attachments.length + held >= LIMITS.attachmentsPerNoteMax) {
      show({ message: t('notes:tooManyAttachments', { max: LIMITS.attachmentsPerNoteMax }) });
      return;
    }
    if (await turn(newPageAddress({ after: page.photoId ?? id }))) announce(t('newOpened'));
  };

  // The deletion's Undo may be used from the board, long after the editor closed.
  const reopenRef = useRef<((id: string) => void) | null>(null);
  useEffect(() => {
    reopenRef.current = (restored) => void turn(pageAddress(restored));
    return () => {
      reopenRef.current = null;
    };
  });

  /** The page before it opens, or the one after the first; past the only one is the note. */
  const removePage = async () => {
    if (leavingRef.current || saving || !page) return;
    const message = t(page.photoId ? 'notes:imageDeleted' : 'notes:drawingDeleted');
    const at = order.indexOf(id);
    const next = order[at - 1] ?? order[at + 1];
    if (isBlank(page)) {
      show({ message });
    } else {
      // What Undo brings back is the page as it is now.
      if (page.changed && !(await keep(page))) return;
      // On Keep a saved drawing over a photo has replaced the photo, so the
      // two go together; the extras keep the photo and give it back.
      const ids = page.photoId && !extras ? [id, page.photoId] : [id];
      removeWithUndo(noteId, ids, message, () => reopenRef.current?.(id));
    }
    if (next) {
      go(pageAddress(next));
      return;
    }
    announceInNote(message);
    exit('note');
  };

  /** The page as it is on the screen, with all the paper it has grown. */
  const exportPage = async () => {
    if (!page) return;
    const data = { ...pageData(page), height: page.height };
    const { blob, ext } = await exportDrawing(data, page.photo);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `drawing.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const setBackground = (background: DrawingBackground) => {
    setPanel(null);
    if (!page || background === page.background) return;
    rulePage(page, background);
    paperRef.current?.repaint();
    setOpened(lookOf(page));
  };

  // Leaving the lasso behind drops what it was holding.
  const pickTool = (to: Tool) => {
    if (to !== 'lasso') paperRef.current?.clearSelection();
    useDrawingSession.setState({ tool: to });
  };

  // --- Opening the page the address names ---

  const turnTo = (to: DrawingPage) => {
    drawingPages.set(to.id, to);
    toldFullRef.current = false;
    setSelected(false);
    setDrawing(false);
    setOpened(lookOf(to));
  };
  const stored = note?.attachments.find((a) => a.id === id);
  const photo = note?.attachments.find((a) => a.id === photoId);
  // The device's copy of the note may predate what the address names.
  const ready =
    note !== undefined && (stored !== undefined || (blank && (!photoId || photo)) || settled);
  const open = useEffectEvent((live: () => boolean) => {
    const seen = drawingPages.get(id);
    if (seen) return turnTo(seen);
    const opens = (found: DrawingPage) => {
      if (live()) turnTo(found);
    };
    const fail = () => {
      if (!live()) return;
      show({ message: t(onlineManager.isOnline() ? 'loadFailed' : 'availableOnline') });
      exit('note');
    };
    if (stored) {
      void storedPage(stored, note?.attachments ?? []).then(opens, fail);
    } else if (!blank || (photoId && !photo)) {
      fail();
    } else if (photo) {
      void photoPage(id, photo).then(opens, fail);
    } else {
      const { clientWidth = 0, clientHeight = 0 } = surfaceRef.current ?? {};
      const size = {
        width: Math.max(PAGE_SIDE_MIN, clientWidth),
        height: Math.max(PAGE_SIDE_MIN, clientHeight),
      };
      // It is ruled like the page it was opened from.
      turnTo(newPage(id, size, { after, background: opened?.background ?? 'none' }));
    }
  });
  // The note went, is not ours to write on, or its words are behind the curtain.
  const barred =
    gone || (note !== undefined && !here && (!canEditContent(note) || (note.locked && !revealed)));
  // Before the paint, so that a new page is simply there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: another drawing is another page to open
  useLayoutEffect(() => {
    if (!ready || barred) return;
    let live = true;
    open(() => live);
    return () => {
      live = false;
    };
  }, [id, ready, barred]);

  useEffect(() => {
    if (note) roleRef.current = note.role;
  }, [note]);
  const turnAway = useEffectEvent(() => {
    exit(gone ? 'board' : 'note');
    if (gone && roleRef.current && roleRef.current !== 'owner') {
      show({ message: t('notes:noteUnshared') });
    }
  });
  useEffect(() => {
    if (barred) turnAway();
  }, [barred]);

  // --- On the way out, whichever way ---

  const saveOnTheWay = useEffectEvent((failed: () => void) => {
    if (page?.changed && !isBlank(page)) savePage(queryClient, noteId, page).catch(failed);
  });
  const onLeft = useEffectEvent(() => {
    // Back in the browser, or a link: what was drawn is kept all the same.
    saveOnTheWay(() => show({ message: t('common:saveFailed') }));
    drawingPages.clear();
    clearTimeout(pagerTimer.current);
    if (currentNoteId() === noteId) return;
    // The note was made for a drawing that never was.
    const live = liveNote();
    if (isNewNote && live && isUntouched(live) && (!page || isBlank(page))) board.unmake([noteId]);
  });
  useEffect(() => {
    clearBoardHistory();
    // A phone may never come back to a page it hid: what was drawn is kept by then.
    const onHide = () => {
      // One that fails is still on the paper, and is saved on the way out.
      if (document.visibilityState === 'hidden') saveOnTheWay(() => undefined);
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      onLeft();
    };
  }, []);

  // The focus is the editor's while it is up, then goes back to where it was.
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      // The open note sees to its own.
      if (currentNoteId() === noteId) return;
      if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) {
        opener.focus();
      } else focusNoteCard(noteId);
    };
  }, [noteId, opener]);

  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    // A panel that is open closes first.
    if (e.defaultPrevented || (e.key === 'Escape' && panel !== null)) return;
    const onControl =
      e.target instanceof Element && e.target.closest('button, [role="menu"]') !== null;
    if (!busy && paperRef.current?.takesKey(e, onControl)) e.preventDefault();
    else if (e.key === 'Escape') {
      e.preventDefault();
      void leave('board');
    }
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // --- Notices ---

  const inCard = !fullscreen;
  // Keep's word about the paper that grows, which a photo's page does not do.
  const growing = page !== undefined && !page.photoId && spaceTip.shown;
  useEffect(() => {
    if (growing) raiseDrawingTip('space');
  }, [growing]);
  useNotice(
    'drawing-space',
    tips.space && growing,
    { message: t('tipMoreSpace'), actionLabel: t('editor:tipGotIt'), inCard },
    () => {
      spaceTip.dismiss();
      lowerDrawingTip('space');
    },
  );
  useNotice(
    'drawing-stylus',
    tips.stylus,
    { message: t('penDetected'), actionLabel: t('editor:tipGotIt'), inCard },
    () => lowerDrawingTip('stylus'),
  );
  useNotice(
    'drawing-size',
    here?.load != null,
    {
      message: t(full ? 'atSizeLimit' : 'nearSizeLimit'),
      actionLabel: t('editor:addDrawing'),
      inCard,
    },
    () => void addPage(),
  );

  return (
    <section
      ref={rootRef}
      aria-label={t('drawing')}
      tabIndex={-1}
      className={`fixed inset-0 z-[70] outline-none ${
        fullscreen ? '' : 'flex items-center justify-center bg-[rgb(229_229_229/0.75)] p-2'
      }`}
    >
      <div
        className={`relative flex flex-col bg-[#fafafa] ${
          fullscreen
            ? 'h-full w-full'
            : 'h-[600px] max-h-full w-[800px] max-w-full overflow-hidden shadow-(--elevation-3)'
        }`}
      >
        <DrawingToolbar
          tool={inHand}
          full={full}
          background={here?.background ?? 'none'}
          canUndo={here?.canUndo ?? false}
          canRedo={here?.canRedo ?? false}
          selected={selected}
          extras={extras}
          panel={panel}
          onPanel={setPanel}
          onBack={() => void leave('note')}
          onTool={pickTool}
          onClear={() => paperRef.current?.clear()}
          onBackground={setBackground}
          onDeleteSelection={() => paperRef.current?.deleteSelection()}
          onWalk={(way) => paperRef.current?.walk(way)}
          onFullscreen={() => {
            paperRef.current?.keepScale();
            useDrawingSession.setState({ fullscreen: !fullscreen });
          }}
          onNew={() => void addPage()}
          onExport={() => void exportPage()}
          onDelete={() => void removePage()}
        />

        <div ref={surfaceRef} className="relative flex-1 overflow-hidden bg-[#fafafa]">
          {page && (
            <DrawingPaper
              key={page.id}
              ref={paperRef}
              page={page}
              tool={inHand}
              ink={{ color: look.color, size: INK_WIDTHS[look.sizeIndex] ?? INK_WIDTHS[1] }}
              extras={extras}
              touchPans={touch === 'pan'}
              locked={busy}
              onChange={({ grew, stopped }) => {
                // The newest there is of it, even if it was drawn on elsewhere meanwhile.
                drawingPages.set(page.id, page);
                setOpened(lookOf(page));
                if (stopped && !toldFullRef.current) announce(t('pageCannotGrow'));
                else if (grew) announce(t('pageGrew'));
                toldFullRef.current ||= stopped;
              }}
              onSelection={setSelected}
              onZoom={setZoom}
              onPress={(down) => {
                clearTimeout(pagerTimer.current);
                if (down) setDrawing(true);
                else pagerTimer.current = setTimeout(() => setDrawing(false), PAGER_BACK_MS);
              }}
              onStylus={stylusSeen}
            />
          )}

          {/* Keep has no zoom controls on the page: pinch and ctrl+wheel stay. */}
          {extras && page && (
            <div className="absolute right-3 bottom-3 flex items-center gap-0.5 rounded-full border border-[#dadce0] bg-white p-1 shadow-(--elevation-2)">
              <ZoomButton
                svg={removeSvg}
                label={t('zoomOut')}
                onClick={() => paperRef.current?.zoomBy(1 / ZOOM_STEP)}
              />
              <span className="w-12 text-center text-[#444746] text-xs tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <ZoomButton
                svg={addSvg}
                label={t('zoomIn')}
                onClick={() => paperRef.current?.zoomBy(ZOOM_STEP)}
              />
              <ZoomButton
                svg={fitScreenSvg}
                label={t('fitToScreen')}
                onClick={() => paperRef.current?.fit()}
              />
            </div>
          )}

          {busy && (
            <div
              role="status"
              className="absolute inset-0 flex animate-[fade-in_100ms_200ms_both] items-center justify-center bg-white/50 text-[#5f6368]"
            >
              <span className="sr-only">{t('common:loading')}</span>
              <KeepSpinner size={32} />
            </div>
          )}
        </div>

        {order.length > 1 && (
          <DrawingPager
            page={order.indexOf(id) + 1}
            total={order.length}
            away={drawing}
            onDelete={() => void removePage()}
            onPrevious={() => void turnBy(-1)}
            onNext={() => void turnBy(1)}
            onNew={() => void addPage()}
          />
        )}
        {inCard && <SnackbarHost inCard />}
      </div>
    </section>
  );
}

function ZoomButton({ svg, label, onClick }: { svg: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-tooltip={label}
      onClick={onClick}
      className="inline-flex h-8 w-8 flex-none items-center justify-center rounded-full text-[#444746] hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-(--primary)"
    >
      <Icon svg={svg} size={18} />
    </button>
  );
}
