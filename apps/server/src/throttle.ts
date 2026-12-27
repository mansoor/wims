import { AppError, t, tn } from '@wims/core';

type Entry = { fails: number; last: number };
/** Makes repeated failures wait longer and longer. */ // ACC-8
export class Throttle {
  private entries = new Map<string, Entry>();
  constructor(private readonly now: () => number = Date.now) {}

  private waitFor(key: string, free: number, most: number): number {
    const e = this.entries.get(key);
    if (!e) return 0;
    if (this.now() - e.last > 3_600_000) {
      this.entries.delete(key);
      return 0;
    }
    if (e.fails < free) return 0;
    return Math.max(0, e.last + Math.min(most, 2 ** (e.fails - free) * 2000) - this.now());
  }
  /**
   * Throws while someone must wait. The account limit is short, so a stranger can't lock a person out for long.
   * Only someone who knows the password, or has a reset link, gets as far as a six-digit code, and that needs more protection.
   */
  check(kind: string, account: string, address: string) {
    const wait = Math.max(
      this.waitFor(`${kind}|${account}|${address}`, 5, 900_000),
      // Without a name there is nobody to protect, and one stranger would slow down everyone.
      account ? this.waitFor(`${kind}|account|${account}`, 10, kind.endsWith('second') ? 900_000 : 30_000) : 0,
      this.waitFor(`${kind}|address|${address}`, 30, 900_000),
    );
    if (wait > 0) {
      const seconds = Math.ceil(wait / 1000);
      throw new AppError(
        'too_many',
        seconds < 90
          ? tn(seconds, 'Too many tries. Please wait {count} second.', 'Too many tries. Please wait {count} seconds.')
          : t('Too many tries. Please wait {n} minutes.', { n: Math.ceil(seconds / 60) }),
        { retryAfter: seconds },
      );
    }
  }
  /** Counts a try before its slow check, so that many at the same moment can't all slip through. `clear` takes it back. */
  begin(kind: string, account: string, address: string) {
    this.check(kind, account, address);
    this.fail(kind, account, address);
  }
  fail(kind: string, account: string, address: string) {
    for (const key of [`${kind}|${account}|${address}`, `${kind}|account|${account}`, `${kind}|address|${address}`]) {
      const e = this.entries.get(key) ?? { fails: 0, last: 0 };
      this.entries.set(key, { fails: e.fails + 1, last: this.now() });
    }
    if (this.entries.size > 50_000) this.entries.delete(this.entries.keys().next().value!);
  }
  clear(kind: string, account: string, address: string) {
    this.entries.delete(`${kind}|${account}|${address}`);
    this.entries.delete(`${kind}|account|${account}`);
    const e = this.entries.get(`${kind}|address|${address}`);
    if (e && e.fails > 0) e.fails--;
  }
}
