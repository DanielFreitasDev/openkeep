import {
  type AiNoteAction,
  zAiListBody,
  zAiListResult,
  zAiNoteActionBody,
  zAiNoteActionResult,
  zAiStatus,
  zId,
  zLabelSuggestion,
} from '@openkeep/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { App } from '../../app.js';
import type { Db } from '../../db/client.js';
import { noteItems, noteMembers } from '../../db/schema/notes.js';
import { AppError, errors } from '../../lib/errors.js';
import { assertNoteAccess, assertNotTrashed } from '../notes/access.js';
import { getSettings } from '../settings/service.js';
import { cleanActionResult, listMessages, noteActionMessages, parseListResult } from './prompts.js';
import { suggestLabels } from './semantic.js';
import { type AiService, aiProblem } from './service.js';

/** Room for a reasoning model to think before it answers; the prompt bounds the answer. */
const CHAT_MAX_TOKENS = 4_096;

const zNoteParams = z.object({ id: zId });

/**
 * The gate every AI route passes: the instance configured the capability
 * (404 otherwise — there is nothing here to use) and this account opted in
 * (403 otherwise). Checked per request, so opting out takes effect at once.
 */
export async function requireAi(
  db: Db,
  ai: AiService | undefined,
  userId: string,
  capability: 'chat' | 'embeddings',
): Promise<AiService> {
  if (!ai || !(capability === 'chat' ? ai.hasChat : ai.hasEmbeddings)) {
    throw new AppError(
      404,
      'ai_not_configured',
      'AI not configured',
      'This instance has no AI provider for this feature.',
    );
  }
  if (!(await getSettings(db, userId)).aiEnabled) {
    throw new AppError(
      403,
      'ai_not_enabled',
      'AI features are off',
      'Turn on AI features in Settings first.',
    );
  }
  return ai;
}

/** Aborted when the client goes away, so a closed dialog stops paying for its answer. */
export function clientGone(reply: FastifyReply): AbortSignal {
  const controller = new AbortController();
  reply.raw.on('close', () => {
    if (!reply.raw.writableFinished) controller.abort();
  });
  return controller.signal;
}

/** A protected note never leaves the server, whoever protected it and whatever this session revealed. */
async function assertNoMemberLocked(db: Db, noteId: string): Promise<void> {
  const [locked] = await db
    .select({ userId: noteMembers.userId })
    .from(noteMembers)
    .where(and(eq(noteMembers.noteId, noteId), eq(noteMembers.locked, true)))
    .limit(1);
  if (locked) throw errors.forbidden('Protected notes are never sent to the AI provider.');
}

export function registerAiRoutes(app: App, db: Db, ai: AiService | undefined): void {
  const auth = { preHandler: [app.requireAuth] };

  app.get(
    '/api/ai/status',
    { ...auth, schema: { tags: ['ai'], response: { 200: zAiStatus } } },
    async () => ai?.status() ?? { chat: false, embeddings: false, hosts: [] },
  );

  /**
   * A summary or a title, as a proposal. Nothing is written here: the client
   * shows it for review and applies it with the ordinary note PATCH, so undo,
   * version history, realtime and webhooks see a normal edit.
   */
  app.post(
    '/api/notes/:id/ai',
    {
      ...auth,
      schema: {
        tags: ['ai'],
        params: zNoteParams,
        body: zAiNoteActionBody,
        response: { 200: zAiNoteActionResult },
      },
    },
    async (req, reply) => {
      const service = await requireAi(db, ai, req.user.id, 'chat');
      // Editor level: the answer exists to be written into the note.
      const { note } = await assertNoteAccess(db, req.user.id, req.params.id, 'editor');
      assertNotTrashed(note);
      await assertNoMemberLocked(db, note.id);
      const items =
        note.type === 'list'
          ? await db
              .select({ text: noteItems.text, checked: noteItems.checked })
              .from(noteItems)
              .where(eq(noteItems.noteId, note.id))
              .orderBy(asc(noteItems.position))
          : [];
      const content = {
        title: note.title,
        // A list's body is '' unless it is a mixed note's text (DECISIONS #72).
        bodyText: note.bodyText,
        items,
      };
      if (`${content.title}${content.bodyText}${items.map((i) => i.text).join('')}`.trim() === '') {
        throw errors.badRequest('The note is empty.');
      }
      const action: AiNoteAction = req.body.action;
      const raw = await service.chat(
        req.user.id,
        { messages: noteActionMessages(action, content), maxTokens: CHAT_MAX_TOKENS },
        clientGone(reply),
      );
      const text = cleanActionResult(action, raw);
      if (text === '') {
        throw new AppError(
          502,
          'ai_unavailable',
          'AI provider error',
          'The AI provider returned no text.',
        );
      }
      return { text };
    },
  );

  /** "Help me create a list": a request in, a draft checklist out. No note is read or written. */
  app.post(
    '/api/ai/list',
    {
      ...auth,
      schema: { tags: ['ai'], body: zAiListBody, response: { 200: zAiListResult } },
    },
    async (req, reply) => {
      const service = await requireAi(db, ai, req.user.id, 'chat');
      const raw = await service.chat(
        req.user.id,
        { messages: listMessages(req.body.prompt), maxTokens: CHAT_MAX_TOKENS },
        clientGone(reply),
      );
      const list = parseListResult(raw);
      if (list.items.length === 0) {
        throw new AppError(
          502,
          'ai_unavailable',
          'AI provider error',
          'The AI provider did not return a list.',
        );
      }
      return list;
    },
  );

  /**
   * Up to three of the requester's own labels that fit an unlabelled note,
   * from the notes they already filed. Empty when nothing clears the bar —
   * a wrong suggestion costs more attention than a missing one.
   */
  app.get(
    '/api/notes/:id/label-suggestions',
    {
      ...auth,
      schema: {
        tags: ['ai'],
        params: zNoteParams,
        response: { 200: z.array(zLabelSuggestion) },
      },
    },
    async (req) => {
      const service = await requireAi(db, ai, req.user.id, 'embeddings');
      const { note } = await assertNoteAccess(db, req.user.id, req.params.id, 'member');
      if (note.trashedAt !== null) return [];
      await assertNoMemberLocked(db, note.id);
      service.throttle(req.user.id);
      try {
        return await suggestLabels(db, service, req.user.id, note.id);
      } catch (err) {
        throw aiProblem(err);
      }
    },
  );
}
