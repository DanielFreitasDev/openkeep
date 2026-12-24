import arrowBackSvg from '@material-symbols/svg-700/outlined/arrow_back.svg?raw';
import gridViewSvg from '@material-symbols/svg-700/outlined/grid_view.svg?raw';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouterState, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import keepArrowBackSvg from '../../assets/icons/arrow-back.svg?raw';
import closeSvg from '../../assets/icons/close.svg?raw';
import cloudDoneSvg from '../../assets/icons/cloud-done.svg?raw';
import menuSvg from '../../assets/icons/menu.svg?raw';
import refreshSvg from '../../assets/icons/refresh.svg?raw';
import searchSvg from '../../assets/icons/search.svg?raw';
import syncProblemSvg from '../../assets/icons/sync-problem.svg?raw';
import viewAgendaSvg from '../../assets/icons/view-agenda.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { useKeepCompact } from '../../hooks/use-layout.js';
import { useOutage } from '../../hooks/use-online.js';
import { headerEdgeClass, useScrolled } from '../../hooks/use-scrolled.js';
import { useSearchFilterName } from '../../hooks/use-search-filter-name.js';
import { useHeaderCovered } from '../../hooks/use-selection.js';
import { useToggleView } from '../../hooks/use-toggle-view.js';
import { settingsQuery } from '../../lib/queries.js';
import { focusSearchField, inSearchField, leaveSearchField } from '../../lib/search-field.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { headerButtonClass, IconButton } from '../IconButton.js';
import { KeepSpinner } from '../KeepSpinner.js';
import { AccountMenu } from './AccountMenu.js';
import { SettingsMenu } from './SettingsMenu.js';
import { SortMenu } from './SortMenu.js';
import { headerViewTitle } from './view-heading.js';

/**
 * The disc of the bar's round buttons, 40px wide, in the colour of its icons:
 * 8% under the pointer, 12% with the focus and 16% while pressed, ringed in
 * blue once the keyboard brought the focus (measured on 2026-12-23).
 */
const barDiscClass =
  'rounded-full p-2 outline-(--k-bar-focus) transition-[background-color] duration-300 ease-out group-hover/bar:bg-(--k-bar-hover) group-focus/bar:bg-(--k-bar-focused) group-focus-visible/bar:outline-1 group-active/bar:bg-(--k-bar-pressed)';

export function TopBar() {
  const { t } = useTranslation('shell');
  const covered = useHeaderCovered();
  const scrolled = useScrolled();
  const toggleSidebar = useUiStore((s) => s.toggleSidebar);
  const toggleCompactDrawer = useUiStore((s) => s.toggleCompactDrawer);
  const setDrawerOpen = useUiStore((s) => s.setMobileDrawerOpen);
  const compact = useKeepCompact();
  const navigate = useNavigate();
  const extras = useExtras();
  // Keep takes its Refresh button away while offline (there is nothing to
  // refresh from); List view and Settings keep their places (MATRIX OFF-02).
  const outage = useOutage();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const urlSearch = useSearch({ strict: false }) as {
    q?: string;
    type?: string;
    thing?: string;
    label?: string;
    color?: string;
    collaborator?: string;
  };
  const onSearchRoute = pathname === '/search';
  /** The search screen before anything is asked: Keep hides the view toggle there. */
  const searchIdle =
    onSearchRoute &&
    !urlSearch.q?.trim() &&
    !urlSearch.type &&
    !urlSearch.thing &&
    !urlSearch.label &&
    !urlSearch.color &&
    !urlSearch.collaborator;
  /** Trash and Reminders carry their own order, so the picker stays out of them. */
  const sortable =
    pathname === '/' ||
    pathname === '/archive' ||
    pathname === '/templates' ||
    onSearchRoute ||
    pathname.startsWith('/label/');
  const searchValue = useSearchDraft(onSearchRoute ? (urlSearch.q ?? '') : '');
  // The box is the only place where Keep says which tile is filtering.
  const within = useSearchFilterName(onSearchRoute ? urlSearch : {});
  const placeholder = within ? t('searchWithin', { name: within }) : t('searchPlaceholder');
  /** Archive, Reminders, Trash, a label: Keep names the page where its logo was. */
  const titled = headerViewTitle(pathname);
  const viewTitle = titled === null ? null : 'label' in titled ? titled.label : t(titled.key);
  // A header narrower than 796px folds Keep's search field into an icon: the
  // icon leads to the search page, and there it opens the field over the menu
  // and the logo until the back arrow folds it again.
  const [fieldOpen, setFieldOpen] = useState(false);
  useEffect(() => {
    if (!onSearchRoute) setFieldOpen(false);
  }, [onSearchRoute]);

  // Once the cursor has been in it, Keep's field stays up on its sheet for the
  // whole search, wherever the focus goes, until the search is sent. On any
  // other page it comes down as the cursor leaves it.
  const [raised, setRaised] = useState(false);
  useEffect(() => {
    if (!onSearchRoute && !inSearchField()) setRaised(false);
  }, [onSearchRoute]);

  const setSentSearch = useUiStore((s) => s.setSentSearch);
  const goSearch = (q: string) => {
    searchValue.typed(q);
    setSentSearch(null);
    void navigate({
      to: '/search',
      search: (old: Record<string, unknown>) => ({ ...old, q: q === '' ? undefined : q }),
      replace: onSearchRoute,
    });
  };

  /** A press on the field opens the search page; the focus alone does not (Keep). */
  const openSearch = () => {
    if (!onSearchRoute) goSearch('');
  };

  /** The magnifier puts the cursor in the field, or sends what is in it (Keep). */
  const pressMagnifier = () => {
    if (onSearchRoute && searchValue.value !== '') {
      setRaised(false);
      leaveSearchField();
      return;
    }
    openSearch();
    focusSearchField();
  };

  /**
   * The × takes away what was typed and the tile, and waits for another
   * search; with nothing to take away it goes back to the notes (Keep).
   */
  const clearSearch = () => {
    if (searchIdle && searchValue.value === '') {
      void navigate({ to: '/' });
      return;
    }
    if (searchValue.value !== '') focusSearchField();
    searchValue.clear();
    void navigate({ to: '/search', search: {}, replace: true });
  };

  const onFieldKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      // The field comes down, and the search page hands the focus to the first
      // result as soon as it has one (Keep). It may still be on its way.
      if (onSearchRoute || searchValue.value !== '') {
        setRaised(false);
        setSentSearch(searchValue.value);
      }
    }
    // Esc leaves the search for the notes; the cursor stays in the field (Keep).
    if (e.key === 'Escape' && onSearchRoute) {
      e.preventDefault();
      e.stopPropagation();
      searchValue.clear();
      void navigate({ to: '/' });
    }
  };

  const { data: settings } = useQuery(settingsQuery);

  const viewMode = settings?.viewMode ?? 'grid';
  const toggleView = useToggleView();

  const viewToggleButton = (size?: number, iconSize?: number) => (
    <IconButton
      svg={viewMode === 'grid' ? viewAgendaSvg : gridViewSvg}
      label={viewMode === 'grid' ? t('listView') : t('gridView')}
      size={size}
      iconSize={iconSize}
      bare={size === undefined}
      className={size === undefined ? headerButtonClass : undefined}
      onClick={toggleView}
    />
  );

  return (
    <>
      {/* Desktop: Keep-web bar. Geometry mirrors keep.google.com box for box:
          an 8px inset row of three groups — menu + logo (232px), the search
          field with the three actions, and the account. */}
      {/* While notes are selected the selection bar is over the header, as in Keep. */}
      <header
        // A phone on its side puts the notch on a side: keep the bar's
        // controls clear of it (the insets are 0 everywhere else).
        className={`@container/topbar fixed inset-x-0 top-0 z-30 hidden h-(--topbar-h) bg-surface pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] ${headerEdgeClass(scrolled)} ${
          covered ? '' : 'md:block'
        }`}
      >
        {/* Below 600px Keep tightens the row (56px tall, 4px insets) and lets
            the logo give way, its name ending in an ellipsis. */}
        <div className={`flex h-full justify-between ${compact ? 'py-1 pr-1 pl-2' : 'p-2'}`}>
          <div
            className={`flex items-center ${
              compact ? 'min-w-0 flex-1 pr-[14px]' : 'w-[232px] shrink-0 pr-[25px]'
            } ${fieldOpen ? '@max-[796px]/topbar:hidden' : ''}`}
          >
            <IconButton
              svg={menuSvg}
              label={t('mainMenu')}
              // Bare: the default icon-button colour would otherwise win over
              // Keep's #444746 (#c4c7c5 in the dark).
              bare
              className={`${compact ? 'mr-1' : 'mx-1'} inline-flex flex-none items-center justify-center rounded-full text-(--k-icon) -outline-offset-1 outline-(--k-bar-menu-ring) hover:bg-(--k-hover) focus-visible:bg-(--k-bar-menu-focused) focus-visible:outline-1`}
              onClick={compact ? toggleCompactDrawer : toggleSidebar}
              data-tooltip-kind="bar"
            />
            {/* Keep's banner, as its screen-reader guide reads it (A11Y-05):
                the main menu, then a skip-to-main-content link. Out of sight
                until it holds the focus. Not a fragment link: the address bar
                is the router's (#home, #NOTE/…), so it moves the focus itself. */}
            {/* biome-ignore lint/a11y/useValidAnchor: a link is what Keep's banner offers and what a screen reader lists among links; the fragment belongs to the router, so the click moves the focus instead of the address */}
            <a
              href="#main-content"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('main-content')?.focus();
              }}
              className="sr-only z-40 rounded bg-surface px-3 py-2 font-medium text-primary text-sm shadow-(--elevation-2) focus:not-sr-only focus:absolute focus:top-2 focus:left-16"
            >
              {t('skipToMain')}
            </a>
            {viewTitle !== null ? (
              // Keep's page name: Google Sans 20px, 4px after where the logo
              // starts, a pixel below the bar's centre line on a wide bar
              // (centred on the 56px one below 600px). The page's h1 (ViewHeading) already says it to screen
              // readers, so this copy stays out of the accessibility tree.
              <span
                aria-hidden="true"
                data-view-title=""
                className={`min-w-0 pl-1 font-display text-(--k-wordmark) text-[20px] leading-[48px] tracking-[0.25px] ${compact ? 'truncate' : 'relative top-px whitespace-nowrap'}`}
              >
                {viewTitle}
              </span>
            ) : (
              // The name runs past its 232px group on a wide bar (OpenKeep is a
              // longer word than Keep); squeezed below 600px it gives way.
              <Link
                to="/"
                data-tooltip={t('common:appName')}
                data-tooltip-kind="bar"
                // Keep underlines the name while the link has the focus.
                className={`group/logo flex items-center outline-none ${compact ? 'min-w-0' : 'shrink-0'}`}
              >
                <img
                  src="/keep.png"
                  srcSet="/keep.png 1x, /keep@2x.png 2x"
                  alt=""
                  className="h-10 w-11 flex-none pr-1"
                />
                <span
                  className={`font-display text-(--k-wordmark) text-[22px] leading-[48px] group-focus/logo:underline ${compact ? 'truncate' : 'whitespace-nowrap'}`}
                >
                  {t('common:appName')}
                </span>
              </Link>
            )}
          </div>

          <div
            className={`flex min-w-0 items-center ${compact && !fieldOpen ? 'flex-none' : 'flex-1'}`}
          >
            <search className="min-w-0 flex-1 px-[10px] @max-[796px]/topbar:hidden min-[1024px]:pr-[30px]">
              <div
                className={`relative h-12 max-w-[722px] overflow-hidden rounded-lg border border-transparent transition-[background] duration-100 ease-in ${
                  raised ? 'search-raised' : 'bg-(--k-search-bg)'
                }`}
              >
                <input
                  type="text"
                  value={searchValue.value}
                  placeholder={placeholder}
                  aria-label={t('searchLabel')}
                  data-search-field=""
                  enterKeyHint="search"
                  spellCheck={false}
                  // Keep's field gives 49px back to the clear button once
                  // something is typed (664px → 615px at 1440).
                  className={`ml-14 h-[46px] min-w-0 bg-transparent py-[11px] pr-12 font-display text-(--k-search-text) text-base outline-none placeholder:text-(--k-icon) ${
                    searchValue.value === '' ? 'w-[calc(100%-56px)]' : 'w-[calc(100%-105px)]'
                  }`}
                  onFocus={() => setRaised(true)}
                  onBlur={() => {
                    if (!onSearchRoute) setRaised(false);
                  }}
                  onClick={openSearch}
                  onChange={(e) => goSearch(e.target.value)}
                  onKeyDown={onFieldKey}
                />
                {onSearchRoute && (
                  <button
                    type="button"
                    aria-label={t('clearSearch')}
                    data-tooltip={t('clearSearch')}
                    className="group/bar absolute top-0 right-0 flex h-[46px] w-14 items-center justify-center px-[5px] text-(--k-icon) outline-none"
                    onClick={clearSearch}
                  >
                    <Icon svg={closeSvg} size={40} className={barDiscClass} />
                  </button>
                )}
                {/* Last, as on Keep: from the field, Tab goes to the ×, then here. */}
                <button
                  type="button"
                  aria-label={t('searchLabel')}
                  data-tooltip={t('searchLabel')}
                  data-tooltip-kind="bar"
                  className="group/bar absolute top-0 left-0 flex h-[46px] w-14 items-center justify-center px-[5px] text-(--k-icon) outline-none"
                  onClick={pressMagnifier}
                >
                  <Icon svg={searchSvg} size={40} className={barDiscClass} />
                </button>
              </div>
            </search>

            {fieldOpen ? (
              <NarrowSearchField
                value={searchValue.value}
                placeholder={placeholder}
                onChange={goSearch}
                onKeyDown={onFieldKey}
                onBack={() => setFieldOpen(false)}
                onClear={clearSearch}
              />
            ) : (
              <div className="ml-auto hidden h-12 w-11 flex-none border border-transparent @max-[796px]/topbar:block">
                <button
                  type="button"
                  aria-label={t('searchLabel')}
                  data-tooltip={t('searchLabel')}
                  data-tooltip-kind="bar"
                  className="group/bar flex h-[46px] w-[42px] text-(--k-icon) outline-none"
                  onClick={() => (onSearchRoute ? setFieldOpen(true) : goSearch(''))}
                >
                  <Icon svg={searchSvg} size={40} className={`mx-px my-[3px] ${barDiscClass}`} />
                </button>
              </div>
            )}

            <div className="flex shrink-0">
              {outage !== 'network' && <SyncButton failing={outage === 'server'} />}
              {extras && sortable && <SortMenu />}
              {/* Keep drops the view toggle below 600px, while the narrow
                  field is open, and on the search screen until it has
                  results to show. */}
              {!compact && !searchIdle && (
                <span className={`flex ${fieldOpen ? '@max-[796px]/topbar:hidden' : ''}`}>
                  {viewToggleButton()}
                </span>
              )}
              <SettingsMenu />
            </div>
          </div>

          {/* From 1024px Keep's bar breathes: 30px after the field, 5px before the
              account group. */}
          <div className="flex shrink-0 items-center pr-1 min-[1024px]:pl-[5px]">
            {/* Keep's Google-apps launcher sits here; OpenKeep has no app
                suite, so the slot stays empty and the account keeps its place. */}
            <span aria-hidden className="w-[42px]" />
            <div className="py-1 pr-0.5 pl-1.5">
              <AccountMenu />
            </div>
          </div>
        </div>
      </header>

      {/* Mobile: Keep-Android pill — hamburger, hint, view toggle and avatar in
          one rounded search bar; on /search it becomes the live input. */}
      <header className="fixed inset-x-0 top-0 z-30 flex h-(--topbar-h) items-center bg-surface pt-[env(safe-area-inset-top)] pr-[calc(0.75rem+env(safe-area-inset-right))] pl-[calc(0.75rem+env(safe-area-inset-left))] md:hidden">
        <div className="flex h-12 w-full min-w-0 items-center rounded-full bg-surface-container pr-2 pl-0.5">
          {onSearchRoute ? (
            <>
              <IconButton
                svg={arrowBackSvg}
                label={t('common:back')}
                size={44}
                iconSize={22}
                onClick={() => void navigate({ to: '/' })}
              />
              <input
                type="text"
                value={searchValue.value}
                placeholder={within ? placeholder : t('searchYourNotes')}
                aria-label={t('searchYourNotes')}
                data-search-field=""
                enterKeyHint="search"
                spellCheck={false}
                // biome-ignore lint/a11y/noAutofocus: opening the search screen focuses the query field (Keep app behavior)
                autoFocus
                className="h-full w-full min-w-0 bg-transparent text-[0.95rem] text-on-surface outline-none placeholder:text-on-surface-variant"
                onChange={(e) => goSearch(e.target.value)}
                onKeyDown={onFieldKey}
              />
              {searchValue.value !== '' && (
                <IconButton
                  svg={closeSvg}
                  label={t('clearSearch')}
                  size={40}
                  iconSize={20}
                  onClick={() => goSearch('')}
                />
              )}
            </>
          ) : (
            <>
              <IconButton
                svg={menuSvg}
                label={t('mainMenu')}
                size={44}
                iconSize={22}
                onClick={() => setDrawerOpen(true)}
              />
              <button
                type="button"
                className="h-full min-w-0 flex-1 truncate px-1 text-left text-[0.95rem] text-on-surface-variant outline-none"
                onClick={() => goSearch('')}
              >
                {t('searchYourNotes')}
              </button>
              {extras && sortable && <SortMenu size={44} iconSize={22} />}
              {viewToggleButton(44, 22)}
              <div className="ml-1">
                <AccountMenu />
              </div>
            </>
          )}
        </div>
      </header>
    </>
  );
}

/**
 * The search field Keep opens over a narrow header: raised, from the menu's
 * edge to the actions, with a back arrow that folds it into the icon again.
 */
function NarrowSearchField({
  value,
  placeholder,
  onChange,
  onKeyDown,
  onBack,
  onClear,
}: {
  value: string;
  placeholder: string;
  onChange: (q: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onBack: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation('shell');
  const buttonClass =
    'group/bar absolute top-0 flex h-[46px] w-[52px] px-[5px] text-(--k-search-open-icon) outline-none';
  return (
    <search className="search-raised relative -top-px -ml-px flex h-12 min-w-0 flex-1 rounded-lg border border-transparent @min-[796px]/topbar:hidden">
      <button
        type="button"
        aria-label={t('goBack')}
        data-tooltip={t('goBack')}
        className={`${buttonClass} left-0`}
        onClick={onBack}
      >
        <Icon svg={keepArrowBackSvg} size={40} className={`mx-px my-[3px] ${barDiscClass}`} />
      </button>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={t('searchLabel')}
        data-search-field=""
        enterKeyHint="search"
        spellCheck={false}
        // biome-ignore lint/a11y/noAutofocus: the field opens because it was asked for; typing goes straight in (Keep)
        autoFocus
        className="ml-14 h-[46px] min-w-0 flex-1 bg-transparent py-[11px] pr-[52px] font-display text-(--k-search-open-text) text-base outline-none placeholder:text-(--k-search-open-placeholder)"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        aria-label={t('clearSearch')}
        data-tooltip={t('clearSearch')}
        className={`${buttonClass} right-0`}
        onClick={onClear}
      >
        <Icon svg={closeSvg} size={40} className={`mx-px my-[3px] ${barDiscClass}`} />
      </button>
    </search>
  );
}

/**
 * Keep-web refresh: the arrow becomes a spinner while queries refetch, then a
 * cloud-done check for a beat before settling back to the arrow.
 */
function SyncButton({ failing }: { failing: boolean }) {
  const { t } = useTranslation('shell');
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<'idle' | 'syncing' | 'done'>('idle');
  const timerRef = useRef(0);
  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  // Keep's sequence, measured: the arrow fades out as the spinner comes in
  // (218ms); when the sync lands, the spinner gives way to a cloud with a
  // tick, which holds about 1.3s before the arrow fades back.
  const refresh = () => {
    if (phase !== 'idle') return;
    setPhase('syncing');
    const started = Date.now();
    void queryClient.invalidateQueries().finally(() => {
      // The spinner must be seen even when the refetch is near-instant:
      // Keep's own sync took about 0.9s each time it was measured.
      const wait = Math.max(0, 900 - (Date.now() - started));
      timerRef.current = window.setTimeout(() => {
        setPhase('done');
        timerRef.current = window.setTimeout(() => setPhase('idle'), 1530);
      }, wait);
    });
  };

  const shown = failing ? 'failing' : phase;
  const layer =
    'pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-[218ms] ease-linear';
  return (
    <span className="relative flex flex-none">
      <IconButton
        svg={refreshSvg}
        label={t('refresh')}
        bare
        className={`${headerButtonClass} transition-opacity! duration-[218ms]! ease-linear! ${
          shown === 'idle' ? '' : 'pointer-events-none invisible opacity-0!'
        }`}
        onClick={refresh}
      />
      <span
        aria-hidden="true"
        className={`${layer} text-(--k-sync-spinner) ${shown === 'syncing' ? 'opacity-100' : 'opacity-0'}`}
      >
        {/* Mounted on the click, so its turn starts there, as Keep's does. */}
        {phase !== 'idle' && <KeepSpinner />}
      </span>
      <span
        aria-hidden="true"
        data-sync-cloud
        className={`${layer} text-(--k-header-icon) ${shown === 'done' ? 'opacity-54' : 'opacity-0'}`}
      >
        <Icon svg={cloudDoneSvg} size={24} />
      </span>
      {/* Keep's own picture of a server it can't reach, in the arrow's place. */}
      <span
        aria-hidden="true"
        data-testid="sync-problem"
        className={`${layer} text-(--k-header-icon) ${shown === 'failing' ? 'opacity-54' : 'opacity-0'}`}
      >
        <Icon svg={syncProblemSvg} size={24} />
      </span>
    </span>
  );
}

/**
 * The search box's text. The address is the source of truth, but it catches
 * up a beat after each keystroke (the router commits the navigation and only
 * then renders), so a box fed straight from it drops what is typed in
 * between. The box shows what was typed; an address that is one of those
 * keystrokes arriving late is ignored, and any other change (Clear, Back, a
 * link) replaces the text.
 */
function useSearchDraft(fromUrl: string) {
  const [value, setValue] = useState(fromUrl);
  const pending = useRef<string[]>([]);
  useEffect(() => {
    const at = pending.current.indexOf(fromUrl);
    if (at >= 0) {
      pending.current = pending.current.slice(at + 1);
      return;
    }
    pending.current = [];
    setValue(fromUrl);
  }, [fromUrl]);
  return {
    value,
    typed: (q: string) => {
      pending.current.push(q);
      setValue(q);
    },
    /** For the ways out of a search: nothing typed before is awaited any more. */
    clear: () => {
      pending.current = [];
      setValue('');
    },
  };
}
