import { AppError, collectChanges, execute, identityMessage, registry, type Op } from '@wims/core';
import { ed25519 } from '@noble/curves/ed25519.js';
import { family } from '../../../../packages/core/test/world';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
type Sent = { method: string; path: string; body: Record<string, unknown> };
/** A server small enough for component tests. It uses the real rules and the real sync, and signs with a real key. */
export class FakeServer {
  readonly world = family();
  readonly secretKey = ed25519.utils.randomSecretKey();
  /** Addresses that answer. */
  up = new Set(['https://home.example.test']);
  addresses = { home: 'https://home.example.test', public: '' };
  user = { id: 'user-maya', name: 'Maya', email: 'maya@example.com' };
  sent: Sent[] = [];
  /** Scans the phone asked suggestions for. */
  asked: string[] = [];
  signedOut = false;
  /** What stands between the password and the session, in order. */
  steps: ('second_step' | 'new_password')[] = [];
  twoStep = { on: false, codesLeft: 0 };
  familySignIn = '';
  ai = { rooms: false, items: false, names: [] as string[], consent: '' };
  consent = '';
  get me() {
    return {
      ...this.user,
      isAdmin: false,
      hasPassword: true,
      twoStep: this.twoStep,
      prefs: { loans: true, transfers: true, invitations: true, comments: true, lastWorkspaceId: 'ws-house0', aiConsent: this.consent },
      emailOn: false,
      addresses: this.addresses,
      serverId: 'server-1',
      historyMonths: 12,
      ai: this.ai,
    };
  }
  private letIn() {
    if (this.steps[0]) throw new AppError(this.steps[0], 'More is needed.', { ticket: `ticket-${this.steps[0]}` });
    this.signedOut = false;
    return { token: 'token-1', me: this.me };
  }
  /** Runs something on the server, as another person would. */
  as = (userId: string) => this.world.w.as(userId);
  private answer(method: string, path: string, body: Record<string, unknown>, url: URL): unknown {
    const { db } = this.world.w;
    if (path === '/identity') {
      const key = hex(ed25519.getPublicKey(this.secretKey));
      const signature = hex(
        ed25519.sign(identityMessage('server-1', url.searchParams.get('nonce')!, 'own', url.searchParams.get('address')!), this.secretKey),
      );
      return {
        serverId: 'server-1',
        name: 'WIMS',
        version: '1.0.0',
        api: 1,
        minApi: 1,
        publicKey: key,
        setupDone: true,
        address: 'own',
        signature,
      };
    }
    if (path === '/state') return { setupDone: true, signupOpen: false, emailOn: false, familySignIn: this.familySignIn };
    if (path === '/auth/sign-in') {
      if (body.password !== 'right password') throw new AppError('unauthorized', 'That email and password don’t match.');
      return this.letIn();
    }
    if (path === '/auth/reset') {
      if (!body.second) throw new AppError('second_step', 'Type the code from your authenticator app.');
      if (body.second !== '123456') throw new AppError('invalid', 'That code isn’t right.', { field: 'second' });
      return { ok: true };
    }
    if (path === '/auth/family/token') return this.letIn();
    if (path === '/auth/second' || path === '/auth/new-password') {
      if (body.ticket !== `ticket-${this.steps[0]}`) throw new AppError('unauthorized', 'That took too long. Please sign in again.');
      if (path === '/auth/second' && body.code !== '123456') throw new AppError('invalid', 'That code isn’t right.', { field: 'code' });
      this.steps.shift();
      return this.letIn();
    }
    if (path === '/auth/sign-out') return { ok: true };
    if (this.signedOut) throw new AppError('unauthorized', 'Please sign in.');
    if (path === '/me') {
      const consent = (body.prefs as { aiConsent?: string } | undefined)?.aiConsent;
      if (consent !== undefined) this.consent = consent;
      return this.me;
    }
    const asked = /^\/scans\/(\w+-?\w*)\/identify$/.exec(path);
    if (asked) return (this.asked.push(asked[1]!), { ok: true });
    if (path === '/me/sessions') return [];
    if (path === '/me/two-step/start') return { secret: 'ABCDEFGH', url: 'otpauth://totp/x' };
    if (path === '/me/two-step/confirm') {
      this.twoStep = { on: true, codesLeft: 8 };
      return { codes: ['aaaa-bbbb-cccc', 'dddd-eeee-ffff'] };
    }
    if (/^\/workspaces\/[\w-]+\/accounts$/.test(path))
      return [
        { userId: 'user-maya', twoStep: false, canReset: false },
        { userId: 'user-sam0', twoStep: true, canReset: true },
        { userId: 'user-kid0', twoStep: false, canReset: false },
      ];
    if (/\/members\/[\w-]+\/password$/.test(path)) return { password: 'abcd-efgh-jkmn-pqrs', email: 'sam@example.com' };
    if (path === '/sync') {
      const results = (body.ops as Op[]).map((op) => {
        try {
          return {
            id: op.id,
            ok: true,
            result: execute(registry[op.name]!, { db, userId: this.user.id, opId: op.id, at: op.at, server: true }, op.args),
          };
        } catch (e) {
          if (!(e instanceof AppError)) throw e;
          return { id: op.id, ok: false, code: e.code, message: e.message };
        }
      });
      return {
        results,
        pull: collectChanges(db, this.user.id, body.cursors as Record<string, string>),
        addresses: this.addresses,
        historyMonths: 12,
        now: Date.now(),
      };
    }
    throw new AppError('not_found', `${method} ${path}`);
  }
  fetch = async (input: string, init: { method?: string; body?: string } = {}) => {
    const url = new URL(input);
    if (!this.up.has(url.origin)) throw new TypeError('Network request failed');
    const [method, path, body] = [
      init.method ?? 'GET',
      url.pathname.replace(/^\/api/, ''),
      init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {},
    ];
    this.sent.push({ method, path, body });
    try {
      const reply = this.answer(method, path, body, url);
      return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(reply)) as unknown };
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      return { ok: false, status: 400, json: async () => ({ error: { code: e.code, message: e.message, data: e.data } }) };
    }
  };
  /** Changes that reached the server, by name. */
  get changes() {
    return this.sent.flatMap((s) => (s.path === '/sync' ? (s.body.ops as Op[]).map((o) => o.name) : []));
  }
}
