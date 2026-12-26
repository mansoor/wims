import { createHash } from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { pipeline } from 'node:stream/promises';
import Database from 'better-sqlite3';
import * as tar from 'tar';
import { AppError, VERSION, t } from '@wims/core';
import type { Config } from './config';
import { migrationsDir, type ServerDb } from './db';

type Manifest = { format: 1; version: string; schema: number; createdAt: string; files: Record<string, string> };
const DAY = 86_400_000;
const NAME = /^backup-[\w-]+\.tar\.gz$/;
const hashFile = async (path: string) => {
  const h = createHash('sha256');
  await pipeline(createReadStream(path), h);
  return h.digest('hex');
};
const walk = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
    : [];
const schemaNow = () =>
  (JSON.parse(readFileSync(join(migrationsDir, 'meta/_journal.json'), 'utf8')) as { entries: unknown[] }).entries.length;
const bad = (why: string) => new AppError('invalid', t('That backup can’t be used: {why}', { why }));

/** One file with the database, every photo and the server's keys. */ // SRV-6
export class Backups {
  private running: Promise<string> | null = null;
  constructor(
    private readonly db: ServerDb,
    private readonly config: Pick<Config, 'dataDir' | 'backupDir' | 'backupKeep'>,
  ) {}
  create(): Promise<string> {
    this.running ??= this.make().finally(() => (this.running = null));
    return this.running;
  }
  private async make(): Promise<string> {
    const { dataDir, backupDir } = this.config;
    await mkdir(backupDir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
    let name = `backup-${stamp}.tar.gz`;
    for (let i = 2; existsSync(join(backupDir, name)); i++) name = `backup-${stamp}-${i}.tar.gz`;
    const work = join(dataDir, `backup-work-${process.pid}`);
    await rm(work, { recursive: true, force: true });
    await mkdir(work, { recursive: true });
    try {
      // The database's own method gives a complete copy even while people are using it.
      await this.db.$client.backup(join(work, 'home.db'));
      await cp(join(dataDir, 'server-keys.json'), join(work, 'server-keys.json'));
      // Photos never change once written, so they can be read in place. The copy is taken after the database, so none is missing.
      const photos = walk(join(dataDir, 'photos')).filter((p) => p.endsWith('.jpg'));
      const files: Manifest['files'] = {};
      for (const f of ['home.db', 'server-keys.json']) files[f] = await hashFile(join(work, f));
      for (const p of photos) files[relative(dataDir, p).replaceAll('\\', '/')] = await hashFile(p);
      const manifest: Manifest = { format: 1, version: VERSION, schema: schemaNow(), createdAt: new Date().toISOString(), files };
      await writeFile(join(work, 'manifest.json'), JSON.stringify(manifest));
      const to = join(backupDir, name);
      const inside = `${relative(dataDir, work)}/`;
      const pack = tar.create(
        {
          gzip: { level: 1 },
          cwd: dataDir,
          portable: true,
          strict: true,
          // The working copy goes at the top of the archive.
          onWriteEntry: (e) => {
            if (e.path.startsWith(inside)) e.path = e.path.slice(inside.length);
          },
        },
        [
          ...['manifest.json', 'home.db', 'server-keys.json'].map((f) => inside + f),
          ...Object.keys(files).filter((f) => f.startsWith('photos/')),
        ],
      );
      await pipeline(pack, createWriteStream(`${to}.part`, { mode: 0o600 }));
      renameSync(`${to}.part`, to);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
    this.prune();
    return name;
  }
  path(name: string): string {
    const p = join(this.config.backupDir, name);
    if (!NAME.test(name) || !existsSync(p)) throw new AppError('not_found', t('That backup is no longer there.'));
    return p;
  }
  list() {
    if (!existsSync(this.config.backupDir)) return [];
    return readdirSync(this.config.backupDir)
      .filter((n) => NAME.test(n))
      .map((name) => ({
        name,
        size: statSync(join(this.config.backupDir, name)).size,
        at: statSync(join(this.config.backupDir, name)).mtimeMs,
      }))
      .sort((a, b) => b.at - a.at || b.name.localeCompare(a.name));
  }
  /** True when a server in use has gone a month without a backup. */
  tooOld(since: number, now = Date.now()) {
    return now - Math.max(this.list()[0]?.at ?? 0, since) > 30 * DAY;
  }
  private prune() {
    for (const b of this.list().slice(this.config.backupKeep)) rmSync(join(this.config.backupDir, b.name));
  }
}

/** Checks a backup completely before anything is replaced. It takes effect at the next start. */
export async function stageRestore(dataDir: string, file: string): Promise<Manifest> {
  const staged = join(dataDir, 'restore-staged');
  const work = join(dataDir, 'restore-work');
  for (const d of [staged, work]) await rm(d, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
  try {
    try {
      await tar.extract({
        file,
        cwd: work,
        strict: true,
        filter: (path, entry) =>
          ('type' in entry ? entry.type === 'File' || entry.type === 'Directory' : true) &&
          /^(manifest\.json|home\.db|server-keys\.json|photos(\/[0-9a-f]{2}(\/[0-9a-f]{32}-\d+\.jpg)?)?\/?)$/.test(path),
      });
    } catch {
      throw bad(t('it is damaged or isn’t a backup file.'));
    }
    if (!existsSync(join(work, 'manifest.json'))) throw bad(t('it is damaged or isn’t a backup file.'));
    const manifest = JSON.parse(readFileSync(join(work, 'manifest.json'), 'utf8')) as Manifest;
    if (manifest.format !== 1 || manifest.schema > schemaNow()) throw bad(t('it was made by a newer version. Update this server first.'));
    if (!manifest.files['home.db'] || !manifest.files['server-keys.json']) throw bad(t('it is damaged or isn’t a backup file.'));
    for (const [name, hash] of Object.entries(manifest.files)) {
      const path = join(work, name);
      if (name.includes('..') || !existsSync(path) || (await hashFile(path)) !== hash) throw bad(t('a file inside is missing or damaged.'));
    }
    const db = new Database(join(work, 'home.db'));
    try {
      if (db.pragma('integrity_check', { simple: true }) !== 'ok') throw bad(t('its database is damaged.'));
      // Everyone signs in again, and links made before the backup stop working.
      db.exec('DELETE FROM session; DELETE FROM one_time_tokens; DELETE FROM jobs;');
      // Phones hold newer data than the backup, so each must fetch everything again.
      db.exec('UPDATE workspaces SET epoch = epoch + 1000000;');
    } finally {
      db.close();
    }
    renameSync(work, staged);
    return manifest;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
const PARTS = ['home.db', 'home.db-wal', 'home.db-shm', 'server-keys.json', 'photos'];
const move = (from: string, to: string) => {
  mkdirSync(to, { recursive: true });
  for (const p of PARTS) if (existsSync(join(from, p))) renameSync(join(from, p), join(to, p));
};
/** Swaps in a checked backup before the database is opened. Returns a way back in case it won't open. */
export function applyStagedRestore(dataDir: string): (() => void) | null {
  const staged = join(dataDir, 'restore-staged');
  const old = join(dataDir, 'before-restore');
  // Says how far a swap got, so that one cut short by a power failure is undone or finished.
  const marker = join(dataDir, 'restore-swapping');
  const step = existsSync(marker) ? readFileSync(marker, 'utf8') : '';
  if (!step && !existsSync(join(staged, 'manifest.json'))) return null;
  if (step !== 'in') {
    if (step === 'out') move(old, dataDir);
    rmSync(old, { recursive: true, force: true });
    writeFileSync(marker, 'out');
    move(dataDir, old);
    writeFileSync(marker, 'in');
  }
  move(staged, dataDir);
  rmSync(staged, { recursive: true, force: true });
  rmSync(marker);
  return () => {
    for (const p of PARTS) rmSync(join(dataDir, p), { recursive: true, force: true });
    move(old, dataDir);
  };
}
