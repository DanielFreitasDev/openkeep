import { z } from 'zod';
import { LIMITS } from '../constants/limits.js';

/**
 * What this instance's AI provider can do, for the signed-in account. Nothing
 * here says whether the account opted in — that is `aiEnabled` in the settings
 * — only what the deploy configured, so the opt-in text can name the hosts a
 * note would travel to before anything does.
 */
export const zAiStatus = z.object({
  /** A chat model is configured: summaries, titles, "Help me create a list". */
  chat: z.boolean(),
  /** An embedding model is configured: searching by meaning, label suggestions. */
  embeddings: z.boolean(),
  /** Host names the provider calls go to (e.g. `api.openai.com`), deduplicated. */
  hosts: z.array(z.string()),
});
export type AiStatus = z.infer<typeof zAiStatus>;

/** The two note-menu actions; both return text for the person to review. */
export const AI_NOTE_ACTIONS = ['summarize', 'title'] as const;
export const zAiNoteAction = z.enum(AI_NOTE_ACTIONS);
export type AiNoteAction = z.infer<typeof zAiNoteAction>;

export const zAiNoteActionBody = z.object({ action: zAiNoteAction });

/** A proposal, never a write: applying it is an ordinary note PATCH. */
export const zAiNoteActionResult = z.object({ text: z.string() });
export type AiNoteActionResult = z.infer<typeof zAiNoteActionResult>;

export const zAiListBody = z.object({
  prompt: z.string().trim().min(1).max(LIMITS.aiPromptMax),
});

/** A drafted checklist, for the composer to show as an ordinary, editable list. */
export const zAiListResult = z.object({
  title: z.string().max(LIMITS.noteTitleMax),
  items: z.array(z.string().max(LIMITS.itemTextMax)).max(LIMITS.aiListItemsMax),
});
export type AiListResult = z.infer<typeof zAiListResult>;

/** One of the requester's own labels that fits the note, best first. */
export const zLabelSuggestion = z.object({
  labelId: z.uuid(),
  /** Similarity in [0, 1]; only suggestions above the instance threshold are returned. */
  score: z.number(),
});
export type LabelSuggestion = z.infer<typeof zLabelSuggestion>;
