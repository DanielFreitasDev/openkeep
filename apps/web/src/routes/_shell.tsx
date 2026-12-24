import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { z } from 'zod';
import { DrawingScreen } from '../components/drawing/DrawingScreen.js';
import { MarqueeOverlay } from '../components/grid/MarqueeOverlay.js';
import { LiveAnnouncer } from '../components/LiveAnnouncer.js';
import { EditLabelsDialog } from '../components/labels/EditLabelsDialog.js';
import { DeletePrompt } from '../components/notes/DeleteNotesDialog.js';
import { EditorModal } from '../components/notes/EditorModal.js';
import { PendingShareDialog } from '../components/notes/PendingShareDialog.js';
import { PhotoViewer } from '../components/notes/PhotoViewer.js';
import { UnlockDialog } from '../components/notes/UnlockDialog.js';
import { SnackbarHost } from '../components/SnackbarHost.js';
import { AdminDialog } from '../components/shell/AdminDialog.js';
import { ApiTokensDialog } from '../components/shell/ApiTokensDialog.js';
import { EmailToNoteDialog } from '../components/shell/EmailToNoteDialog.js';
import { GoogleDialog } from '../components/shell/GoogleDialog.js';
import { ImportExportDialog } from '../components/shell/ImportExportDialog.js';
import { SecurityDialog } from '../components/shell/SecurityDialog.js';
import { SelectionBar } from '../components/shell/SelectionBar.js';
import { SettingsDialog } from '../components/shell/SettingsDialog.js';
import { ShortcutsDialog } from '../components/shell/ShortcutsDialog.js';
import { Sidebar } from '../components/shell/Sidebar.js';
import { SignedOutDialog } from '../components/shell/SignedOutDialog.js';
import { TopBar } from '../components/shell/TopBar.js';
import { ViewHeading } from '../components/shell/ViewHeading.js';
import { WebhooksDialog } from '../components/shell/WebhooksDialog.js';
import { useAppKeys } from '../hooks/use-app-keys.jsx';
import { useComposeShortcut } from '../hooks/use-compose-shortcut.js';
import { useDraftRestore } from '../hooks/use-draft-restore.js';
import { useFileDrops } from '../hooks/use-file-drop.js';
import { useGoogleReturn } from '../hooks/use-google.js';
import { useGridAutoScroll } from '../hooks/use-grid-auto-scroll.js';
import { useLanguageMirror } from '../hooks/use-language-mirror.js';
import { useKeepCompact } from '../hooks/use-layout.js';
import { useMarqueeSelection } from '../hooks/use-marquee-selection.js';
import { useRevealExpiry } from '../hooks/use-protection.js';
import { usePushRegistration } from '../hooks/use-push.js';
import { useRealtime } from '../hooks/use-realtime.js';
import { useReminderToasts } from '../hooks/use-reminder-toasts.js';
import { useRetireDarkPromo, useRetirePinTip } from '../hooks/use-tip.js';
import { useUnsavedGuard } from '../hooks/use-unsaved-guard.js';
import { useViewChange } from '../hooks/use-view-change.js';
import { showsDrawing } from '../lib/drawing-pages.js';
import { setPhoneLayer, setReflow } from '../lib/layout.js';
import { activateAccount, resolveSession } from '../lib/local-account.js';
import { settingsQuery } from '../lib/queries.js';
import { isDarkEffective, useUiStore } from '../stores/ui.js';

// `?note=<id>` opens the editor modal on ANY shell route (deep-linkable;
// back button closes it). `new` marks a note just created by the mobile FAB:
// the editor discards it on close if it is still untouched. `drawing` opens
// the drawing editor over the note, on the drawing with that id. A new page
// (`blank`) is named before it is on the note, so a reload finds it once it is;
// `photo` puts it over one of the note's images, `after` right behind one of
// its attachments. `viewer` opens one of the note's pictures full screen.
// `compose` is the app-shortcut entry point (manifest `shortcuts`), and so is
// `drawing=new`: it creates a note of that type and hands over to `note`/`new`
// (see `useComposeShortcut`). `record` arms the
// microphone in the editor it opens with (the FAB's "Recording"), and the
// editor drops it from the URL the moment it acts on it — a reload should not
// start recording again.
const shellSearch = z.object({
  note: z.string().uuid().optional(),
  new: z.boolean().optional(),
  drawing: z.union([z.literal('new'), z.string().uuid()]).optional(),
  blank: z.boolean().optional(),
  photo: z.string().uuid().optional(),
  after: z.string().uuid().optional(),
  viewer: z.string().uuid().optional(),
  compose: z.enum(['text', 'list']).optional(),
  record: z.boolean().optional(),
});

export const Route = createFileRoute('/_shell')({
  validateSearch: shellSearch,
  beforeLoad: async ({ context, location }) => {
    // Offline, the session this browser last confirmed stands in (DECISIONS #63).
    const session = await resolveSession(context.queryClient);
    if (!session) {
      throw redirect({ to: '/login', search: { redirect: location.href } });
    }
    // Local data belongs to one account: replay its outbox only once the
    // session says it is the same one (another account wipes and reloads).
    await activateAccount(context.queryClient, session.user.id);
    return { session };
  },
  component: ShellLayout,
});

function ShellLayout() {
  const sidebarOpen = useUiStore((s) => s.sidebarOpen);
  // Below 600px the page starts after the rail whatever the drawer was left
  // at, with 8px either side of the notes (Keep web).
  const compact = useKeepCompact();
  // The phone layout is an OpenKeep extra; without it a narrow window keeps
  // Keep web's squeezed desktop layout (see `md`/`max-md` in app.css). Until
  // settings load, the layer stays as the last session left it (main.tsx).
  const { data: extras } = useQuery({ ...settingsQuery, select: (s) => s.openkeepExtras });
  useEffect(() => {
    if (extras !== undefined) setPhoneLayer(extras);
  }, [extras]);
  // Accessibility: reflow below 440px instead of Keep's sideways-scrolling page.
  const { data: reflow } = useQuery({ ...settingsQuery, select: (s) => s.reflowNarrow });
  useEffect(() => {
    if (reflow !== undefined) setReflow(reflow);
  }, [reflow]);
  const drawing = Route.useSearch({ select: showsDrawing });
  const mainRef = useRef<HTMLElement | null>(null);
  const marquee = useMarqueeSelection(mainRef);
  useGridAutoScroll();
  useFileDrops();
  useRealtime();
  const darkTheme = useUiStore((s) => isDarkEffective(s.theme));
  useRetireDarkPromo(darkTheme);
  useRetirePinTip();
  useReminderToasts();
  usePushRegistration();
  useAppKeys();
  useViewChange();
  useUnsavedGuard();
  useDraftRestore();
  useComposeShortcut();
  useRevealExpiry();
  useGoogleReturn();
  useLanguageMirror();
  return (
    <div className="keep-page min-h-full">
      {/* The drawing editor covers the page: neither Tab nor Enter may reach what is under it. */}
      <div className="contents" inert={drawing}>
        <TopBar />
        <Sidebar />
        <main
          ref={mainRef}
          id="main-content"
          tabIndex={-1}
          // No transition: on Keep the page takes its new place at once while the
          // drawer alone eases to its width (measured frame by frame, 2026-12-19).
          className={`pt-(--topbar-h) outline-none ${
            compact
              ? 'ml-(--rail-w) px-2'
              : sidebarOpen
                ? 'md:ml-(--sidebar-w)'
                : 'md:ml-(--rail-w)'
          }`}
        >
          <ViewHeading />
          <Outlet />
        </main>
        <MarqueeOverlay box={marquee} />
        <EditorModal />
        <PhotoViewer />
        <UnlockDialog />
        <PendingShareDialog />
      </div>
      <DrawingScreen />
      <SettingsDialog />
      <EditLabelsDialog />
      <ShortcutsDialog />
      <ImportExportDialog />
      <ApiTokensDialog />
      <SecurityDialog />
      <WebhooksDialog />
      <EmailToNoteDialog />
      <GoogleDialog />
      <AdminDialog />
      <SelectionBar />
      <DeletePrompt />
      <SnackbarHost />
      <SignedOutDialog />
      <LiveAnnouncer />
    </div>
  );
}
