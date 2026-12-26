import { join, resolve } from 'node:path';

const flag = (v: string | undefined) => v === '1' || v === 'true';

/** Everything that can be set from the outside. The rest is changed in Server settings. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const dataDir = resolve(env.WIMS_DATA_DIR ?? '.data');
  return {
    port: Number(env.WIMS_PORT ?? 7430),
    host: env.WIMS_HOST ?? '0.0.0.0',
    dataDir,
    dbFile: join(dataDir, 'home.db'),
    photoDir: join(dataDir, 'photos'),
    backupDir: resolve(env.WIMS_BACKUP_DIR ?? join(dataDir, 'backups')),
    webDir: env.WIMS_WEB_DIR ? resolve(env.WIMS_WEB_DIR) : '',
    /** Addresses to start with; Server settings can change them later. */
    homeAddress: env.WIMS_HOME_ADDRESS ?? '',
    publicAddress: env.WIMS_PUBLIC_ADDRESS ?? '',
    /** Networks whose X-Forwarded-For header is believed, such as a proxy beside this container. */
    trustProxy: env.WIMS_TRUST_PROXY ?? 'loopback,uniquelocal',
    allowFakeAi: flag(env.WIMS_ALLOW_FAKE_AI),
    /** Asks Have I Been Pwned about new passwords. Only the first five characters of a hash are sent. */
    checkLeakedOnline: env.WIMS_CHECK_LEAKED_PASSWORDS !== '0',
    logLevel: env.WIMS_LOG_LEVEL ?? 'info',
    backupHour: Number(env.WIMS_BACKUP_HOUR ?? 3),
    backupKeep: Number(env.WIMS_BACKUP_KEEP ?? 14),
  };
}
export type Config = ReturnType<typeof loadConfig>;
