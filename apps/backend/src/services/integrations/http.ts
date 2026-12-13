/** Small authenticated JSON client shared by the LMS connectors (timeouts, error mapping, Link-header paging). */
export class IntegrationHttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'IntegrationHttpError';
  }
}

export async function getJson<T>(url: string, token: string, timeoutMs = 15_000): Promise<{ data: T; next: string | null }> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new IntegrationHttpError(res.status, `${new URL(url).host} responded ${res.status}`);
  const link = res.headers.get('link') ?? '';
  const next = /<([^>]+)>;\s*rel="next"/.exec(link)?.[1] ?? null;
  return { data: (await res.json()) as T, next };
}

/** Only https origins, never credentials or internal hosts, to keep admin-supplied URLs from becoming SSRF. */
export function assertPublicHttpsOrigin(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('Invalid integration base URL.'); }
  const host = u.hostname.toLowerCase();
  const internal = host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.)/.test(host) || host === '::1';
  if (u.protocol !== 'https:' || u.username || u.password || internal) throw new Error('Integration base URL must be a public https origin.');
  return u;
}
