/**
 * The phone layer is an OpenKeep extra: `<html data-mobile-layer>` turns on
 * the layout modeled on Keep's Android app below 768px. Without it a narrow
 * window keeps Keep web's own layout.
 */
const PHONE_LAYER_KEY = 'openkeep:phone-layer';

/** Whether the phone layout is in force: the layer on, in a window narrower than 768px. */
export function isPhoneLayout(): boolean {
  return (
    document.documentElement.hasAttribute('data-mobile-layer') &&
    !window.matchMedia('(min-width: 768px)').matches
  );
}

/** Keep web below 600px: the phone layer off, in a window narrower than 600px. */
export function isKeepCompact(): boolean {
  return (
    !document.documentElement.hasAttribute('data-mobile-layer') &&
    window.matchMedia('(max-width: 599.98px)').matches
  );
}

/** The extras flag the last session saw, so a reload lays the page out before settings load. */
export function readPhoneLayerHint(): boolean {
  try {
    return localStorage.getItem(PHONE_LAYER_KEY) === '1';
  } catch {
    return false;
  }
}

/** Turns the layer on or off and remembers it for the next load. */
export function setPhoneLayer(on: boolean): void {
  document.documentElement.toggleAttribute('data-mobile-layer', on);
  try {
    localStorage.setItem(PHONE_LAYER_KEY, on ? '1' : '0');
  } catch {
    // Storage can be off (private windows); the layer still follows settings.
  }
}
