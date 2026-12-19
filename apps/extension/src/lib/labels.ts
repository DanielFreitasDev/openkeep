import type { Label } from './api';

/** `Work/Clients/ACME` — the path is how OpenKeep names a label (DECISIONS #39). */
export function labelPaths(labels: Label[]): { id: string; path: string }[] {
  const byId = new Map(labels.map((l) => [l.id, l]));
  const pathOf = (label: Label): string => {
    const names: string[] = [];
    const seen = new Set<string>();
    let cur: Label | undefined = label;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      names.unshift(cur.name);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    return names.join('/');
  };
  return labels
    .map((l) => ({ id: l.id, path: pathOf(l) }))
    .sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: 'base' }));
}
