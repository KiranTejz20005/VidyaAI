interface ApiErrorShape {
  response?: { status?: number; data?: { message?: unknown; error?: unknown } };
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

/**
 * The reason the API gave for a failed request. Endpoints put it in `message`
 * or `error`; without either (network failure, 502 page) the caller's fallback is used.
 */
export function apiErrorMessage(error: unknown, fallback: string): string {
  const data = (error as ApiErrorShape | null)?.response?.data;
  if (typeof data?.error === 'object' && data.error !== null) {
    return text((data.error as { message?: unknown }).message) ?? text(data.message) ?? fallback;
  }
  return text(data?.message) ?? text(data?.error) ?? fallback;
}
