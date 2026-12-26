import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp, type Start } from '../src/app';
import { loadConfig } from '../src/config';
import { openDb } from '../src/db';
import { Keys } from '../src/keys';
import type { Mail } from '../src/mail';

export const PASSWORD = 'purple-otter-climbs-9';
let n = 0;
export const newId = (hint = 'id') => `${hint}-${Date.now().toString(36)}-${String(++n).padStart(6, '0')}`;
type Json = Record<string, never>;

export async function startServer(
  o: { dataDir?: string; env?: Record<string, string>; leaked?: Start['leaked']; restart?: () => void } = {},
) {
  const dataDir = o.dataDir ?? mkdtempSync(join(tmpdir(), 'home-'));
  const config = loadConfig({ WIMS_DATA_DIR: dataDir, WIMS_LOG_LEVEL: 'silent', WIMS_ALLOW_FAKE_AI: '1', ...o.env });
  const db = openDb(config.dbFile);
  const { app, deps } = await buildApp({ config, db, keys: new Keys(dataDir), leaked: o.leaked ?? null, restart: o.restart });
  const mails: Mail[] = [];
  deps.jobs.handle('mail', async (p) => void mails.push(p as unknown as Mail));
  const server = {
    app,
    deps,
    db,
    dataDir,
    mails,
    client: (ip = '10.0.0.1'): Client => new Client(app, ip),
    emailOn: () => {
      deps.settings.set('addresses', {
        ...deps.settings.get('addresses'),
        home: deps.settings.get('addresses').home || 'https://home.example.test',
      });
      deps.settings.set('smtp', { host: 'mail.test', port: 25, secure: false, user: '', from: 'home@example.test' });
    },
    async stop(keep = false) {
      await app.close();
      db.$client.close();
      if (!keep) rmSync(dataDir, { recursive: true, force: true });
    },
  };
  return server;
}
export type Server = Awaited<ReturnType<typeof startServer>>;

export class Reply {
  constructor(private readonly r: LightMyRequestResponse) {}
  get status() {
    return this.r.statusCode;
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  get body(): any {
    return this.r.body ? (this.r.json() as Json) : null;
  }
  get code(): string {
    return this.status < 300 ? 'ok' : (this.body.error.code as string);
  }
  get message(): string {
    return this.body.error?.message;
  }
  get raw() {
    return this.r;
  }
}
/** A browser: keeps its cookie. */
export class Client {
  cookie = '';
  me: { id: string; name: string } | null = null;
  constructor(
    readonly app: FastifyInstance,
    readonly ip: string,
  ) {}
  async send(method: string, url: string, payload?: unknown, headers: Record<string, string> = {}): Promise<Reply> {
    const r = await this.app.inject({
      method: method as 'GET',
      url,
      payload: payload as object,
      remoteAddress: this.ip,
      headers: { ...(this.cookie && { cookie: this.cookie }), ...headers },
    });
    const set = r.cookies.find((c) => c.name === 'home_session');
    if (set) this.cookie = set.value ? `home_session=${set.value}` : '';
    return new Reply(r);
  }
  get = (url: string) => this.send('GET', url);
  post = (url: string, body: unknown = {}, headers?: Record<string, string>) => this.send('POST', url, body, headers);
  patch = (url: string, body: unknown) => this.send('PATCH', url, body);
  del = (url: string, body?: unknown) => this.send('DELETE', url, body);
  async ok(p: Promise<Reply>) {
    const r = await p;
    if (r.status >= 300) throw new Error(`${r.status} ${r.raw.body}`);
    return r.body;
  }
  async setup(name = 'Maya', email = 'maya@example.test') {
    const r = await this.ok(
      this.post('/api/setup', { name, email, password: PASSWORD, workspace: { name: 'Primary house', type: 'house' } }),
    );
    this.me = r.me;
    return (await this.ok(this.get('/api/workspaces'))).workspaces[0].id as string;
  }
  signIn = (email: string, password = PASSWORD) => this.post('/api/auth/sign-in', { email, password });
  async photo(workspaceId: string, kind: string, ownerId: string, picture?: Buffer) {
    const id = newId('ph');
    await this.ok(this.post(`/api/workspaces/${workspaceId}/photos`, { id, kind, ownerId }));
    await this.ok(this.send('PUT', `/api/photos/${id}/file`, picture ?? (await aPicture()), { 'content-type': 'image/jpeg' }));
    return id;
  }
}
export const aPicture = (width = 1200, height = 900, color = '#cfe0d8') =>
  sharp({ create: { width, height, channels: 3, background: color } })
    .jpeg()
    .toBuffer();

/** An owner, plus people who joined by invitation. */
export async function household(o?: Parameters<typeof startServer>[0]) {
  const server = await startServer(o);
  const maya = server.client('10.0.0.1');
  const house = await maya.setup();
  const invite = async (name: string, role: string, workspaceId = house) => {
    const c = server.client(`10.0.1.${++n % 250}`);
    const { token } = await maya.ok(maya.post(`/api/workspaces/${workspaceId}/invitations`, { grants: [{ workspaceId, role }] }));
    const r = await c.ok(
      c.post('/api/invitations/accept', { token, account: { name, email: `${name.toLowerCase()}@example.test`, password: PASSWORD } }),
    );
    c.me = r.me;
    return c;
  };
  return { server, maya, house, invite };
}
