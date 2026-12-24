import { reminderMoment } from '@openkeep/shared';
import { and, asc, eq, isNotNull, isNull, or } from 'drizzle-orm';
import { union } from 'drizzle-orm/pg-core';
import type { Config } from '../../config.js';
import type { Db } from '../../db/client.js';
import { googleTaskLinks } from '../../db/schema/google.js';
import { noteItems, noteMembers, notes } from '../../db/schema/notes.js';
import { reminders } from '../../db/schema/reminders.js';
import { userSettings } from '../../db/schema/settings.js';
import { AppError } from '../../lib/errors.js';
import { dayIn } from '../../lib/recurrence.js';
import type { GoogleDeps } from './connection.js';
import { googleConfigured, withGoogleToken } from './connection.js';
import { googleFetch, TASKS_API_URL, toGoogleError } from './http.js';

/**
 * Reminders kept in Google Tasks, the way Keep keeps them: one task per
 * reminder in the person's default list ("My Tasks"), titled
 * "<title> - <text>", due on the reminder's day, with a link back to the
 * note. One-way: OpenKeep's reminder stays the source of truth (it is what
 * fires), and the public Tasks API stores only the due DATE — the time lives
 * in OpenKeep alone.
 *
 * The sync is a reconciliation, not a replay: whatever happened to the
 * reminder, the job reads its current state and makes the task match, so a
 * retried or duplicated job lands in the same place.
 */

/** Google Tasks' own ceiling for a title. */
const MAX_TITLE = 1024;
const DEFAULT_LIST = '@default';

/** Enqueue one reconciliation (pg-boss in production; run inline in tests). */
export type EnqueueGoogleTasksSync = (job: { userId: string; noteId: string }) => Promise<void>;

export type GoogleTasksMirror = ReturnType<typeof googleTasksMirror>;

/**
 * Keeps the tasks in step with what the routes do (the job checks the person's
 * switch and grant). Queued, never awaited for its outcome: Google being slow
 * or down must not fail the change, which is OpenKeep's own.
 */
export function googleTasksMirror(
  db: Db,
  config: Config,
  enqueue: EnqueueGoogleTasksSync,
  log: { warn: (details: object, message: string) => void },
) {
  const safely = async (noteId: string, users: () => Promise<string[]>) => {
    if (!googleConfigured(config)) return;
    try {
      for (const userId of await users()) await enqueue({ userId, noteId });
    } catch (err) {
      log.warn({ err, noteId }, 'could not queue the Google Tasks sync');
    }
  };
  return {
    /** One person's reminder changed. */
    reminder: (userId: string, noteId: string) => safely(noteId, async () => [userId]),
    /** The note itself went to the trash or came back, and with it the task of everyone on it. */
    note: (noteId: string) =>
      safely(noteId, async () => {
        const rows = await union(
          db
            .select({ userId: googleTaskLinks.userId })
            .from(googleTaskLinks)
            .where(eq(googleTaskLinks.noteId, noteId)),
          db
            .select({ userId: reminders.userId })
            .from(reminders)
            .where(
              and(
                eq(reminders.noteId, noteId),
                isNull(reminders.completedAt),
                // One that was over before OpenKeep noted when it rang never had a task.
                or(eq(reminders.done, false), isNotNull(reminders.rangAt)),
              ),
            ),
        );
        return rows.map((row) => row.userId);
      }),
  };
}

/** "<title> - <text>", like Keep; either half alone when the other is empty. */
export function taskTitle(title: string, text: string): string {
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  const joined = [flat(title), flat(text)].filter((s) => s !== '').join(' - ');
  return (joined || 'Reminder').slice(0, MAX_TITLE);
}

/** The reminder's calendar day in its own time zone, as the midnight-UTC timestamp Tasks expects. */
export function taskDue(at: Date, timezone: string): string {
  return `${dayIn(at, timezone)}T00:00:00.000Z`;
}

interface ReminderState {
  title: string;
  bodyText: string;
  type: string;
  locked: boolean;
  trashed: boolean;
  remindAt: Date;
  snoozedUntil: Date | null;
  rangAt: Date | null;
  timezone: string;
  done: boolean;
  completedAt: Date | null;
}

async function reminderState(
  db: Db,
  userId: string,
  noteId: string,
): Promise<ReminderState | null> {
  const [row] = await db
    .select({
      title: notes.title,
      bodyText: notes.bodyText,
      type: notes.type,
      trashedAt: notes.trashedAt,
      locked: noteMembers.locked,
      remindAt: reminders.remindAt,
      snoozedUntil: reminders.snoozedUntil,
      rangAt: reminders.rangAt,
      timezone: reminders.timezone,
      done: reminders.done,
      completedAt: reminders.completedAt,
    })
    .from(reminders)
    .innerJoin(notes, eq(notes.id, reminders.noteId))
    .innerJoin(
      noteMembers,
      and(eq(noteMembers.noteId, reminders.noteId), eq(noteMembers.userId, reminders.userId)),
    )
    .where(and(eq(reminders.noteId, noteId), eq(reminders.userId, userId)));
  if (!row) return null;
  return { ...row, trashed: row.trashedAt !== null };
}

async function noteText(db: Db, noteId: string, state: ReminderState): Promise<string> {
  if (state.type !== 'list') return state.bodyText;
  const items = await db
    .select({ text: noteItems.text })
    .from(noteItems)
    .where(eq(noteItems.noteId, noteId))
    .orderBy(asc(noteItems.position), asc(noteItems.id));
  return items
    .map((i) => i.text.trim())
    .filter((t) => t !== '')
    .join(', ');
}

/**
 * Reconciles the Google task for one person's reminder on one note. Errors a
 * retry can fix (network, quota) are thrown for pg-boss to retry; a grant
 * that is gone is not — the person sees "reconnect" in the integration's
 * status instead, and the next change after reconnecting syncs again.
 */
export async function syncReminderTask(
  deps: GoogleDeps,
  userId: string,
  noteId: string,
): Promise<'created' | 'updated' | 'deleted' | 'skipped'> {
  const { db, config } = deps;
  if (!googleConfigured(config)) return 'skipped';
  const [settings] = await db
    .select({ on: userSettings.googleTasksSync })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  if (!settings?.on) return 'skipped';

  const [link] = await db
    .select()
    .from(googleTaskLinks)
    .where(and(eq(googleTaskLinks.noteId, noteId), eq(googleTaskLinks.userId, userId)));
  const state = await reminderState(db, userId, noteId);

  try {
    if (!state || state.trashed) {
      if (!link) return 'skipped';
      const url = `${TASKS_API_URL}/lists/${encodeURIComponent(link.taskListId)}/tasks/${encodeURIComponent(link.taskId)}`;
      const res = await withGoogleToken(deps, userId, 'tasks', (token) =>
        googleFetch(url, { method: 'DELETE', headers: { authorization: `Bearer ${token}` } }),
      );
      // Already gone (deleted in Google Tasks by hand) is what we wanted anyway.
      if (!res.ok && res.status !== 404 && res.status !== 410) {
        throw await toGoogleError(res, 'Google Tasks');
      }
      await db
        .delete(googleTaskLinks)
        .where(and(eq(googleTaskLinks.noteId, noteId), eq(googleTaskLinks.userId, userId)));
      return 'deleted';
    }

    // A protected note keeps its content out of everything but its own
    // unlocked editor — Google Tasks included.
    const title = state.locked
      ? 'Protected note'
      : taskTitle(state.title, await noteText(db, noteId, state));
    const task = {
      title,
      notes: `${config.APP_URL}/?note=${noteId}`,
      due: taskDue(reminderMoment(state), state.timezone),
      // A reminder that has not fired yet is open work, even if its old task was
      // ticked off in Google Tasks. One that has fired may have been ticked off
      // there, and OpenKeep would not know: its task's status is left alone.
      ...(state.completedAt
        ? { status: 'completed' }
        : state.done || state.rangAt
          ? {}
          : { status: 'needsAction' }),
    };
    const headers = (token: string) => ({
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    });

    if (link) {
      const url = `${TASKS_API_URL}/lists/${encodeURIComponent(link.taskListId)}/tasks/${encodeURIComponent(link.taskId)}`;
      const res = await withGoogleToken(deps, userId, 'tasks', (token) =>
        googleFetch(url, { method: 'PATCH', headers: headers(token), body: JSON.stringify(task) }),
      );
      if (res.ok) {
        await db
          .update(googleTaskLinks)
          .set({ syncedAt: new Date() })
          .where(and(eq(googleTaskLinks.noteId, noteId), eq(googleTaskLinks.userId, userId)));
        return 'updated';
      }
      // Deleted on Google's side: make a new one below.
      if (res.status !== 404 && res.status !== 410) throw await toGoogleError(res, 'Google Tasks');
    }

    const res = await withGoogleToken(deps, userId, 'tasks', (token) =>
      googleFetch(`${TASKS_API_URL}/lists/${DEFAULT_LIST}/tasks`, {
        method: 'POST',
        headers: headers(token),
        body: JSON.stringify(task),
      }),
    );
    if (!res.ok) throw await toGoogleError(res, 'Google Tasks');
    const created = (await res.json().catch(() => null)) as { id?: unknown } | null;
    if (typeof created?.id !== 'string') throw new Error('Google Tasks did not return a task id');
    const values = {
      noteId,
      userId,
      taskListId: DEFAULT_LIST,
      taskId: created.id,
      syncedAt: new Date(),
    };
    await db
      .insert(googleTaskLinks)
      .values(values)
      .onConflictDoUpdate({
        target: [googleTaskLinks.noteId, googleTaskLinks.userId],
        set: values,
      });
    return 'created';
  } catch (err) {
    if (err instanceof AppError && err.code === 'google_not_connected') return 'skipped';
    throw err;
  }
}

/**
 * What turning the sync on backfills: every reminder this person has that is
 * still ahead (not a one-shot that already fired), on a note out of the trash.
 */
export async function reminderNoteIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ noteId: reminders.noteId })
    .from(reminders)
    .innerJoin(notes, eq(notes.id, reminders.noteId))
    .where(and(eq(reminders.userId, userId), eq(reminders.done, false), isNull(notes.trashedAt)));
  return rows.map((r) => r.noteId);
}
