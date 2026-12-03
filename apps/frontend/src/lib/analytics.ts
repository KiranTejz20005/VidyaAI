/**
 * Thin, safe wrapper around the Umami tracker. A no-op when the tracker is not
 * loaded (dev, CI, ad blockers, Do-Not-Track), so callers never need to guard.
 *
 * Never pass personal data (names, emails, ids): event data is for aggregate
 * product analytics only.
 */
type EventData = Record<string, string | number | boolean>;

interface UmamiTracker {
  track: (event: string, data?: EventData) => void;
}

declare global {
  interface Window {
    umami?: UmamiTracker;
  }
}

export function trackEvent(name: string, data?: EventData): void {
  if (typeof window === 'undefined') return;
  try {
    window.umami?.track(name, data);
  } catch {
    // Analytics must never break the app.
  }
}
