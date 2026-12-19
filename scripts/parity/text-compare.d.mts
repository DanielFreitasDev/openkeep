/** Types for text-compare.mjs, so TypeScript callers (the web app's tests) can use it. */
export interface CodePointInfo {
  codePoint: string;
  char: string;
  name: string | null;
}

export interface FirstDifference {
  utf16Index: number;
  codePointIndex: number;
  expected: CodePointInfo | null;
  received: CodePointInfo | null;
  context: {
    expected: { before: string; at: string; after: string; escaped: string };
    received: { before: string; at: string; after: string; escaped: string };
  };
}

export function firstDifference(expected: string, received: string): FirstDifference | null;
export function escapeVisible(text: string): string;
