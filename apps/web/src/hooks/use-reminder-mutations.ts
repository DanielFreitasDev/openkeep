import type { FullNote, SetReminder } from '@openkeep/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { mergeNote } from '../lib/note-selectors.js';
import { notesQuery } from '../lib/notes-api.js';
import { completed } from '../lib/reminder-state.js';
import {
  completeReminderApi,
  deleteReminderApi,
  dismissReminderApi,
  setReminderApi,
} from '../lib/reminders-api.js';

export function useReminderMutations() {
  const queryClient = useQueryClient();

  const setNoteReminder = (noteId: string, reminder: FullNote['reminder']) =>
    queryClient.setQueryData(notesQuery.queryKey, (old) => mergeNote(old, noteId, { reminder }));

  // A change the server did not take is not left on the screen.
  const onError = () => void queryClient.invalidateQueries({ queryKey: notesQuery.queryKey });

  const set = useMutation({
    mutationFn: ({ noteId, body }: { noteId: string; body: SetReminder }) =>
      setReminderApi(noteId, body),
    onMutate: ({ noteId, body }) =>
      setNoteReminder(noteId, {
        remindAt: body.remindAt,
        allDay: body.allDay ?? false,
        rrule: body.rrule ?? null,
        timezone: body.timezone,
        snoozedUntil: null,
        rangAt: null,
        done: false,
        completedAt: null,
      }),
    onSuccess: (reminder, { noteId }) => setNoteReminder(noteId, reminder),
    onError,
  });

  /** Keep's ✓: a repeating reminder goes on to its next time, any other is over. */
  const complete = useMutation({
    mutationFn: (noteId: string) => completeReminderApi(noteId),
    onMutate: (noteId) => {
      const note = queryClient.getQueryData(notesQuery.queryKey)?.find((n) => n.id === noteId);
      const next = note?.reminder && completed(note.reminder, new Date());
      if (next) setNoteReminder(noteId, next);
    },
    onSuccess: (reminder, noteId) => setNoteReminder(noteId, reminder),
    onError,
  });

  const remove = useMutation({
    mutationFn: (noteId: string) => deleteReminderApi(noteId),
    onMutate: (noteId) => setNoteReminder(noteId, null),
    onError,
  });

  /** Off the note, and left in Google Tasks: once the server has done it, for what comes next. */
  const letGo = useMutation({
    mutationFn: (noteId: string) => deleteReminderApi(noteId, { keepTask: true }),
    onSuccess: (_, noteId) => setNoteReminder(noteId, null),
  });

  const dismiss = useMutation({
    mutationFn: (noteId: string) => dismissReminderApi(noteId),
  });

  return { set, complete, remove, letGo, dismiss };
}
