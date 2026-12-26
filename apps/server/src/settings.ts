import { eq } from 'drizzle-orm';
import { isLocalAddress, type AddressMark, type Addresses } from '@wims/core';
import type { Config } from './config';
import type { ServerDb } from './db';
import type { Keys } from './keys';
import * as s from './schema';

export const AI_PROVIDERS = ['none', 'anthropic', 'google', 'openai', 'compatible', 'fake'] as const;
export type AiProviderName = (typeof AI_PROVIDERS)[number];
export type AiChoice = { provider: AiProviderName; model: string; address: string };
export type Settings = {
  addresses: Addresses;
  pastAddresses: { address: string; until: number }[];
  signupOpen: boolean;
  smtp: { host: string; port: number; secure: boolean; user: string; from: string };
  /** `items` is null when item photos use the same model as rooms. */ // AI-8
  ai: { rooms: AiChoice; items: AiChoice | null; monthlyLimit: number };
  oidc: { issuer: string; clientId: string; label: string };
  historyMonths: number;
  backups: { on: boolean };
};
export type SecretName = 'smtp' | 'oidc' | `ai.${AiProviderName}`;

/** Read from the database every time, so a change works at once, without a restart. */ // NET-1, AI-2
export class SettingsStore {
  private readonly defaults: Settings;
  constructor(
    private readonly db: ServerDb,
    private readonly keys: Keys,
    config: Config,
  ) {
    this.defaults = {
      addresses: { home: config.homeAddress, public: config.publicAddress },
      pastAddresses: [],
      signupOpen: false,
      smtp: { host: '', port: 587, secure: false, user: '', from: '' },
      ai: { rooms: { provider: 'none', model: '', address: '' }, items: null, monthlyLimit: 500 },
      oidc: { issuer: '', clientId: '', label: '' },
      historyMonths: 12, // AUD-8
      backups: { on: true },
    };
  }
  private row = (key: string) => this.db.select().from(s.settings).where(eq(s.settings.key, key)).get();
  private write(key: string, value: string, secret: boolean) {
    this.db.insert(s.settings).values({ key, value, secret }).onConflictDoUpdate({ target: s.settings.key, set: { value, secret } }).run();
  }
  get<K extends keyof Settings>(key: K): Settings[K] {
    const row = this.row(key);
    return row ? (JSON.parse(row.value) as Settings[K]) : this.defaults[key];
  }
  set<K extends keyof Settings>(key: K, value: Settings[K]) {
    if (key === 'addresses') {
      // Phones that only know the old address may use it for a while longer, to learn the new one. (NET-3)
      const old = this.get('addresses');
      const until = Date.now() + 90 * 86_400_000;
      const past = this.get('pastAddresses').filter((x) => x.until > Date.now());
      for (const address of [old.home, old.public]) if (address) past.push({ address, until });
      this.write('pastAddresses', JSON.stringify(past.slice(-20)), false);
    }
    this.write(key, JSON.stringify(value), false);
  }
  secret(name: SecretName): string {
    const row = this.row(`secret.${name}`);
    return row ? this.keys.decrypt(row.value) : '';
  }
  /** Stored encrypted, with a key that is not in the database. */ // AI-5
  setSecret(name: SecretName, value: string) {
    if (value) this.write(`secret.${name}`, this.keys.encrypt(value), true);
    else
      this.db
        .delete(s.settings)
        .where(eq(s.settings.key, `secret.${name}`))
        .run();
  }
  hasSecret = (name: SecretName) => !!this.row(`secret.${name}`);
  get emailOn() {
    const m = this.get('smtp');
    const a = this.get('addresses');
    return !!m.host && !!m.from && !!(a.home || a.public);
  }
  /** Whether phones may trust this server at an address. */ // NET-4
  markAddress(address: string): AddressMark {
    const a = this.get('addresses');
    const own = [a.home, a.public, ...this.get('pastAddresses').flatMap((x) => (x.until > Date.now() ? [x.address] : []))].filter(Boolean);
    if (own.includes(address) || isLocalAddress(address)) return 'own';
    return own.length ? 'other' : 'unset';
  }
  /** Links in messages use the public address if there is one. */ // NET-6
  link(path: string) {
    const a = this.get('addresses');
    return `${a.public || a.home}${path}`;
  }
}
