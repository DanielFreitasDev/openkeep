import { useCallback, useState } from 'react';

export type RemindersView = 'list' | 'calendar';

/**
 * Which Reminders view was left on. It lives in this browser's local storage,
 * not in the account: the list-versus-calendar choice follows the screen and
 * the habit of the device (a phone and a desktop rarely want the same), and it
 * is not worth a settings column or a sync event.
 */
export const REMINDERS_VIEW_KEY = 'openkeep.remindersView';

function read(): RemindersView {
  try {
    return localStorage.getItem(REMINDERS_VIEW_KEY) === 'calendar' ? 'calendar' : 'list';
  } catch {
    return 'list';
  }
}

export function useRemindersView(): [RemindersView, (view: RemindersView) => void] {
  const [view, setView] = useState<RemindersView>(read);
  const choose = useCallback((next: RemindersView) => {
    setView(next);
    try {
      localStorage.setItem(REMINDERS_VIEW_KEY, next);
    } catch {
      // Private mode or a full quota: the choice just lasts until the page closes.
    }
  }, []);
  return [view, choose];
}
