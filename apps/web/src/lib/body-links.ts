import { findLinks, type TextLink } from '@openkeep/shared';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { type Editor, Extension } from '@tiptap/react';
import type { CardLinks } from './card-html.js';

/** A link in a paragraph of the body; a `marked` one was written as a link. */
export interface BodyLink extends TextLink {
  marked: boolean;
}

/**
 * The links of one paragraph: the ones written as such, and what the words say
 * by themselves (`findLinks`) where they are neither a link already nor code.
 */
export function paragraphLinks(paragraph: PMNode, labels: CardLinks['labels']): BodyLink[] {
  const found: BodyLink[] = [];
  let words = '';
  paragraph.forEach((child, from) => {
    const to = from + child.nodeSize;
    const href = child.marks.find((mark) => mark.type.name === 'link')?.attrs.href as unknown;
    const code = child.marks.some((mark) => mark.type.name === 'code');
    words += child.isText && !code && href === undefined ? child.text : '\n'.repeat(to - from);
    if (typeof href !== 'string') return;
    const last = found.at(-1);
    // One link whose words change format half way is still one link.
    if (last?.to === from && last.target === href) last.to = to;
    else found.push({ from, to, target: href, kind: 'web', marked: true });
  });
  if (!paragraph.type.spec.code) {
    found.push(...findLinks(words, labels).map((link) => ({ ...link, marked: false })));
  }
  return found.sort((a, b) => a.from - b.from);
}

interface LinksState {
  links: CardLinks;
  shown: DecorationSet;
}

const key = new PluginKey<LinksState>('bodyLinks');
const NO_LINKS: CardLinks = { labels: [], labelHref: () => '' };

function decorate(doc: PMNode, links: CardLinks): LinksState {
  const shown: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    for (const link of paragraphLinks(node, links.labels)) {
      if (link.marked) continue;
      const attributes = {
        nodeName: 'a',
        href: link.kind === 'label' ? links.labelHref(link.target) : link.target,
        target: '_blank',
        rel: 'noopener noreferrer nofollow',
      };
      shown.push(Decoration.inline(pos + 1 + link.from, pos + 1 + link.to, attributes));
    }
    return false;
  });
  return { links, shown: DecorationSet.create(doc, shown) };
}

/** How long after the last keystroke the words are read for links again (Keep). */
export const RELINK_MS = 250;

/**
 * Shows the addresses and `#labels` of the body as links, as Keep does. The
 * note keeps the plain words: the links are decorations over them, moved
 * along while somebody types and read again once they stop.
 */
export const BodyLinks = Extension.create({
  name: 'bodyLinks',

  addProseMirrorPlugins() {
    return [
      new Plugin<LinksState>({
        key,
        state: {
          init: (_, { doc }) => decorate(doc, NO_LINKS),
          apply(tr, now) {
            const links = tr.getMeta(key) as CardLinks | undefined;
            if (links) return decorate(tr.doc, links);
            return tr.docChanged ? { ...now, shown: now.shown.map(tr.mapping, tr.doc) } : now;
          },
        },
        props: { decorations: (state) => key.getState(state)?.shown },
        view: () => {
          let timer: number | undefined;
          return {
            update(view, before) {
              if (view.state.doc.eq(before.doc)) return;
              window.clearTimeout(timer);
              timer = window.setTimeout(() => {
                const links = key.getState(view.state)?.links ?? NO_LINKS;
                view.dispatch(view.state.tr.setMeta(key, links).setMeta('addToHistory', false));
              }, RELINK_MS);
            },
            destroy: () => window.clearTimeout(timer),
          };
        },
      }),
    ];
  },
});

/** What the body's `#labels` are, and where they lead. */
export function setBodyLinks(editor: Editor, links: CardLinks): void {
  if (editor.isDestroyed || key.getState(editor.state)?.links === links) return;
  editor.view.dispatch(editor.state.tr.setMeta(key, links).setMeta('addToHistory', false));
}
