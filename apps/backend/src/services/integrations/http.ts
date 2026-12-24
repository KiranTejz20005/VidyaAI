import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/** Small authenticated JSON client shared by the LMS connectors (timeouts, error mapping, Link-header paging). */
export class IntegrationHttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'IntegrationHttpError';
  }
}

const MAX_REDIRECTS = 3;
const NOT_PUBLIC = 'Integration base URL must be a public https origin.';

/** Loopback, private, link-local (cloud metadata), carrier NAT, multicast and other ranges that are never a public LMS. */
// One list per family: a single one would apply the ::ffff:0:0/96 rule to every IPv4 address.
const reserved = { ipv4: new BlockList(), ipv6: new BlockList() };
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) reserved.ipv4.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  // The second to fourth entries embed an IPv4 address, which could be an internal one.
  ['::', 96], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) reserved.ipv6.addSubnet(network, prefix, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  const family = version === 6 ? 'ipv6' : 'ipv4';
  return version !== 0 && !reserved[family].check(address, family);
}

/** Only https origins, never credentials or internal hosts, to keep admin-supplied URLs from becoming SSRF. */
export function assertPublicHttpsOrigin(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('Invalid integration base URL.'); }
  // URL already turns 0x7f.1 or 2130706433 into 127.0.0.1; it keeps IPv6 brackets and a trailing dot.
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const internalName = !host.includes('.') || /\.(localhost|local|internal|lan|home\.arpa)$/.test(host);
  const internal = isIP(host) ? !isPublicAddress(host) : internalName;
  if (u.protocol !== 'https:' || u.username || u.password || internal) throw new Error(NOT_PUBLIC);
  return u;
}

/** A public name can still point at a private address, so what it resolves to is checked as well. */
async function assertResolvesPublicly(url: URL): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return;
  const addresses = await lookup(host, { all: true });
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) throw new Error(NOT_PUBLIC);
}

/**
 * GET that applies the same checks to every redirect hop. The access token is sent only
 * to the origin it was issued for, never to a host the server redirects to.
 */
export async function fetchPublic(url: string, options: { token?: string; accept?: string; timeoutMs: number }): Promise<Response> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  let current = assertPublicHttpsOrigin(url);
  const firstOrigin = current.origin;
  for (let hop = 0; ; hop += 1) {
    await assertResolvesPublicly(current);
    const res = await fetch(current.toString(), {
      headers: {
        ...(options.accept ? { Accept: options.accept } : {}),
        ...(options.token && current.origin === firstOrigin ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      redirect: 'manual',
      signal,
    });
    const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!location) return res;
    if (hop >= MAX_REDIRECTS) throw new IntegrationHttpError(508, `${current.host} redirected too many times`);
    await res.body?.cancel();
    current = assertPublicHttpsOrigin(new URL(location, current).toString());
  }
}

export async function getJson<T>(url: string, token: string, timeoutMs = 15_000): Promise<{ data: T; next: string | null }> {
  const res = await fetchPublic(url, { token, accept: 'application/json', timeoutMs });
  if (!res.ok) throw new IntegrationHttpError(res.status, `${new URL(url).host} responded ${res.status}`);
  const link = res.headers.get('link') ?? '';
  const next = /<([^>]+)>;\s*rel="next"/.exec(link)?.[1] ?? null;
  return { data: (await res.json()) as T, next };
}
