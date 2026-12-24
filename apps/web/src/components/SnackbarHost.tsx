import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import closeSvg from '../assets/icons/close-18.svg?raw';
import { useOutage } from '../hooks/use-online.js';
import type { Outage } from '../lib/connection.js';
import { announce } from '../stores/announcer.js';
import {
  BRIEFLY_MS,
  type Snack,
  type StandingSnack,
  useSnackbarStore,
} from '../stores/snackbar.js';
import { Icon } from './Icon.js';
import { KeepSpinner } from './KeepSpinner.js';
import { textButtonFace, whiteWash } from './text-button.js';

/** How long a snackbar takes to come or go on Keep. */
const MOTION_MS = 218;

/** What is on screen: a message, a standing notice, or word that the connection is gone. */
type Shown = { key: string; leaving: boolean } & (
  | { kind: 'passing'; snack: Snack }
  | { kind: 'standing'; notice: StandingSnack }
  | { kind: 'offline'; outage: Outage }
);

/** The same snackbar with the same words: a standing notice changes them in place. */
const same = (a: Shown, b: Shown | undefined) =>
  a.key === b?.key && (a.kind !== 'standing' || (b.kind === 'standing' && a.notice === b.notice));

/**
 * Keep's snackbars, measured on keep.google.com: 30px in from the bottom-left
 * corner (15px below 600px), over everything, dialogs included. One is current at a time; a new
 * one comes in above the one it replaces, 10px apart, while that one leaves.
 * Each fades in as it rises 20px into place, in 218ms, and leaves the same way
 * (2026-12-22). A standing notice stays under them until what it says is no
 * longer true. While the page has no connection, Keep's word on it holds the
 * corner whenever no other snackbar does (MATRIX OFF-01, OFF-13, SNK-01).
 *
 * The drawing editor, afloat as a card, has a host of its own (`inCard`) for
 * the notices that are about the drawing.
 */
export function SnackbarHost({ inCard = false }: { inCard?: boolean }) {
  const { t } = useTranslation('common');
  const current = useSnackbarStore((s) => s.current);
  const notices = useSnackbarStore((s) => s.standing);
  const missing = useOutage();
  const snack = inCard ? null : current;
  const outage = inCard ? null : missing;
  const standing = notices.filter((notice) => Boolean(notice.inCard) === inCard);
  const [stack, setStack] = useState<Shown[]>([]);

  const passing: Shown[] = snack
    ? [{ kind: 'passing', key: `snack-${snack.id}`, snack, leaving: false }]
    : [];
  const holding: Shown[] = standing.map((notice) => ({
    kind: 'standing',
    key: `standing-${notice.key}`,
    notice,
    leaving: false,
  }));
  if (outage && passing.length + holding.length === 0) {
    holding.push({ kind: 'offline', key: `offline-${outage}`, outage, leaving: false });
  }
  const wanted = [...passing, ...holding];
  const up = stack.filter((s) => !s.leaving);
  if (wanted.length !== up.length || !wanted.every((s, i) => same(s, up[i]))) {
    // One that comes back while its last copy is still leaving replaces it.
    const back = new Set(wanted.map((s) => s.key));
    setStack([
      ...passing,
      ...stack.filter((s) => !back.has(s.key)).map((s) => ({ ...s, leaving: true })),
      ...holding,
    ]);
  }

  const leavingKeys = stack
    .filter((s) => s.leaving)
    .map((s) => s.key)
    .join(' ');
  useEffect(() => {
    if (!leavingKeys) return;
    const gone = new Set(leavingKeys.split(' '));
    const timer = setTimeout(
      () => setStack((now) => now.filter((s) => !(s.leaving && gone.has(s.key)))),
      MOTION_MS,
    );
    return () => clearTimeout(timer);
  }, [leavingKeys]);

  // Keep says it once per outage in the page's live region as well.
  useEffect(() => {
    if (outage) announce(t(outage === 'network' ? 'offlineAnnouncement' : 'cannotConnect'));
  }, [outage, t]);

  if (stack.length === 0) return null;
  return (
    <div
      data-snackbars=""
      className={`pointer-events-none flex flex-col gap-[10px] ${
        inCard
          ? 'absolute bottom-[30px] left-[30px] w-[min(calc(100%-60px),452px)]'
          : 'fixed bottom-[max(30px,env(safe-area-inset-bottom))] left-[max(30px,env(safe-area-inset-left))] z-[80] w-[min(calc(100vw-60px),452px)] max-md:bottom-[calc(6rem+env(safe-area-inset-bottom))] compact:bottom-[max(15px,env(safe-area-inset-bottom))] compact:left-[max(15px,env(safe-area-inset-left))] compact:w-[min(calc(100vw-30px),452px)]'
      }`}
    >
      {stack.map((s) =>
        s.kind === 'passing' ? (
          <PassingSnackbar key={s.key} snack={s.snack} leaving={s.leaving} />
        ) : s.kind === 'standing' ? (
          <StandingSnackbar key={s.key} notice={s.notice} leaving={s.leaving} />
        ) : (
          <OfflineSnackbar key={s.key} outage={s.outage} leaving={s.leaving} />
        ),
      )}
    </div>
  );
}

function PassingSnackbar({ snack, leaving }: { snack: Snack; leaving: boolean }) {
  const { t } = useTranslation('common');
  const { dismiss, act, show } = useSnackbarStore.getState();
  return (
    <MessageSnackbar
      message={snack.message}
      actionLabel={snack.actionLabel}
      onAction={
        snack.onAction &&
        (() => {
          act();
          // Keep confirms an undo in a snackbar of its own: "Action undone".
          if (snack.actionLabel === t('undo')) {
            show({ message: t('actionUndone'), durationMs: BRIEFLY_MS });
          }
        })
      }
      onClose={() => dismiss(snack.id)}
      leaving={leaving}
    />
  );
}

function StandingSnackbar({ notice, leaving }: { notice: StandingSnack; leaving: boolean }) {
  const stand = useSnackbarStore((s) => s.stand);
  return (
    <MessageSnackbar
      message={notice.message}
      actionLabel={notice.actionLabel}
      onAction={notice.onAction}
      onClose={notice.closable ? () => stand(notice.key, null) : undefined}
      busy={notice.busy}
      quiet={notice.quiet}
      leaving={leaving}
    />
  );
}

/** The box they share: a #323232 card 452px wide, 3px radius, a short drop shadow, Roboto 14. */
function snackbarClass(leaving: boolean) {
  return `flex rounded-[3px] bg-(--k-snackbar-bg) py-[10px] pr-[10px] pl-[20px] font-sans text-(--k-snackbar-text) text-sm leading-[22.4px] shadow-[2px_2px_2px_0_rgba(0,0,0,0.2)] transition-[opacity,translate] duration-[218ms] ease-in-out starting:translate-y-5 starting:opacity-0 motion-reduce:transition-none ${
    leaving ? 'translate-y-5 opacity-0' : 'pointer-events-auto'
  }`;
}

/** One that is leaving is only paint: no control, nothing for assistive tech. */
const leavingProps = (leaving: boolean) =>
  leaving
    ? ({ inert: true, 'aria-hidden': true, 'data-leaving': '' } as const)
    : ({ 'aria-live': 'polite' } as const);

/**
 * A message and what can be done about it: a Google Sans action in amber and a
 * 26px close button. A single line makes it 64px high with an action, 54 with
 * only the close button and 50 with neither; a longer one wraps.
 */
function MessageSnackbar({
  message,
  actionLabel,
  onAction,
  onClose,
  busy = false,
  quiet = false,
  leaving,
}: {
  message: string;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  busy?: boolean | undefined;
  quiet?: boolean | undefined;
  leaving: boolean;
}) {
  const { t } = useTranslation('common');
  return (
    <output
      className={`${snackbarClass(leaving)} ${actionLabel ? 'min-h-16' : onClose ? 'min-h-[54px]' : ''} items-center`}
      {...leavingProps(leaving)}
      {...(quiet ? { 'aria-live': 'off' } : {})}
    >
      <span className="my-1 ml-1 min-w-0 flex-1 break-words">{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          className={`${onClose ? '' : 'mr-1'} ${textButtonFace} ${whiteWash} ml-[5px] flex-none px-6 text-(--k-snackbar-action) outline-none`}
          // A press leaves the focus in the note: a notice that hangs on it
          // would be gone before the click.
          onMouseDown={(e) => e.preventDefault()}
          onClick={onAction}
        >
          {actionLabel}
        </button>
      )}
      {busy && <KeepSpinner className="flex-none" />}
      {onClose && (
        <button
          type="button"
          // Keep's name for it ("Dismiss"; pt-BR "Dispensar").
          aria-label={t('editor:dismiss')}
          data-tooltip={t('editor:dismiss')}
          className="mr-1 ml-[5px] flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full border border-transparent text-(--k-snackbar-text) outline-none hover:bg-(--k-hover-strong) hover:opacity-87 focus-visible:border-white/60"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
        >
          <Icon svg={closeSvg} size={18} />
        </button>
      )}
    </output>
  );
}

/**
 * Keep's offline notice: "You’re offline. Some functionality may be
 * unavailable." for as long as the connection is gone, with the extras off or
 * on. A 452px box with no action and no close button; Portuguese and Spanish
 * wrap to a second line rather than widening it (2026-12-19). When it is the
 * server that does not answer, Keep offers to load the page again instead.
 */
function OfflineSnackbar({ outage, leaving }: { outage: Outage; leaving: boolean }) {
  const { t } = useTranslation('common');
  if (outage === 'server') {
    return (
      <MessageSnackbar
        message={t('cannotConnect')}
        actionLabel={t('reload')}
        onAction={() => window.location.reload()}
        leaving={leaving}
      />
    );
  }
  return (
    <output
      data-testid="offline-snackbar"
      className={snackbarClass(leaving)}
      {...leavingProps(leaving)}
    >
      <span className="m-1 min-w-0 flex-1">{t('offlineAnnouncement')}</span>
    </output>
  );
}
