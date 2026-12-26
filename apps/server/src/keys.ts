import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { identityMessage } from '@wims/core';

type KeyFile = { serverId: string; secret: string; privateKey: string };

/** The server's own secrets. They live beside the database, never in it. */
export class Keys {
  private readonly file: KeyFile;
  readonly publicKey: string;
  constructor(dataDir: string) {
    const path = join(dataDir, 'server-keys.json');
    if (!existsSync(path)) {
      mkdirSync(dataDir, { recursive: true });
      const { privateKey } = generateKeyPairSync('ed25519');
      const fresh: KeyFile = {
        serverId: randomUUID(),
        secret: randomBytes(32).toString('hex'),
        privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
      };
      writeFileSync(path, JSON.stringify(fresh), { mode: 0o600 });
      chmodSync(path, 0o600);
    }
    this.file = JSON.parse(readFileSync(path, 'utf8')) as KeyFile;
    const spki = createPublicKey(this.file.privateKey).export({ type: 'spki', format: 'der' });
    this.publicKey = spki.subarray(-32).toString('hex');
  }
  get serverId() {
    return this.file.serverId;
  }
  get authSecret() {
    return this.derive('sessions').toString('hex');
  }
  private derive = (purpose: string) => createHmac('sha256', Buffer.from(this.file.secret, 'hex')).update(purpose).digest();

  proveIdentity = (nonce: string, mark: string, address: string) =>
    sign(null, Buffer.from(identityMessage(this.serverId, nonce, mark, address)), createPrivateKey(this.file.privateKey)).toString('hex');

  /** For links and codes. A keyed hash means a stolen database can't be used to guess short codes. */
  hashToken = (token: string) => createHmac('sha256', this.derive('tokens')).update(token).digest('hex');

  encrypt(text: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.derive('settings'), iv);
    const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  }
  decrypt(text: string): string {
    const raw = Buffer.from(text, 'base64');
    const d = createDecipheriv('aes-256-gcm', this.derive('settings'), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  }
}
export const sha1 = (s: string) => createHash('sha1').update(s).digest('hex').toUpperCase();
