import { Menu } from '@base-ui/react/menu';
import codeSvg from '@material-symbols/svg-700/outlined/code.svg?raw';
import codeBlockSvg from '@material-symbols/svg-700/outlined/data_object.svg?raw';
import bulletListSvg from '@material-symbols/svg-700/outlined/format_list_bulleted.svg?raw';
import orderedListSvg from '@material-symbols/svg-700/outlined/format_list_numbered.svg?raw';
import quoteSvg from '@material-symbols/svg-700/outlined/format_quote.svg?raw';
import ruleSvg from '@material-symbols/svg-700/outlined/horizontal_rule.svg?raw';
import linkSvg from '@material-symbols/svg-700/outlined/link.svg?raw';
import tableSvg from '@material-symbols/svg-700/outlined/table.svg?raw';
import { type Editor, useEditorState } from '@tiptap/react';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import boldSvg from '../../assets/icons/format-bold.svg?raw';
import clearSvg from '../../assets/icons/format-clear.svg?raw';
import h1Svg from '../../assets/icons/format-h1.svg?raw';
import h2Svg from '../../assets/icons/format-h2.svg?raw';
import italicSvg from '../../assets/icons/format-italic.svg?raw';
import normalSvg from '../../assets/icons/format-normal.svg?raw';
import underlinedSvg from '../../assets/icons/format-underlined.svg?raw';
import formatSvg from '../../assets/icons/text-format.svg?raw';
import { useExtras } from '../../hooks/use-extras.js';
import type { Formatting } from '../../hooks/use-formatting.js';
import { applyLink, chainFromCaret } from '../../lib/tiptap.js';
import { Icon } from '../Icon.js';
import { cardButtonClass, IconButton } from '../IconButton.js';
import type { ItemFormatState } from './ChecklistEditor.js';
import type { ItemFormat } from './RichItemField.js';

/** Whether the bar floats (Keep's popup) or runs inline (the phone layer). */
const FloatingContext = createContext(false);

/** Keep's "A": brings up the bar that formats where the caret is, and puts it away. */
export function FormatOptionsButton({ formatting, gap }: { formatting: Formatting; gap: string }) {
  const { t } = useTranslation('editor');
  const { target, open, setOpen } = formatting;
  return (
    <IconButton
      svg={formatSvg}
      label={t('formattingOptions')}
      size={34}
      iconSize={18}
      bare
      className={`${cardButtonClass} ${gap} ${open ? 'bg-(--k-hover-strong) opacity-87' : ''}`}
      disabled={target === null}
      // The caret stays where it is: the bar acts on it.
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        const toolbar = e.currentTarget.closest('[data-note-toolbar]');
        flushSync(() => setOpen(!open));
        // Brought up from the keyboard, the bar takes the focus (Keep).
        if (e.detail === 0) toolbar?.querySelector<HTMLElement>('[role="toolbar"] button')?.focus();
      }}
    />
  );
}

/** One row, which in a narrow window runs over the note's edge (Keep); reflow breaks it in two. */
const floatingBarClass =
  'absolute bottom-full z-10 mb-[6px] w-max rounded-[2px] bg-(--k-format-bg) p-[2px] shadow-(--k-format-shadow) reflow:max-w-[calc(100%-16px)]';

/**
 * Keep's formatting bar: a small raised strip floating over the note, just
 * above its toolbar and lined up with the button that opened it — H1, H2 and
 * Normal, then bold, italic, underline and clear, 34px discs 50px apart.
 * OpenKeep extras widen it to the markdown vocabulary. The phone layer keeps
 * it as a scrolling strip above its bottom bar (`inline`).
 */
export function FormatBar({
  editor,
  inline = false,
  className = '',
}: {
  editor: Editor;
  inline?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('editor');
  // Keep's bar is H1, H2, Normal, bold, italic, underline and clear; the rest
  // is the markdown vocabulary, an OpenKeep extra.
  const extras = useExtras();
  const [linkOpen, setLinkOpen] = useState(false);
  const closeLink = () => {
    setLinkOpen(false);
    // Before the field unmounts and drops the focus on the page.
    editor.view.focus();
  };

  return (
    <FloatingContext.Provider value={!inline}>
      <div
        role="toolbar"
        aria-label={t('formattingOptions')}
        className={
          inline
            ? 'relative border-(--outline-variant) border-t'
            : `${floatingBarClass} ${extras ? 'max-w-[calc(100%-16px)]' : ''} ${className}`
        }
      >
        {linkOpen && <LinkField editor={editor} onClose={closeLink} />}
        <div
          className={`flex items-center ${inline ? 'gap-0.5 overflow-x-auto px-2 py-1' : `gap-y-1 ${extras ? 'flex-wrap' : 'reflow:flex-wrap'}`}`}
        >
          <FormatButton
            label={t('formatH1')}
            active={editor.isActive('heading', { level: 1 })}
            onClick={() => chainFromCaret(editor).toggleHeading({ level: 1 }).run()}
          >
            <Icon svg={h1Svg} size={18} />
          </FormatButton>
          <FormatButton
            label={t('formatH2')}
            active={editor.isActive('heading', { level: 2 })}
            onClick={() => chainFromCaret(editor).toggleHeading({ level: 2 }).run()}
          >
            <Icon svg={h2Svg} size={18} />
          </FormatButton>
          {extras && (
            <FormatButton
              label={t('formatH3')}
              active={editor.isActive('heading', { level: 3 })}
              onClick={() => chainFromCaret(editor).toggleHeading({ level: 3 }).run()}
            >
              H3
            </FormatButton>
          )}
          <FormatButton
            label={t('formatNormal')}
            active={editor.isActive('paragraph')}
            onClick={() => chainFromCaret(editor).setParagraph().run()}
          >
            <Icon svg={normalSvg} size={18} />
          </FormatButton>
          <Divider />
          <FormatButton
            label={t('formatBold')}
            active={editor.isActive('bold')}
            onClick={() => chainFromCaret(editor).toggleBold().run()}
          >
            <Icon svg={boldSvg} size={18} />
          </FormatButton>
          <FormatButton
            label={t('formatItalic')}
            active={editor.isActive('italic')}
            onClick={() => chainFromCaret(editor).toggleItalic().run()}
          >
            <Icon svg={italicSvg} size={18} />
          </FormatButton>
          <FormatButton
            label={t('formatUnderline')}
            active={editor.isActive('underline')}
            onClick={() => chainFromCaret(editor).toggleUnderline().run()}
          >
            <Icon svg={underlinedSvg} size={18} />
          </FormatButton>
          {extras && (
            <FormatButton
              label={t('formatStrike')}
              active={editor.isActive('strike')}
              onClick={() => chainFromCaret(editor).toggleStrike().run()}
            >
              <s>S</s>
            </FormatButton>
          )}
          {extras && (
            <>
              <Divider />
              <FormatButton
                label={t('formatBulletList')}
                active={editor.isActive('bulletList')}
                onClick={() => chainFromCaret(editor).toggleBulletList().run()}
              >
                <Icon svg={bulletListSvg} size={18} />
              </FormatButton>
              <FormatButton
                label={t('formatOrderedList')}
                active={editor.isActive('orderedList')}
                onClick={() => chainFromCaret(editor).toggleOrderedList().run()}
              >
                <Icon svg={orderedListSvg} size={18} />
              </FormatButton>
              <FormatButton
                label={t('formatQuote')}
                active={editor.isActive('blockquote')}
                onClick={() => chainFromCaret(editor).toggleBlockquote().run()}
              >
                <Icon svg={quoteSvg} size={18} />
              </FormatButton>
              <Divider />
              <FormatButton
                label={t('formatCode')}
                active={editor.isActive('code')}
                onClick={() => chainFromCaret(editor).toggleCode().run()}
              >
                <Icon svg={codeSvg} size={18} />
              </FormatButton>
              <FormatButton
                label={t('formatCodeBlock')}
                active={editor.isActive('codeBlock')}
                onClick={() => chainFromCaret(editor).toggleCodeBlock().run()}
              >
                <Icon svg={codeBlockSvg} size={18} />
              </FormatButton>
              <FormatButton
                label={t('formatLink')}
                active={editor.isActive('link')}
                onClick={() => (linkOpen ? closeLink() : setLinkOpen(true))}
              >
                <Icon svg={linkSvg} size={18} />
              </FormatButton>
              <FormatButton
                label={t('formatRule')}
                active={false}
                onClick={() => chainFromCaret(editor).setHorizontalRule().run()}
              >
                <Icon svg={ruleSvg} size={18} />
              </FormatButton>
              <TableControl editor={editor} />
            </>
          )}
          {extras && <Divider />}
          <FormatButton
            label={t('formatClear')}
            active={false}
            onClick={() => chainFromCaret(editor).unsetAllMarks().clearNodes().run()}
          >
            <Icon svg={clearSvg} size={18} />
          </FormatButton>
        </div>
      </div>
    </FloatingContext.Provider>
  );
}

/**
 * Keep's formatting bar over a checklist item (COMP-02): the same H1, H2,
 * Normal, bold, italic, underline and clear as over a text note — Keep offers
 * exactly that set inside list items, extras or not.
 */
export function ItemFormatBar({
  state,
  onFormat,
  inline = false,
  className = '',
}: {
  state: ItemFormatState | null;
  onFormat: (command: ItemFormat) => void;
  inline?: boolean;
  className?: string;
}) {
  const { t } = useTranslation('editor');
  const block = state?.block ?? 'p';
  const button = (command: ItemFormat, label: string, active: boolean, glyph: React.ReactNode) => (
    <FormatButton label={label} active={active} onClick={() => onFormat(command)}>
      {glyph}
    </FormatButton>
  );
  return (
    <FloatingContext.Provider value={!inline}>
      <div
        role="toolbar"
        aria-label={t('formattingOptions')}
        className={
          inline
            ? 'relative border-(--outline-variant) border-t'
            : `${floatingBarClass} ${className}`
        }
      >
        <div
          className={`flex items-center ${inline ? 'gap-0.5 overflow-x-auto px-2 py-1' : 'gap-y-1 reflow:flex-wrap'}`}
        >
          {button('h1', t('formatH1'), block === 'h1', <Icon svg={h1Svg} size={18} />)}
          {button('h2', t('formatH2'), block === 'h2', <Icon svg={h2Svg} size={18} />)}
          {button('p', t('formatNormal'), block === 'p', <Icon svg={normalSvg} size={18} />)}
          <Divider />
          {button('b', t('formatBold'), state?.marks.b ?? false, <Icon svg={boldSvg} size={18} />)}
          {button(
            'i',
            t('formatItalic'),
            state?.marks.i ?? false,
            <Icon svg={italicSvg} size={18} />,
          )}
          {button(
            'u',
            t('formatUnderline'),
            state?.marks.u ?? false,
            <Icon svg={underlinedSvg} size={18} />,
          )}
          {button('clear', t('formatClear'), false, <Icon svg={clearSvg} size={18} />)}
        </div>
      </div>
    </FloatingContext.Provider>
  );
}

/** The url field for the link button; pre-filled when the caret sits on a link. */
function LinkField({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [url, setUrl] = useState<string>(() => editor.getAttributes('link').href ?? '');
  const inputRef = useRef<HTMLInputElement>(null);
  const { t } = useTranslation('editor');

  useEffect(() => inputRef.current?.focus(), []);

  const submit = () => {
    applyLink(editor, url);
    onClose();
  };

  return (
    <div className="-top-12 absolute right-2 left-2 z-10 flex items-center gap-1 rounded bg-surface-container p-1 shadow-(--elevation-3)">
      <input
        ref={inputRef}
        type="url"
        value={url}
        placeholder={t('formatLinkPlaceholder')}
        aria-label={t('formatLink')}
        className="min-w-0 flex-1 bg-transparent px-2 py-1 text-on-surface text-sm outline-none"
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <button
        type="button"
        onClick={submit}
        className="rounded px-2 py-1 text-primary text-sm hover:bg-(--surface-hover)"
      >
        {t('formatLinkApply')}
      </button>
    </div>
  );
}

/** Row and column edits, in the order Docs lists them (Keep has no tables). */
const TABLE_ACTIONS: { key: string; run: (editor: Editor) => void }[] = [
  { key: 'tableRowAbove', run: (e) => chainFromCaret(e).addRowBefore().run() },
  { key: 'tableRowBelow', run: (e) => chainFromCaret(e).addRowAfter().run() },
  { key: 'tableColumnLeft', run: (e) => chainFromCaret(e).addColumnBefore().run() },
  { key: 'tableColumnRight', run: (e) => chainFromCaret(e).addColumnAfter().run() },
  { key: 'tableDeleteRow', run: (e) => chainFromCaret(e).deleteRow().run() },
  { key: 'tableDeleteColumn', run: (e) => chainFromCaret(e).deleteColumn().run() },
  { key: 'tableDelete', run: (e) => chainFromCaret(e).deleteTable().run() },
];

/**
 * One slot in the bar, two controls: outside a table an ordinary button that
 * inserts one, inside a table the menu of row/column edits. A table is the one
 * block here that needs more than a toggle, and a permanent strip of seven
 * grid buttons in a bar that already scrolls sideways on a phone is the wrong
 * trade. Two controls rather than one button that does both, because the
 * insert has to keep the caret: a menu trigger takes focus for itself while it
 * decides whether to open, and the first letters typed into the new cell go
 * with it.
 */
function TableControl({ editor }: { editor: Editor }) {
  const { t } = useTranslation('editor');
  const floating = useContext(FloatingContext);
  const inTable =
    useEditorState({ editor, selector: ({ editor: ed }) => ed.isActive('table') }) ?? false;

  if (!inTable) {
    return (
      <FormatButton
        label={t('formatTable')}
        active={false}
        onClick={() =>
          chainFromCaret(editor).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
        }
      >
        <Icon svg={tableSvg} size={18} />
      </FormatButton>
    );
  }

  return (
    <Menu.Root modal={false}>
      <Menu.Trigger
        aria-label={t('tableOptions')}
        data-tooltip={t('tableOptions')}
        className={formatButtonClass(true, floating)}
      >
        <Icon svg={tableSvg} size={18} />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-50" sideOffset={4} side="top" align="start">
          <Menu.Popup
            // The caret is already back in the cell by the time this closes;
            // handing focus back to the button would take it out again.
            finalFocus={false}
            // The popup is portaled out of the composer, whose click-away
            // handler would otherwise read a menu click as "done editing".
            data-composer-popover
            className="z-50 min-w-52 rounded-lg border border-(--outline-variant) bg-surface py-2 shadow-(--elevation-3)"
          >
            {TABLE_ACTIONS.map((action) => (
              <Menu.Item
                key={action.key}
                className="flex cursor-default select-none items-center py-2.5 pr-4 pl-4 text-on-surface text-sm outline-none data-[highlighted]:bg-(--surface-hover)"
                onClick={() => action.run(editor)}
              >
                {t(action.key)}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function Divider() {
  const floating = useContext(FloatingContext);
  return floating ? (
    // Keep's rule: 1×24px; the buttons' own 8px margins space it.
    <span className="h-6 w-px flex-none border-(--k-format-rule) border-l" />
  ) : (
    <span className="mx-1 h-5 w-px flex-none bg-(--outline-variant)" />
  );
}

/** Keep's floating buttons: 34px discs, 8px apart on either side, glyph at 71% (87% when on). */
const floatingButtonClass = (active: boolean) =>
  `mx-2 flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full border border-transparent text-(--k-format-glyph) outline-none first:ml-0 last:mr-0 hover:bg-(--k-hover-strong) focus-visible:border-(--k-focus-frame) ${
    active ? 'bg-(--k-format-active) [&>*]:opacity-87' : '[&>*]:opacity-71'
  }`;

const inlineButtonClass = (active: boolean) =>
  `flex h-9 min-w-9 flex-none items-center justify-center rounded px-1.5 text-on-surface-variant text-sm hover:bg-(--surface-hover) ${
    active ? 'bg-(--surface-hover) text-on-surface' : ''
  }`;

const formatButtonClass = (active: boolean, floating = false) =>
  floating ? floatingButtonClass(active) : inlineButtonClass(active);

/**
 * One button of the bar. A press leaves the focus, and the selection it acts
 * on, in the text.
 */
function FormatButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const floating = useContext(FloatingContext);
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      data-tooltip={label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={formatButtonClass(active, floating)}
    >
      {children}
    </button>
  );
}
