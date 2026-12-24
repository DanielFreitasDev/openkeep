/**
 * The phone layer is an OpenKeep extra: `<html data-mobile-layer>` turns on
 * the layout modeled on Keep's Android app below 768px. Without it a narrow
 * window keeps Keep web's own layout.
 */
const PHONE_LAYER_KEY = 'openkeep:phone-layer';
const REFLOW_KEY = 'openkeep:reflow';

/**
 * In Keep web a card and the composer are never narrower than 344px: in a
 * window under 440px they are cut at its edge, and the page does not scroll
 * sideways (NARROW-08, `--note-min-w` in app.css). That is the default. The
 * accessibility setting "Reflow in narrow windows" (`<html data-reflow>`) lets
 * them shrink with the window (WCAG 1.4.10), and so does the phone layer.
 */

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

/** The reflow setting the last session saw, so a reload does not flash the other layout. */
export function readReflowHint(): boolean {
  try {
    return localStorage.getItem(REFLOW_KEY) === '1';
  } catch {
    return false;
  }
}

/** Turns reflow on or off and remembers it for the next load. */
export function setReflow(on: boolean): void {
  document.documentElement.toggleAttribute('data-reflow', on);
  try {
    localStorage.setItem(REFLOW_KEY, on ? '1' : '0');
  } catch {
    // Storage can be off (private windows); reflow still follows settings.
  }
}
