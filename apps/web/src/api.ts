import { QueryClient, useQuery } from '@tanstack/react-query';
import {
  API_LEVEL,
  AppError,
  commands,
  requestFor,
  t,
  type Addresses,
  type ArgsOf,
  type CommandName,
  type ErrorCode,
  type QueryName,
  type ResultOf,
  type Role,
} from '@wims/core';
import { useCallback, useState, useSyncExternalStore } from 'react';

/** Works on plain HTTP pages too, where randomUUID isn't offered. */
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

// --- Whether the server answers --- // WEB-7
let online = true;
const watchers = new Set<() => void>();
function setOnline(now: boolean) {
  if (now === online) return;
  online = now;
  for (const w of watchers) w();
  if (now) void cache.invalidateQueries();
  else void waitForServer();
}
async function waitForServer() {
  while (!online) {
    await new Promise((r) => setTimeout(r, 3000));
    await fetch('/health', { cache: 'no-store' }).then(
      (r) => r.ok && setOnline(true),
      () => undefined,
    );
  }
}
export const useOnline = () =>
  useSyncExternalStore(
    (w) => (watchers.add(w), () => watchers.delete(w)),
    () => online,
  );

export const cache = new QueryClient({
  defaultOptions: {
    queries: {
      networkMode: 'always',
      staleTime: 2000,
      retry: (n, e) => n < 1 && (e as AppError).code === 'unavailable',
      refetchInterval: 30_000,
    },
  },
});

export async function call<T = { ok: true }>(
  method: string,
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  const raw = body instanceof Blob;
  let reply: Response;
  try {
    reply = await fetch(`/api${url}`, {
      method,
      headers: {
        'x-api-level': String(API_LEVEL),
        ...(body === undefined || raw ? {} : { 'content-type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    setOnline(false);
    throw new AppError('offline', t('Can’t reach the server. Check your connection, then try again.'));
  }
  setOnline(true);
  const data = (await reply.json().catch(() => null)) as {
    error?: { code: ErrorCode; message: string; data?: Record<string, unknown> };
  } | null;
  if (reply.ok) return data as T;
  const e = data?.error;
  if (reply.status === 401 && !url.startsWith('/auth') && cache.getQueryData(['me'])) void cache.invalidateQueries({ queryKey: ['me'] });
  throw new AppError(e?.code ?? 'unavailable', e?.message ?? t('Something went wrong on the server. Please try again.'), e?.data);
}

export function read<N extends QueryName>(name: N, args: ArgsOf<N>): Promise<ResultOf<N>> {
  const { method, url, rest } = requestFor(name, args as Record<string, unknown>);
  if (method !== 'GET') return call(method, url, rest);
  const q = new URLSearchParams(
    Object.entries(rest)
      .filter(([, v]) => v !== undefined && v !== '')
      .map(([k, v]) => [k, String(v)]),
  ).toString();
  return call(method, q ? `${url}?${q}` : url);
}
/** Asks the server to change something. A repeat after a lost connection can't do it twice. */
export async function change<N extends CommandName>(name: N, args: ArgsOf<N>): Promise<ResultOf<N>> {
  const { method, url, rest } = requestFor(name, args as Record<string, unknown>);
  const op = { 'x-op-id': newId() };
  const send = () => call<ResultOf<N>>(method, url, rest, op);
  try {
    return await send().catch(async (e: AppError) => {
      if (e.code !== 'offline') throw e;
      await new Promise((r) => setTimeout(r, 700));
      return send();
    });
  } finally {
    if (name in commands) void cache.invalidateQueries();
  }
}

export const useRead = <N extends QueryName>(name: N, args: ArgsOf<N>, o: { enabled?: boolean; keep?: boolean; every?: number } = {}) =>
  useQuery<ResultOf<N>, AppError>({
    queryKey: [name, args],
    queryFn: () => read(name, args),
    enabled: o.enabled ?? true,
    ...(o.every ? { refetchInterval: o.every } : {}),
    ...(o.keep ? { placeholderData: (old: ResultOf<N> | undefined) => old as never } : {}),
  });
export const useGet = <T>(url: string, enabled = true) =>
  useQuery<T, AppError>({ queryKey: [url], queryFn: () => call<T>('GET', url), enabled });

export type Me = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  hasPassword: boolean;
  twoStep: { on: boolean; codesLeft: number };
  family: { label: string; connected: boolean } | null;
  prefs: { loans: boolean; transfers: boolean; invitations: boolean; comments: boolean; lastWorkspaceId: string | null; aiConsent: string };
  emailOn: boolean;
  addresses: Addresses;
  serverId: string;
  historyMonths: number;
  ai: { rooms: boolean; items: boolean; names: string[]; consent: string };
};
export type Space = ResultOf<'workspace.list'>['workspaces'][number];
export const canEdit = (role: Role | undefined) => role === 'member' || role === 'owner';
export const photoUrl = (id: string, size: 'small' | 'large' | 'full' = 'small') => `/api/photos/${id}/${size}`;

/** Saves a picture. The server removes location data before it is stored. */ // ITM-5
export async function addPhoto(workspaceId: string, kind: 'place' | 'item' | 'loan' | 'scan' | 'cover', ownerId: string, file: Blob) {
  const id = newId();
  await change('photo.add', { id, workspaceId, kind, ownerId });
  try {
    await call('PUT', `/photos/${id}/file`, file, {
      'content-type': file.type.startsWith('image/') ? file.type : 'application/octet-stream',
    });
  } catch (e) {
    await change('photo.delete', { id }).catch(() => undefined);
    throw e;
  }
  void cache.invalidateQueries();
  return id;
}

/** Runs something the person asked for: shows that it's busy, keeps the error, and asks again when the server wants a clear yes. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [ask, setAsk] = useState<{ message: string; yes: () => void } | null>(null);
  const run = useCallback(async (work: (confirmed: boolean) => Promise<unknown>, confirmed = false): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setAsk(null);
    try {
      await work(confirmed);
      return true;
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      if (e.code === 'needs_confirmation' && !confirmed) setAsk({ message: e.message, yes: () => void run(work, true) });
      else setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, ask, run, clear: () => (setError(null), setAsk(null)) };
}
export type Action = ReturnType<typeof useAction>;

export const signOut = async () => {
  await call('POST', '/auth/sign-out');
  localStorage.removeItem('workspace');
  cache.clear();
  location.assign('/');
};
