import { afterEach, describe, expect, it, vi } from 'vitest';
import { trackEvent } from '../analytics';

describe('trackEvent', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is a no-op when there is no window (server render)', () => {
    expect(() => trackEvent('signup')).not.toThrow();
  });

  it('is a no-op when the tracker is not loaded', () => {
    vi.stubGlobal('window', {});
    expect(() => trackEvent('signup')).not.toThrow();
  });

  it('forwards the event name and data to Umami', () => {
    const track = vi.fn();
    vi.stubGlobal('window', { umami: { track } });
    trackEvent('quiz_started', { subject: 'math', questions: 10 });
    expect(track).toHaveBeenCalledWith('quiz_started', { subject: 'math', questions: 10 });
  });

  it('never lets a tracker failure break the app', () => {
    vi.stubGlobal('window', {
      umami: {
        track: () => {
          throw new Error('blocked');
        },
      },
    });
    expect(() => trackEvent('signup')).not.toThrow();
  });
});
