import type { FullNote } from '@openkeep/shared';
import { type QueryClient, replaceEqualDeep } from '@tanstack/react-query';

const KEY = ['notes'] as const;

const byId = (list: FullNote[] = []) => new Map(list.map((note) => [note.id, note]));

const same = (a: FullNote | undefined, b: FullNote | undefined) => replaceEqualDeep(a, b) === a;

/** The note a write is about, whatever its variables call it. */
function noteIdOf(variables: unknown): string | undefined {
  if (typeof variables === 'string') return variables;
  const vars = variables as { id?: string; noteId?: string } | null | undefined;
  return vars?.noteId ?? vars?.id;
}

/**
 * The list of all notes takes a while to come, and what happens here meanwhile
 * may be missing from it: the server may have read it before a write it has
 * answered since, or before an edit another device has told us about. Laid over
 * what is on the screen, such a list took typed words back and returned
 * archived notes to the board, until the next one came.
 *
 * Called as the list is asked for; what it returns, once the list is there:
 * every note that changed here since then stays as it is here, and the rest is
 * the list's. `unsure` says that the list knew something of one of those notes
 * that we did not when we asked and do not now.
 */
export function awaitList(
  qc: QueryClient,
): (list: FullNote[]) => { notes: FullNote[]; unsure: boolean } {
  const writes = () => qc.getMutationCache().getAll();
  const before = qc.getQueryData<FullNote[]>(KEY);
  const settled = new Set(writes().filter((m) => m.state.status !== 'pending'));

  return (list) => {
    const now = qc.getQueryData<FullNote[]>(KEY);
    const then = byId(before);
    const here = byId(now);
    const told = byId(list);
    const answered = writes().filter((m) => m.state.status === 'success' && !settled.has(m));

    const changed = new Set<string>();
    for (const id of now === before ? [] : [...then.keys(), ...here.keys()]) {
      if (then.get(id) !== here.get(id)) changed.add(id);
    }
    for (const m of answered) {
      const id = noteIdOf(m.state.variables);
      if (id && (told.has(id) || here.has(id))) changed.add(id);
      if (m.options.mutationKey?.join('/') !== 'notes/emptyTrash') continue;
      const ids = (m.state.variables as { ids?: string[] } | undefined)?.ids;
      for (const { id, trashedAt } of list) {
        if (trashedAt && !here.has(id) && (!ids || ids.includes(id))) changed.add(id);
      }
    }
    if (changed.size === 0) return { notes: list, unsure: false };

    const notes = list.flatMap((note) => {
      if (!changed.has(note.id)) return [note];
      const kept = here.get(note.id);
      return kept ? [kept] : [];
    });
    let unsure = false;
    for (const id of changed) {
      const kept = here.get(id);
      if (!kept) continue;
      if (!told.has(id)) notes.push(kept);
      if (!same(told.get(id), then.get(id)) && !same(told.get(id), kept)) unsure = true;
    }
    return { notes, unsure };
  };
}
