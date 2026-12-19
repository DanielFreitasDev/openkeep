import bookmarkSvg from '@material-symbols/svg-700/outlined/bookmark.svg?raw';
import chevronRightSvg from '@material-symbols/svg-700/outlined/chevron_right.svg?raw';
import noteStackSvg from '@material-symbols/svg-700/outlined/note_stack.svg?raw';
import settingsSvg from '@material-symbols/svg-700/outlined/settings.svg?raw';
import { flattenLabelTree } from '@openkeep/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useRouterState } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import archiveSvg from '../../assets/icons/archive-nav.svg?raw';
import notificationsSvg from '../../assets/icons/bell.svg?raw';
import editSvg from '../../assets/icons/edit.svg?raw';
import labelSvg from '../../assets/icons/label-outline.svg?raw';
import lightbulbSvg from '../../assets/icons/lightbulb.svg?raw';
import deleteSvg from '../../assets/icons/trash-nav.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import { useKeepCompact } from '../../hooks/use-layout.js';
import { useMountTransition } from '../../hooks/use-mount-transition.js';
import { labelsQuery } from '../../lib/labels-api.js';
import { selectHasTemplates } from '../../lib/note-selectors.js';
import { notesQuery } from '../../lib/notes-api.js';
import { settingsQuery } from '../../lib/queries.js';
import { savedSearchTarget } from '../../lib/saved-searches.js';
import { useUiStore } from '../../stores/ui.js';
import { Icon } from '../Icon.js';
import { LabelDot } from '../labels/LabelStyleMenu.js';

/** Where "Open-source licenses" leads: the project's license and its credits. */
const LICENSES_URL = 'https://github.com/DanielFreitasDev/openKeep/blob/main/LICENSE';

interface NavItem {
  to: string;
  svg: string;
  labelKey: string;
  /** Keep names some rows differently in their tooltip and label ("Arquivadas"). */
  tipKey?: string;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', svg: lightbulbSvg, labelKey: 'navNotes' },
  { to: '/reminders', svg: notificationsSvg, labelKey: 'navReminders' },
  { to: '/archive', svg: archiveSvg, labelKey: 'navArchive', tipKey: 'navArchiveTip' },
  { to: '/trash', svg: deleteSvg, labelKey: 'navTrash' },
];

/** Templates earn their row: the shelf appears once there is one on it. */
const TEMPLATES_ITEM: NavItem = { to: '/templates', svg: noteStackSvg, labelKey: 'navTemplates' };

/**
 * Keep sidebar: persistent expanded ↔ icon rail, with Gmail-style hover
 * slide-out (overlay, no content reflow) while collapsed. On mobile it is the
 * Keep-Android drawer instead: full height over the top bar, app header,
 * labels section and a Settings entry (the mobile bar has no gear).
 */
export function Sidebar() {
  const { t } = useTranslation('shell');
  // Below 600px Keep keeps the drawer on its rail whatever it was left at; the
  // main menu then opens it over the page instead of pushing the page aside.
  const compact = useKeepCompact();
  const open = useUiStore((s) => s.sidebarOpen) && !compact;
  const compactOpen = useUiStore((s) => s.compactDrawerOpen) && compact;
  const drawerOpen = useUiStore((s) => s.mobileDrawerOpen);
  const setDrawerOpen = useUiStore((s) => s.setMobileDrawerOpen);
  const setActiveDialog = useUiStore((s) => s.setActiveDialog);
  const { data: labels } = useQuery(labelsQuery);
  const extras = useExtras();
  const { data: settings } = useQuery(settingsQuery);
  const { data: hasTemplates } = useQuery({ ...notesQuery, select: selectHasTemplates });
  // Saved searches are an OpenKeep extra; Keep's drawer has no such shortcuts.
  const savedSearches = extras ? (settings?.savedSearches ?? []) : [];
  // Keep's search screen leaves the drawer on the page you searched from
  // (Notes on a fresh load), so that row stays lit while you search. A saved
  // search that is open lights itself instead.
  const location = useRouterState({
    select: (st) => ({ pathname: st.location.pathname, search: st.location.search }),
  });
  const onSearch = location.pathname === '/search';
  const [lastPage, setLastPage] = useState('/');
  useEffect(() => {
    if (!onSearch) setLastPage(decodeURIComponent(location.pathname));
  }, [onSearch, location.pathname]);
  const savedSearchOpen =
    onSearch &&
    savedSearches.some((saved) => {
      const target = savedSearchTarget(saved);
      const here = location.search as { q?: string; collaborator?: string };
      return (here.q ?? '') === target.q && here.collaborator === target.collaborator;
    });
  /** The row Keep keeps lit on the search screen. */
  const searchedFrom = (path: string) =>
    onSearch && !savedSearchOpen && lastPage === path ? true : undefined;
  const [hovered, setHovered] = useState(false);
  // Keep waits 350ms on the rail before sliding the drawer out, so a pointer
  // passing by on its way elsewhere leaves it alone; leaving closes at once.
  const hoverTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const collapsedLabels = useUiStore((s) => s.collapsedLabels);
  const toggleLabelCollapsed = useUiStore((s) => s.toggleLabelCollapsed);

  const collapsed = useMemo(() => new Set(collapsedLabels), [collapsedLabels]);
  /**
   * The tree, flattened depth-first with the depth each row indents by. Closed
   * folders keep their row and drop their subtree.
   */
  const labelRows = useMemo(
    () =>
      flattenLabelTree(
        // Keep lists labels A to Z; the manual order is an OpenKeep extra
        // (equal positions leave the shared sort to the names).
        extras ? (labels ?? []) : (labels ?? []).map((l) => ({ ...l, position: '' })),
        (l) => !collapsed.has(l.id),
      ),
    [labels, collapsed, extras],
  );

  // The drawer outlives `drawerOpen` by one slide-out (Keep-app motion), so
  // rendering and the expanded layout follow `drawerMounted` — otherwise the
  // labels and section headers would vanish mid-slide.
  const { mounted: drawerMounted, entered: drawerEntered } = useMountTransition(drawerOpen, 210);
  const expanded = open || compactOpen || hovered || drawerMounted;
  const overlay = !open && (hovered || compactOpen);
  // On the rail each disc explains itself in a tooltip; Keep suspends them
  // while the drawer is open for good (the names are on show).
  const railTips = !open && !compactOpen && !drawerMounted;
  const closeDrawer = () => setDrawerOpen(false);

  // The mobile drawer is a modal surface: Esc dismisses it like the scrim tap.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen, setDrawerOpen]);

  /**
   * Keep's rows: 48px tall with a 1px transparent border, the glyph in a 48px
   * box that starts 13px in whatever the state, and the label 20px after it.
   * Expanded they run the full 280px with a 25px pill end; on the rail each
   * is a 48px disc 12px in, so the glyph never moves while the drawer slides.
   * Below 600px everything sits 4px further left (the disc 8px in, the glyph
   * 9px). Phones keep the drawer pills of the mobile layer.
   */
  const itemClass = (isExpanded: boolean) =>
    `group/nav flex h-12 flex-none items-center border border-transparent font-display font-medium text-on-surface text-sm tracking-[0.25px] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--primary) ${
      isExpanded
        ? `max-md:mx-3 max-md:rounded-full max-md:pl-3 md:w-full md:rounded-r-[25px] ${compact ? 'md:pl-2' : 'md:pl-3'}`
        : `${compact ? 'ml-2' : 'ml-3'} w-12 rounded-full`
    } hover:bg-(--k-nav-hover) focus-visible:bg-(--k-nav-hover) data-[selected]:bg-accent-container data-[selected]:hover:bg-accent-container`;

  /** The 24px glyph in Keep's 48×24 box; grey unless its row is the current page. */
  const navIcon = (svg: string) => (
    <span className="flex flex-none px-3 text-(--k-nav-icon) group-aria-[current=page]/nav:text-on-surface group-data-[selected]/nav:text-on-surface">
      <Icon svg={svg} size={24} />
    </span>
  );
  /**
   * The row's name: shown while expanded; on the rail it stays for screen
   * readers, or every disc would be a link with no name.
   */
  const navText = (text: string) => (
    <span className={expanded ? 'ml-5 truncate' : 'sr-only'}>{text}</span>
  );

  return (
    <>
      {drawerMounted && (
        // biome-ignore lint/a11y/noStaticElementInteractions: scrim dismiss is a pointer affordance; Esc handled by the drawer
        // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard users dismiss the drawer with Esc, not the scrim
        <div
          className="motion-scrim fixed inset-0 z-40 bg-(--scrim) md:hidden"
          data-entered={drawerEntered || undefined}
          onClick={closeDrawer}
        />
      )}
      <nav
        aria-label={t('mainMenu')}
        onMouseEnter={() => {
          window.clearTimeout(hoverTimer.current);
          hoverTimer.current = window.setTimeout(() => setHovered(true), 350);
        }}
        onMouseLeave={() => {
          window.clearTimeout(hoverTimer.current);
          setHovered(false);
        }}
        data-entered={drawerEntered || undefined}
        className={`fixed top-0 bottom-0 left-0 z-40 flex flex-col overflow-y-auto overflow-x-hidden bg-surface pt-2 transition-[width,box-shadow] duration-150 ease-[cubic-bezier(0.4,0,0.2,1)] motion-reduce:transition-none max-md:rounded-r-2xl max-md:pt-[calc(0.5rem+env(safe-area-inset-top))] max-md:pb-[env(safe-area-inset-bottom)] max-md:pl-[env(safe-area-inset-left)] md:top-(--topbar-h) md:z-20 ${
          drawerMounted ? 'drawer-panel w-(--sidebar-w) shadow-(--elevation-3)' : 'max-md:hidden'
        } ${expanded ? 'md:w-(--sidebar-w)' : 'md:w-(--rail-w)'} ${overlay ? 'md:shadow-(--k-drawer-raised)' : ''}`}
      >
        <div className="mb-1 flex h-12 items-center gap-2 px-5 md:hidden">
          <img src="/favicon.svg" alt="" className="h-9 w-9 p-1" />
          <span className="text-[20px] leading-none text-on-surface-variant">
            {t('common:appName')}
          </span>
        </div>

        {NAV_ITEMS.slice(0, 2).map((item) => (
          <Link
            key={item.to}
            to={item.to}
            // An open note rides on the address (`?note=`), and Keep keeps the
            // page's pill lit under the editor's wash: match the path alone.
            activeOptions={{ exact: item.to === '/', includeSearch: false }}
            className={itemClass(expanded)}
            data-selected={searchedFrom(item.to)}
            aria-label={item.tipKey ? t(item.tipKey) : undefined}
            data-tooltip={railTips ? t(item.tipKey ?? item.labelKey) : undefined}
            onClick={closeDrawer}
            activeProps={{
              className: 'bg-accent-container hover:bg-accent-container',
              'aria-current': 'page',
            }}
          >
            {navIcon(item.svg)}
            {navText(t(item.labelKey))}
          </Link>
        ))}

        {labels && labels.length > 0 && (
          <div className="mt-2 mb-1 border-(--outline-variant) border-t px-6 pt-3 font-medium text-on-surface-variant text-xs md:hidden">
            {t('labelsSection')}
          </div>
        )}

        {labelRows.map(({ label, depth, path, hasChildren }) => (
          <div key={label.id} className="relative">
            <Link
              to="/label/$"
              params={{ _splat: path }}
              className={itemClass(expanded)}
              data-selected={searchedFrom(`/label/${path}`)}
              data-tooltip={railTips ? label.name : undefined}
              // The whole subtree lives under the parent's URL, so a parent
              // would light up while a child is open. Only the exact path is
              // "the page you are on".
              activeOptions={{ exact: true, includeSearch: false }}
              onClick={closeDrawer}
              activeProps={{
                className: 'bg-accent-container hover:bg-accent-container',
                'aria-current': 'page',
              }}
              // Indent only while expanded: on the icon rail every label is a
              // 12-unit circle in one column, and nesting has nowhere to go.
              style={
                expanded && depth > 0
                  ? { paddingLeft: `${(compact ? 8 : 12) + depth * 20}px` }
                  : undefined
              }
            >
              {/* The label's own mark where the generic tag icon used to be —
                  the emoji when it has one, otherwise its colour. */}
              {extras && (label.emoji || label.color !== 'default') ? (
                <span className="flex h-6 w-6 flex-none items-center justify-center">
                  <LabelDot label={label} size={22} />
                </span>
              ) : (
                navIcon(labelSvg)
              )}
              {navText(label.name)}
            </Link>
            {/* The twisty sits outside the Link: nesting a button inside an
                anchor is invalid, and collapsing must not navigate. */}
            {expanded && hasChildren && (
              <button
                type="button"
                aria-label={
                  collapsed.has(label.id)
                    ? t('labels:expandLabel', { name: label.name })
                    : t('labels:collapseLabel', { name: label.name })
                }
                aria-expanded={!collapsed.has(label.id)}
                className="-translate-y-1/2 absolute top-1/2 right-4 flex h-8 w-8 items-center justify-center rounded-full text-on-surface-variant hover:bg-(--surface-hover) max-md:right-6"
                onClick={() => toggleLabelCollapsed(label.id)}
              >
                <Icon
                  svg={chevronRightSvg}
                  size={18}
                  className={collapsed.has(label.id) ? '' : 'rotate-90'}
                />
              </button>
            )}
          </div>
        ))}

        <button
          type="button"
          onClick={() => {
            closeDrawer();
            setActiveDialog('edit-labels');
          }}
          // `w-full` only while expanded: on the rail it would beat the item's
          // own `w-12` and push the icon off the column the links sit on.
          className={`${expanded ? 'max-md:w-[calc(100%-1.5rem)] md:w-full' : ''} ${itemClass(expanded)}`}
          aria-label={t('editLabelsTip')}
          data-tooltip={railTips ? t('editLabelsTip') : undefined}
        >
          {navIcon(editSvg)}
          {navText(t('editLabels'))}
        </button>

        {savedSearches.length > 0 && (
          <div className="mt-2 mb-1 border-(--outline-variant) border-t px-6 pt-3 font-medium text-on-surface-variant text-xs md:hidden">
            {t('savedSearchesSection')}
          </div>
        )}

        {savedSearches.map((search) => (
          <Link
            key={search.id}
            to="/search"
            search={savedSearchTarget(search)}
            // The query is part of the identity here: two shortcuts differ only
            // by their search, so path-only matching would light them all up.
            activeOptions={{ includeSearch: true }}
            className={itemClass(expanded)}
            data-tooltip={railTips ? search.name : undefined}
            onClick={closeDrawer}
            activeProps={{
              className: 'bg-accent-container hover:bg-accent-container',
              'aria-current': 'page',
            }}
          >
            {navIcon(bookmarkSvg)}
            {navText(search.name)}
          </Link>
        ))}

        {[...(hasTemplates ? [TEMPLATES_ITEM] : []), ...NAV_ITEMS.slice(2)].map((item) => (
          <Link
            key={item.to}
            to={item.to}
            // An open note rides on the address (`?note=`), and Keep keeps the
            // page's pill lit under the editor's wash: match the path alone.
            activeOptions={{ exact: item.to === '/', includeSearch: false }}
            className={itemClass(expanded)}
            data-selected={searchedFrom(item.to)}
            aria-label={item.tipKey ? t(item.tipKey) : undefined}
            data-tooltip={railTips ? t(item.tipKey ?? item.labelKey) : undefined}
            onClick={closeDrawer}
            activeProps={{
              className: 'bg-accent-container hover:bg-accent-container',
              'aria-current': 'page',
            }}
          >
            {navIcon(item.svg)}
            {navText(t(item.labelKey))}
          </Link>
        ))}

        <div className="mt-2 border-(--outline-variant) border-t pt-2 md:hidden">
          <button
            type="button"
            onClick={() => {
              closeDrawer();
              setActiveDialog('settings');
            }}
            className={`w-[calc(100%-1.5rem)] ${itemClass(true)}`}
          >
            <Icon svg={settingsSvg} size={24} />
            <span className="truncate">{t('settings')}</span>
          </button>
        </div>

        {/* Keep's footer link, pinned to the bottom of the expanded drawer. */}
        {expanded && (
          <div className="mt-auto hidden md:block">
            <div className="mt-5 mb-3 pt-1 pb-1.5 pl-6 font-sans text-[15px] leading-[normal]">
              <a
                href={LICENSES_URL}
                target="_blank"
                rel="noreferrer"
                className="whitespace-nowrap px-[5px] py-0.5 font-normal text-(--k-nav-icon) text-[12px] leading-[normal] tracking-normal hover:underline"
              >
                {t('openSourceLicenses')}
              </a>
            </div>
          </div>
        )}
      </nav>
    </>
  );
}
