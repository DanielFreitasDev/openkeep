import type { EmailToNote } from '@openkeep/shared';
import { queryOptions } from '@tanstack/react-query';
import { api } from './api.js';

export const emailToNoteQuery = queryOptions({
  queryKey: ['email-to-note'],
  queryFn: () => api<EmailToNote>('/api/email-to-note'),
  staleTime: 60_000,
});

/** First call turns the address on; a call while it is on replaces it. */
export const enableEmailToNoteApi = () =>
  api<EmailToNote>('/api/email-to-note', { method: 'POST' });

export const disableEmailToNoteApi = () =>
  api<EmailToNote>('/api/email-to-note', { method: 'DELETE' });

export const setEmailSendersApi = (senders: string[]) =>
  api<EmailToNote>('/api/email-to-note/senders', { method: 'PUT', body: { senders } });
