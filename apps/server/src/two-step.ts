import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, isNotNull, lt } from 'drizzle-orm';
import { APP_NAME } from '@wims/core';
import type { ServerDb } from './db';
import type { Keys } from './keys';
import * as s from './schema';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30_000;
const CODES = 8;
// Letters and digits that are hard to mix up when read aloud.
const EASY = 'abcdefghjkmnpqrstuvwxyz23456789';
/** Random and easy to type. Bytes that would favor some letters are skipped. */
export function easyText(length: number): string {
  let out = '';
  while (out.length < length) for (const b of randomBytes(length)) if (b < 248 && out.length < length) out += EASY[b % 31];
  return out;
}
const inFours = (x: string) => x.replace(/(.{4})(?=.)/g, '$1-');

function toBase32(raw: Buffer): string {
  let bits = '';
  for (const b of raw) bits += b.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map((x) => BASE32[parseInt(x.padEnd(5, '0'), 2)]).join('');
}
function fromBase32(text: string): Buffer {
  const bits = [...text].map((c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((x) => parseInt(x, 2)));
}
/** The six digits an authenticator app shows during one half minute (RFC 6238). */
export function codeAt(secret: string, step: number): string {
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(count).digest();
  const at = mac[19]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
export const stepNow = (now = Date.now()) => Math.floor(now / STEP);

/** A code from an authenticator app after the password. */ // ACC-13
export class TwoStep {
  constructor(
    private readonly db: ServerDb,
    private readonly keys: Keys,
  ) {}
  private row = (userId: string) => this.db.select().from(s.twoStep).where(eq(s.twoStep.userId, userId)).get();
  isOn = (userId: string) => !!this.row(userId)?.onSince;
  /** Everyone who has it on. */
  everyone = () =>
    new Set(
      this.db
        .select({ id: s.twoStep.userId })
        .from(s.twoStep)
        .where(isNotNull(s.twoStep.onSince))
        .all()
        .map((x) => x.id),
    );
  about(userId: string) {
    const row = this.row(userId);
    return { on: !!row?.onSince, codesLeft: row?.onSince ? row.codes.length : 0 };
  }
  /** Makes a secret. It counts only after a code from it has been typed. */
  start(userId: string, email: string) {
    const secret = toBase32(randomBytes(20));
    const fresh = { secret: this.keys.encrypt(secret), onSince: null, lastStep: 0, codes: [] };
    this.db
      .insert(s.twoStep)
      .values({ userId, ...fresh })
      .onConflictDoUpdate({ target: s.twoStep.userId, set: fresh })
      .run();
    const q = new URLSearchParams({ secret, issuer: APP_NAME }).toString();
    return { secret, url: `otpauth://totp/${encodeURIComponent(`${APP_NAME}:${email}`)}?${q}` };
  }
  /** Turns it on, and gives the recovery codes. Null if the code is wrong. */
  confirm(userId: string, code: string): string[] | null {
    if (this.isOn(userId) || !this.checkApp(userId, code.replace(/\D/g, ''))) return null;
    this.db.update(s.twoStep).set({ onSince: Date.now() }).where(eq(s.twoStep.userId, userId)).run();
    return this.newCodes(userId);
  }
  newCodes(userId: string): string[] {
    const codes = Array.from({ length: CODES }, () => easyText(12));
    this.db
      .update(s.twoStep)
      .set({ codes: codes.map((c) => this.keys.hashToken(`recovery:${userId}:${c}`)) })
      .where(eq(s.twoStep.userId, userId))
      .run();
    return codes.map(inFours);
  }
  off = (userId: string) => this.db.delete(s.twoStep).where(eq(s.twoStep.userId, userId)).run().changes > 0;

  /** A code from the app, or one of the recovery codes. Each works once. */
  check(userId: string, typed: string): 'app' | 'recovery' | null {
    const row = this.row(userId);
    if (!row?.onSince) return null;
    const clean = typed.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (/^\d{6}$/.test(clean)) return this.checkApp(userId, clean) ? 'app' : null;
    const hash = this.keys.hashToken(`recovery:${userId}:${clean}`);
    if (!row.codes.includes(hash)) return null;
    this.db
      .update(s.twoStep)
      .set({ codes: row.codes.filter((c) => c !== hash) })
      .where(eq(s.twoStep.userId, userId))
      .run();
    return 'recovery';
  }
  private checkApp(userId: string, code: string): boolean {
    const row = this.row(userId);
    if (!row || code.length !== 6) return false;
    const secret = this.keys.decrypt(row.secret);
    // Clocks differ a little, so the code before and after count too.
    for (const step of [stepNow() - 1, stepNow(), stepNow() + 1])
      if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code)))
        // Someone who saw a code over a shoulder can't use it again.
        return (
          this.db
            .update(s.twoStep)
            .set({ lastStep: step })
            .where(and(eq(s.twoStep.userId, userId), lt(s.twoStep.lastStep, step)))
            .run().changes === 1
        );
    return false;
  }
}
/** A password to read out or write down. */ // MEM-6
export const temporaryPassword = () => inFours(easyText(16));
