import { useQuery } from '@tanstack/react-query';
import { aiStatusQuery } from '../lib/ai-api.js';
import { settingsQuery } from '../lib/queries.js';
import { useExtras } from './use-extras.js';

export interface AiAvailability {
  /** The instance has a provider and extras are on: the Settings opt-in can be shown. */
  offered: boolean;
  /** Summaries, titles and drafted lists may be offered (opted in, chat model configured). */
  chat: boolean;
  /** Searching by meaning and label suggestions may be offered (opted in, embedding model). */
  embeddings: boolean;
  /** The provider hosts the opt-in names. */
  hosts: string[];
}

/**
 * Whether an AI surface may appear. Three switches, all required: the deploy
 * configured a provider, the account turned OpenKeep extras on (Keep has none
 * of this), and the account opted in to AI in Settings. With extras off the
 * status is not even asked for, so the app makes no AI request at all.
 */
export function useAi(): AiAvailability {
  const extras = useExtras();
  const { data: enabled } = useQuery({ ...settingsQuery, select: (s) => s.aiEnabled });
  const { data: status } = useQuery({ ...aiStatusQuery, enabled: extras });
  const configured = extras && status !== undefined;
  return {
    offered: configured && (status.chat || status.embeddings),
    chat: configured && enabled === true && status.chat,
    embeddings: configured && enabled === true && status.embeddings,
    hosts: status?.hosts ?? [],
  };
}
