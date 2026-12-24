import deleteSvg from '@material-symbols/svg-700/outlined/delete.svg?raw';
import type { DrawingBackground, DrawingTool } from '@openkeep/shared';
import type { Dispatch, SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import arrowBackSvg from '../../assets/icons/arrow-back.svg?raw';
import fullscreenSvg from '../../assets/icons/fullscreen.svg?raw';
import fullscreenExitSvg from '../../assets/icons/fullscreen-exit.svg?raw';
import gridOnSvg from '../../assets/icons/grid-on.svg?raw';
import inkEraserSvg from '../../assets/icons/ink-eraser.svg?raw';
import inkHighlighterSvg from '../../assets/icons/ink-highlighter.svg?raw';
import inkMarkerSvg from '../../assets/icons/ink-marker.svg?raw';
import inkPenSvg from '../../assets/icons/ink-pen.svg?raw';
import selectSvg from '../../assets/icons/ink-selection.svg?raw';
import redoSvg from '../../assets/icons/redo-classic.svg?raw';
import undoSvg from '../../assets/icons/undo-classic.svg?raw';
import { isInkTool, type Tool, useDrawingSession } from '../../stores/drawing-session.js';
import { Icon } from '../Icon.js';
import {
  BUTTON,
  GridItems,
  InkGlyph,
  MenuGroup,
  MoreMenu,
  PaletteGroup,
  PalettePanel,
  TextMenuItem,
} from './DrawingChrome.js';

export type PanelId = Tool | 'grid' | 'more' | null;

const INK_GLYPHS: Record<DrawingTool, string> = {
  pen: inkPenSvg,
  marker: inkMarkerSvg,
  highlighter: inkHighlighterSvg,
};

/**
 * The bar over the paper: Keep's tools, in Keep's order (see DrawingChrome).
 * Which tool is in hand, and with what ink, is the page load's to remember
 * (`stores/drawing-session.ts`).
 */
export function DrawingToolbar({
  tool,
  full,
  background,
  canUndo,
  canRedo,
  selected,
  extras,
  panel,
  onPanel,
  onBack,
  onTool,
  onClear,
  onBackground,
  onDeleteSelection,
  onWalk,
  onFullscreen,
  onNew,
  onExport,
  onDelete,
}: {
  /** The tool in hand. */
  tool: Tool;
  /** No more ink fits on the page. */
  full: boolean;
  background: DrawingBackground;
  canUndo: boolean;
  canRedo: boolean;
  /** Something on the paper is selected. */
  selected: boolean;
  extras: boolean;
  /** The panel or menu that is open. */
  panel: PanelId;
  onPanel: Dispatch<SetStateAction<PanelId>>;
  onBack: () => void;
  onTool: (tool: Tool) => void;
  onClear: () => void;
  onBackground: (background: DrawingBackground) => void;
  onDeleteSelection: () => void;
  onWalk: (way: 'undo' | 'redo') => void;
  onFullscreen: () => void;
  onNew: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation('drawing');
  const { looks, fullscreen, touch } = useDrawingSession();
  const tip = (label: string) => (extras ? label : undefined);

  const setLook = (look: Partial<(typeof looks)[DrawingTool]>) => {
    if (!isInkTool(tool)) return;
    useDrawingSession.setState({ looks: { ...looks, [tool]: { ...looks[tool], ...look } } });
  };
  /** One panel closes as the next one opens, in either order. */
  const panelChange = (id: PanelId) => (open: boolean) =>
    onPanel((now) => (open ? id : now === id ? null : now));
  /** Opening a tool's panel also picks the tool. */
  const toolPanelChange = (id: Tool) => (open: boolean) => {
    if (open) onTool(id);
    panelChange(id)(open);
  };
  /** The eraser and the selection, pressed again, do nothing. */
  const pick = (id: Tool) => () => {
    onTool(id);
    onPanel(null);
  };

  return (
    // On its side, a phone's notch sits left or right: the insets keep the
    // back arrow and the tools clear of it (0 everywhere else).
    <header className="flex h-[calc(3.5rem+env(safe-area-inset-top))] flex-none items-start border-[#c2c2c2] border-b bg-white pt-[calc(0.5rem+env(safe-area-inset-top))] pr-[calc(0.75rem+env(safe-area-inset-right))] pl-[calc(0.75rem+env(safe-area-inset-left))]">
      <button
        type="button"
        aria-label={t('common:back')}
        data-tooltip={tip(t('common:back'))}
        onClick={onBack}
        className={BUTTON}
      >
        <Icon svg={arrowBackSvg} size={24} />
      </button>

      {/* The tools and the paper picker outgrow a phone; they scroll rather
          than shove undo/redo/⋮ off the end of the bar. */}
      <div className="ml-4 flex min-w-0 items-start gap-4 overflow-x-auto">
        <button
          type="button"
          aria-label={t('lasso')}
          aria-pressed={tool === 'lasso'}
          data-tooltip={tip(t('lasso'))}
          onClick={pick('lasso')}
          className={BUTTON}
        >
          <InkGlyph svg={selectSvg} selected={tool === 'lasso'} />
        </button>

        <MenuGroup
          label={t('eraser')}
          openLabel={t('openEraserOptions')}
          svg={inkEraserSvg}
          tips={extras}
          selected={tool === 'eraser'}
          open={panel === 'eraser'}
          onMain={pick('eraser')}
          onOpenChange={toolPanelChange('eraser')}
        >
          <TextMenuItem onClick={onClear}>{t('clearPage')}</TextMenuItem>
        </MenuGroup>

        {(['pen', 'marker', 'highlighter'] as const).map((id) => (
          <PaletteGroup
            key={id}
            label={t(id)}
            // Keep words each caret on its own, not as one pattern round the tool's name.
            openLabel={t(`openPalette_${id}`)}
            svg={INK_GLYPHS[id]}
            selected={tool === id}
            off={full}
            ink={looks[id].color}
            tips={extras}
            open={panel === id}
            onSelect={() => {
              // The ink tool in hand opens and closes its own panel.
              onPanel((now) => (tool === id && now !== id ? id : null));
              onTool(id);
            }}
            onOpenChange={toolPanelChange(id)}
          >
            <PalettePanel
              color={looks[id].color}
              sizeIndex={looks[id].sizeIndex}
              onColor={(color) => setLook({ color })}
              onSize={(sizeIndex) => setLook({ sizeIndex })}
            />
          </PaletteGroup>
        ))}

        {/* Keep offers the ruling on a photo's page too, drawn over the picture. */}
        <MenuGroup
          label={t('grid')}
          openLabel={t('grid')}
          svg={gridOnSvg}
          tips={extras}
          selected={null}
          open={panel === 'grid'}
          onMain={() => onPanel((now) => (now === 'grid' ? null : 'grid'))}
          onOpenChange={panelChange('grid')}
        >
          <GridItems value={background} onChange={onBackground} />
        </MenuGroup>
      </div>

      <div className="ml-auto flex items-start gap-4 pl-4">
        {/* Keep has no way to drop a selection but the key; this one is ours. */}
        {extras && selected && (
          <button
            type="button"
            aria-label={t('deleteSelection')}
            data-tooltip={t('deleteSelection')}
            onClick={onDeleteSelection}
            className={BUTTON}
          >
            <Icon svg={deleteSvg} size={24} />
          </button>
        )}
        <button
          type="button"
          aria-label={t('editor:undo')}
          data-tooltip={tip(t('editor:undo'))}
          disabled={!canUndo}
          onClick={() => onWalk('undo')}
          className={BUTTON}
        >
          <Icon svg={undoSvg} size={24} />
        </button>
        <button
          type="button"
          aria-label={t('editor:redo')}
          data-tooltip={tip(t('editor:redo'))}
          disabled={!canRedo}
          onClick={() => onWalk('redo')}
          className={BUTTON}
        >
          <Icon svg={redoSvg} size={24} />
        </button>
        <button
          type="button"
          aria-label={t('fullscreen')}
          aria-pressed={fullscreen}
          data-tooltip={tip(t('fullscreen'))}
          onClick={onFullscreen}
          className={BUTTON}
        >
          {/* Keep draws this toggle at 87% (#212121), not at the bar's 54%. */}
          <Icon
            svg={fullscreen ? fullscreenExitSvg : fullscreenSvg}
            size={24}
            className="text-[#212121]"
          />
        </button>
        <MoreMenu
          label={t('more')}
          tips={extras}
          open={panel === 'more'}
          onOpenChange={panelChange('more')}
        >
          <TextMenuItem onClick={onNew}>{t('newDrawing')}</TextMenuItem>
          <TextMenuItem onClick={onExport}>{t('exportAsImage')}</TextMenuItem>
          <TextMenuItem onClick={onDelete}>{t('deleteCurrentDrawing')}</TextMenuItem>
          {/* Only once a stylus has been here: until then a finger draws. */}
          {touch && (
            <TextMenuItem
              onClick={() =>
                useDrawingSession.setState({ touch: touch === 'pan' ? 'draw' : 'pan' })
              }
            >
              {t(touch === 'pan' ? 'drawWithTouch' : 'panWithTouch')}
            </TextMenuItem>
          )}
        </MoreMenu>
      </div>
    </header>
  );
}
