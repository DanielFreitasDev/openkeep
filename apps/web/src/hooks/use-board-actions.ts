import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { type BoardActions, boardActions } from '../lib/board-actions.js';

/** Archive, pin, delete, restore, copy: what is done to whole notes. */
export function useBoardActions(): BoardActions {
  const queryClient = useQueryClient();
  return useMemo(() => boardActions(queryClient), [queryClient]);
}
