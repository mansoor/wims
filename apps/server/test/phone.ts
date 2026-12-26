import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { AppError, PhoneStore, type Db, type ErrorCode, type Net, type SyncReply } from '@wims/core';
import { newId, PASSWORD, type Client } from './server';

/** A phone: the same store the app uses, talking to a real server. It can lose its connection. */
export class Phone {
  readonly store: PhoneStore;
  online = true;
  /** Loses the server's next replies after they were handled. */
  loseReplies = 0;
  files = new Map<string, Buffer>();
  sent: string[] = [];
  private token = '';
  private constructor(
    readonly client: Client,
    userId: string,
    raw: Database.Database,
  ) {
    PhoneStore.prepare((q) => raw.exec(q), null);
    this.store = new PhoneStore(drizzle(raw) as unknown as Db, userId, () => newId('op'));
  }
  static async signIn(client: Client, email: string) {
    const r = await client.ok(client.post('/api/auth/sign-in', { email, password: PASSWORD }, { 'x-client': 'app' }));
    const phone = new Phone(client, r.me.id, new Database(':memory:'));
    phone.token = r.token;
    return phone;
  }
  private async call(method: string, url: string, body: unknown, headers: Record<string, string> = {}) {
    if (!this.online) throw new AppError('offline', 'offline');
    const r = await this.client.send(method, url, body, { authorization: `Bearer ${this.token}`, ...headers });
    if (this.loseReplies > 0) {
      this.loseReplies--;
      throw new AppError('offline', 'reply lost');
    }
    if (r.status >= 300) throw new AppError(r.code as ErrorCode, r.message);
    return r.body;
  }
  net: Net = {
    sync: (body) => this.call('POST', '/api/sync', body) as Promise<SyncReply>,
    upload: async (id, file) => {
      await this.call('PUT', `/api/photos/${id}/file`, this.files.get(file), { 'content-type': 'image/jpeg' });
      this.sent.push(id);
    },
    identify: async (id) => void (await this.call('POST', `/api/scans/${id}/identify`, {})),
  };
  sync = () => this.store.sync(this.net);
  get read() {
    return this.store.read.bind(this.store);
  }
  get change() {
    return this.store.change.bind(this.store);
  }
}
