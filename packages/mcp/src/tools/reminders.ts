import { zId } from '@openkeep/shared';
import { z } from 'zod';
import { defineTool } from './types.js';

const zNoteId = zId.describe('Note id (uuid)');

export const setReminder = defineTool({
  name: 'set_reminder',
  description:
    'Set (or replace) the reminder on a note. Recurrence uses an RFC 5545 RRULE body (e.g. FREQ=DAILY, FREQ=WEEKLY;BYDAY=MO,WE). Timezone defaults to the account setting.',
  inputSchema: z.object({
    note_id: zNoteId,
    remind_at: z.iso
      .datetime()
      .describe(
        'When to remind, ISO 8601 (e.g. 2026-07-30T18:00:00Z). With an rrule, the first occurrence is the first one the rule falls on from here',
      ),
    all_day: z
      .boolean()
      .optional()
      .describe(
        'For the whole day of remind_at: only the date is shown, remind_at is when it rings',
      ),
    rrule: z
      .string()
      .max(500)
      .optional()
      .describe('RFC 5545 RRULE body, repeating every hour at the most; omit for one-shot'),
    timezone: z
      .string()
      .max(80)
      .optional()
      .describe('IANA timezone (e.g. America/Fortaleza); defaults to the account setting'),
  }),
  handler: async (client, args) => {
    const timezone = args.timezone ?? (await client.getSettings()).timezone ?? 'UTC';
    return client.setReminder(args.note_id, {
      remindAt: args.remind_at,
      allDay: args.all_day ?? false,
      rrule: args.rrule ?? null,
      timezone,
    });
  },
});

export const removeReminder = defineTool({
  name: 'remove_reminder',
  description: 'Remove the reminder from a note.',
  inputSchema: z.object({ note_id: zNoteId }),
  handler: async (client, args) => {
    await client.deleteReminder(args.note_id);
    return { note_id: args.note_id, removed: true };
  },
});

export const snoozeReminder = defineTool({
  name: 'snooze_reminder',
  description: 'Snooze a note reminder until a specific time.',
  inputSchema: z.object({
    note_id: zNoteId,
    until: z.iso.datetime().describe('When to remind again (ISO 8601)'),
  }),
  handler: async (client, args) => client.snoozeReminder(args.note_id, args.until),
});

export const completeReminder = defineTool({
  name: 'complete_reminder',
  description:
    'Mark a note reminder as complete: what it was for is done. A one-time reminder is finished and will not ring; a recurring one that has rung goes on to its next occurrence.',
  inputSchema: z.object({ note_id: zNoteId }),
  handler: async (client, args) => client.completeReminder(args.note_id),
});

export const dismissReminder = defineTool({
  name: 'dismiss_reminder',
  description:
    'Dismiss the notice of a reminder that has rung, so it is not repeated a day later. The reminder stays open; use complete_reminder when what it was for is done.',
  inputSchema: z.object({ note_id: zNoteId }),
  handler: async (client, args) => {
    await client.dismissReminder(args.note_id);
    return { note_id: args.note_id, dismissed: true };
  },
});
