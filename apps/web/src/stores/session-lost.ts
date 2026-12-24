import { create } from 'zustand';

/**
 * Whether the server has stopped knowing who this is: the session ended, or
 * was ended from another device, with the page still open. Only signing in
 * again helps, so the page says so (`SignedOutDialog`) and whatever is queued
 * waits on this device for it.
 */
export const useSessionLost = create<{ lost: boolean; signingOut: boolean }>(() => ({
  lost: false,
  signingOut: false,
}));

export function sessionLost(): void {
  // Requests still on their way as somebody signs out say nothing new.
  if (!useSessionLost.getState().signingOut) useSessionLost.setState({ lost: true });
}

export const sessionFound = () => useSessionLost.setState({ lost: false, signingOut: false });

export const sessionEnding = () => useSessionLost.setState({ signingOut: true });
