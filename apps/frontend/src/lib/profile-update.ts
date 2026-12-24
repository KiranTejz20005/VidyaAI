/** Payloads for PUT /auth/me/profile. */

export interface ProfileForm {
  fullName: string;
  email: string;
  avatar: string | null;
}

export interface ProfileOriginal {
  email: string;
  avatar?: string | null;
}

export type ProfileUpdate = {
  firstName: string;
  lastName: string;
  email?: string;
  currentPassword?: string;
  avatar?: string | null;
};

/** The server rejects avatars above this many characters. */
export const MAX_AVATAR_CHARS = 500_000;

export function emailChanged(original: string, next: string): boolean {
  return original.trim().toLowerCase() !== next.trim().toLowerCase();
}

/** Builds the update, or explains why it cannot be sent. Unchanged fields are left out. */
export function buildProfileUpdate(
  original: ProfileOriginal,
  form: ProfileForm,
  currentPassword: string,
): { payload: ProfileUpdate; error?: undefined } | { payload?: undefined; error: string } {
  const [firstName = '', ...rest] = form.fullName.trim().split(/\s+/);
  const lastName = rest.join(' ');
  if (!firstName || !lastName) return { error: 'Enter your first and last name.' };

  const payload: ProfileUpdate = { firstName, lastName };
  if (emailChanged(original.email, form.email)) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return { error: 'Enter a valid email address.' };
    if (!currentPassword) return { error: 'Enter your current password to change your email address.' };
    payload.email = form.email.trim();
    payload.currentPassword = currentPassword;
  }
  const avatar = form.avatar || null;
  if (avatar !== (original.avatar || null)) {
    if (avatar && avatar.length > MAX_AVATAR_CHARS) return { error: 'That image is too large. Choose one under 350 KB.' };
    payload.avatar = avatar;
  }
  return { payload };
}

/** A readable device label from a user agent string. */
export function describeDevice(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Unknown device';
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : 'Browser';
  const os = /Windows/.test(userAgent)
    ? 'Windows'
    : /Android/.test(userAgent)
      ? 'Android'
      : /iPhone|iPad|iPod/.test(userAgent)
        ? 'iOS'
        : /Mac OS/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : 'unknown system';
  return `${browser} on ${os}`;
}
