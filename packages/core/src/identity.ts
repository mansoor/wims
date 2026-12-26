import { ed25519 } from '@noble/curves/ed25519.js';
import { AppError } from './engine';
import { t } from './i18n';

/** `own`: one of its addresses. `other`: it has addresses, but not this one. `unset`: it has none yet. */
export type AddressMark = 'own' | 'other' | 'unset';
export type ServerInfo = {
  serverId: string;
  name: string;
  version: string;
  api: number;
  minApi: number;
  publicKey: string;
  setupDone: boolean;
  /** What the server says about the address it was asked at. It is part of what is signed. */
  address: AddressMark;
  signature: string;
};
export type Addresses = { home: string; public: string };
type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

const LOCAL = /^(localhost|127\.0\.0\.1|10\.0\.2\.2|\[::1\])$/;
/** Tidies a typed address. Only HTTPS is accepted, apart from this same machine during development. */ // NET-5
export function cleanAddress(input: string): string {
  const text = input.trim().replace(/\/+$/, '');
  if (!text) return '';
  const full = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
  const m = /^(https?):\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d{1,5})?$/i.exec(full);
  if (!m) throw new AppError('invalid', t('That doesn’t look like a server address. An example is https://wims.example.com'));
  if (m[1]!.toLowerCase() === 'http' && !LOCAL.test(m[2]!.toLowerCase()))
    throw new AppError('invalid', t('The address must start with https:// so that sign-in details stay private.'));
  return full.toLowerCase();
}
export const isLocalAddress = (a: string) => LOCAL.test(/^https?:\/\/(\[[^\]]+\]|[^:/]+)/.exec(a)?.[1] ?? '');

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
/** Naming the address stops someone at another address from passing the question on and using the real server's answer. */ // NET-4
export const identityMessage = (serverId: string, nonce: string, mark: string, address: string) =>
  new TextEncoder().encode(`server-identity:${serverId}:${nonce}:${mark}:${address}`);
export function verifyIdentity(info: ServerInfo, nonce: string, address: string): boolean {
  try {
    return ed25519.verify(bytes(info.signature), identityMessage(info.serverId, nonce, info.address, address), bytes(info.publicKey));
  } catch {
    return false;
  }
}

/** Asks a server to prove who it is, before anything private is sent to it. */ // NET-4
export async function checkServer(
  address: string,
  o: {
    fetch: Fetch;
    nonce: string;
    knownKey?: string;
    timeoutMs?: number;
    /** For testing an address before it is saved. */ anyAddress?: boolean;
  },
): Promise<ServerInfo> {
  const { fetch } = o;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), o.timeoutMs ?? 8000);
  try {
    const reply = await fetch(`${address}/api/identity?nonce=${o.nonce}&address=${encodeURIComponent(address)}`, { signal: stop.signal });
    if (!reply.ok) throw new Error('bad reply');
    const info = (await reply.json()) as ServerInfo;
    if (!info?.publicKey || !verifyIdentity(info, o.nonce, address))
      throw new AppError('unavailable', t('Something answered at that address, but it isn’t a server for this app.'));
    if (o.knownKey && info.publicKey !== o.knownKey)
      throw new AppError('unavailable', t('That address leads to a different server, so nothing was sent to it.'));
    if (info.address === 'other' && !o.anyAddress)
      throw new AppError('unavailable', t('That isn’t one of the server’s own addresses. The admin can add it in Server settings.'));
    return info;
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError('offline', t('Can’t reach the server at {address}.', { address }));
  } finally {
    clearTimeout(timer);
  }
}
/** Home first, then public. Returns null when neither answers. */ // NET-2
export async function pickAddress(
  a: Addresses,
  check: (address: string, timeoutMs: number) => Promise<unknown>,
): Promise<'home' | 'public' | null> {
  for (const [which, timeout] of [
    ['home', a.public ? 2500 : 6000],
    ['public', 8000],
  ] as const) {
    if (!a[which]) continue;
    try {
      await check(a[which], timeout);
      return which;
    } catch {
      // Try the next one.
    }
  }
  return null;
}
/** The code a phone scans to connect. It carries both addresses. */ // SRV-3
export const connectCode = (a: Addresses) => JSON.stringify({ v: 1, home: a.home, public: a.public });
export function readConnectCode(text: string): Addresses | null {
  try {
    const x = JSON.parse(text) as { v?: number; home?: string; public?: string };
    if (x.v !== 1) return null;
    return { home: cleanAddress(x.home ?? ''), public: cleanAddress(x.public ?? '') };
  } catch {
    return null;
  }
}
