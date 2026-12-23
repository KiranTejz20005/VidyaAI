import { describe, expect, it } from 'vitest';
import {
  formatCount,
  formatDuration,
  formatMs,
  formatPct,
  formatUsd,
  humanize,
  isFailedAction,
  providerTone,
  usedPercent,
} from '../admin-format';

describe('missing measurements', () => {
  it('are never shown as zero', () => {
    for (const f of [formatCount, formatPct, formatMs, formatUsd, formatDuration]) {
      expect(f(null)).toBe('–');
      expect(f(undefined)).toBe('–');
      expect(f(0)).not.toBe('–');
    }
  });
});

describe('formatting', () => {
  it('formats latency, cost and uptime', () => {
    expect(formatMs(820)).toBe('820 ms');
    expect(formatMs(1500)).toBe('1.5 s');
    expect(formatUsd(1240.5)).toBe('$1,240.50');
    expect(formatUsd(0.0123)).toBe('$0.0123');
    expect(formatDuration(42)).toBe('42s');
    expect(formatDuration(3 * 86400 + 4 * 3600)).toBe('3d 4h');
    expect(formatDuration(3660)).toBe('1h 1m');
  });
  it('compares usage with a plan limit', () => {
    expect(usedPercent(25, 100)).toBe(25);
    expect(usedPercent(300, 100)).toBe(100);
    expect(usedPercent(5, 0)).toBeNull();
    expect(usedPercent(null, 100)).toBeNull();
  });
  it('humanizes codes', () => {
    expect(humanize('PENDING_APPROVAL')).toBe('Pending approval');
    expect(humanize(null)).toBe('–');
  });
});

describe('statuses', () => {
  it('does not call a configured key healthy', () => {
    expect(providerTone('Operational')).toBe('success');
    expect(providerTone('CONFIGURED')).toBe('neutral');
    expect(providerTone('High Latency')).toBe('warning');
    expect(providerTone(null)).toBe('neutral');
  });
  it('spots failed attempts', () => {
    expect(isFailedAction('LOGIN_FAILED')).toBe(true);
    expect(isFailedAction('USER_LOGIN')).toBe(false);
  });
});
