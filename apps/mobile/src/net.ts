import {
  API_LEVEL,
  AppError,
  checkServer,
  pickAddress,
  requestFor,
  t,
  type Addresses,
  type ArgsOf,
  type CommandName,
  type QueryName,
  type ErrorCode,
  type ResultOf,
} from '@wims/core';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { newId } from './ids';

/** Talks to the family's server: at the home address if it answers there, otherwise at the public one. */ // NET-2
export class Connection {
  which: 'home' | 'public' | 'typed' | null = null;
  private looking: Promise<string | null> | null = null;
  constructor(
    public addresses: Addresses,
    /** The server's public key. Another server at the same address gets nothing. */ // NET-4
    readonly serverKey: string,
    public token: string,
    private readonly changed: () => void,
    readonly typed = '',
  ) {}
  /** Finds out again which address works, for example after the Wi-Fi changed. */
  look(): Promise<string | null> {
    const check = (address: string, timeoutMs: number) =>
      checkServer(address, { fetch, nonce: newId(), knownKey: this.serverKey, timeoutMs });
    this.looking ??= pickAddress(this.addresses, check)
      .then(async (w) => {
        if (w || !this.typed || Object.values(this.addresses).includes(this.typed)) return w;
        return check(this.typed, 6000).then(
          () => 'typed' as const,
          () => null,
        );
      })
      .then((w) => {
        if (w !== this.which) {
          this.which = w;
          this.changed();
        }
        return w && this.at(w);
      })
      .finally(() => (this.looking = null));
    return this.looking;
  }
  private at = (w: 'home' | 'public' | 'typed') => (w === 'typed' ? this.typed : this.addresses[w]);
  forget() {
    this.which = null;
  }
  async base(): Promise<string> {
    const at = this.which ? this.at(this.which) : await this.look();
    if (!at) throw offline();
    return at;
  }
  async call<T = { ok: true }>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const known = this.which !== null;
    try {
      return await request<T>(await this.base(), method, path, body, { ...headers, authorization: `Bearer ${this.token}` });
    } catch (e) {
      if (!(e instanceof AppError) || e.code !== 'offline') throw e;
      // The phone may just have left home, so the other address gets a try.
      const at = known ? await this.look() : null;
      if (!at) {
        if (this.which !== null) {
          this.which = null;
          this.changed();
        }
        throw e;
      }
      return request<T>(at, method, path, body, { ...headers, authorization: `Bearer ${this.token}` });
    }
  }
  /** Runs a command or query on the server itself. */
  run<N extends CommandName | QueryName>(name: N, args: ArgsOf<N>, opId = newId()): Promise<ResultOf<N>> {
    const { method, url, rest } = requestFor(name, args as Record<string, unknown>);
    if (method !== 'GET') return this.call(method, url, rest, { 'x-op-id': opId });
    const q = new URLSearchParams(Object.entries(rest).map(([k, v]) => [k, String(v)])).toString();
    return this.call(method, q ? `${url}?${q}` : url);
  }
}
/** What the list of signed-in devices shows. */ // ACC-9
const deviceName = () =>
  Constants.deviceName || (Platform.OS === 'ios' ? 'iPhone' : Platform.OS === 'android' ? 'Android phone' : 'Phone app');
export const offline = () => new AppError('offline', t('Can’t reach the server. Check your connection, then try again.'));

export async function request<T>(
  base: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const stop = new AbortController();
  // Reading a crowded shelf takes a model a while.
  const timer = setTimeout(() => stop.abort(), /identify|test-ai/.test(path) ? 200_000 : 30_000);
  let reply: Response;
  try {
    reply = await fetch(`${base}/api${path}`, {
      method,
      headers: {
        'x-api-level': String(API_LEVEL),
        'x-client': 'app',
        'x-device': encodeURIComponent(deviceName()),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
      signal: stop.signal,
    });
  } catch {
    throw offline();
  } finally {
    clearTimeout(timer);
  }
  const data = (await reply.json().catch(() => null)) as {
    error?: { code: ErrorCode; message: string; data?: Record<string, unknown> };
  } | null;
  if (reply.ok) return data as T;
  throw new AppError(
    data?.error?.code ?? 'unavailable',
    data?.error?.message ?? t('Something went wrong on the server. Please try again.'),
    data?.error?.data,
  );
}
