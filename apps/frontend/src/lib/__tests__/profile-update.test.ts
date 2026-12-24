import { describe, expect, it } from 'vitest';
import { buildProfileUpdate, describeDevice, MAX_AVATAR_CHARS } from '../profile-update';

const original = { email: 'me@school.edu', avatar: null };
const form = { fullName: 'Asha Devi Rao', email: 'me@school.edu', avatar: null };

describe('buildProfileUpdate', () => {
  it('sends only names when nothing else changed', () => {
    expect(buildProfileUpdate(original, form, '').payload).toEqual({ firstName: 'Asha', lastName: 'Devi Rao' });
  });
  it('needs the current password for a new email', () => {
    const next = { ...form, email: 'new@school.edu' };
    expect(buildProfileUpdate(original, next, '').error).toMatch(/current password/);
    expect(buildProfileUpdate(original, next, 'Secret1').payload).toMatchObject({
      email: 'new@school.edu',
      currentPassword: 'Secret1',
    });
  });
  it('never invents a surname', () => {
    expect(buildProfileUpdate(original, { ...form, fullName: 'Asha' }, '').error).toMatch(/first and last/);
  });
  it('sends avatar changes and refuses oversized ones', () => {
    expect(buildProfileUpdate({ ...original, avatar: 'a' }, form, '').payload?.avatar).toBeNull();
    const huge = 'x'.repeat(MAX_AVATAR_CHARS + 1);
    expect(buildProfileUpdate(original, { ...form, avatar: huge }, '').error).toMatch(/too large/);
  });
});

describe('describeDevice', () => {
  it('names common browsers and systems', () => {
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537 Edg/120')).toBe('Edge on Windows');
    expect(describeDevice('Mozilla/5.0 (Linux; Android 14) Chrome/120 Safari/537')).toBe('Chrome on Android');
    expect(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17 like Mac OS X) Version/17 Safari/604')).toBe('Safari on iOS');
    expect(describeDevice(null)).toBe('Unknown device');
  });
});
