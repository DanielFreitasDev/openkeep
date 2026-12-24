import { createContext, useContext, useMemo } from 'react';
import { highlightHtml } from '../../lib/search-highlight.js';

/**
 * The words the current screen searched for, offered to every card below it.
 * A context rather than a prop: the cards sit under the grid's virtualization
 * and its drag layer, and only the search screen has words to give — every
 * other screen leaves this empty and the cards render exactly as before.
 */
const NO_WORDS: string[] = [];

const SearchWordsContext = createContext<string[]>(NO_WORDS);

export function SearchHighlightProvider({
  words,
  children,
}: {
  words: string[];
  children: React.ReactNode;
}) {
  return <SearchWordsContext.Provider value={words}>{children}</SearchWordsContext.Provider>;
}

export function useSearchWords(): string[] {
  return useContext(SearchWordsContext);
}

/** A card's html with the searched words marked inside its text. */
export function useHighlightedHtml(html: string): string {
  const words = useSearchWords();
  return useMemo(() => highlightHtml(html, words), [html, words]);
}
