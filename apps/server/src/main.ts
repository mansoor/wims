import { buildApp } from './app';
import { applyStagedRestore } from './backup';
import { loadConfig } from './config';
import { openDb } from './db';
import { Keys } from './keys';
import { scheduleNightly } from './maintenance';

const config = loadConfig();

/** Runs until told to stop or start again. A restore is swapped in between two runs. */
async function run(): Promise<'stop' | 'again'> {
  const goBack = applyStagedRestore(config.dataDir);
  let db;
  try {
    db = openDb(config.dbFile);
  } catch (e) {
    if (!goBack) throw e;
    console.error('The restored data would not open, so the old data was put back.', e);
    goBack();
    db = openDb(config.dbFile);
  }
  let end!: (how: 'stop' | 'again') => void;
  const ended = new Promise<'stop' | 'again'>((r) => (end = r));
  const { app, deps } = await buildApp({ config, db, keys: new Keys(config.dataDir), restart: () => end('again') });
  const stop = () => end('stop');
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  await app.listen({ port: config.port, host: config.host });
  deps.jobs.start();
  scheduleNightly(deps);
  const how = await ended;
  process.off('SIGTERM', stop);
  process.off('SIGINT', stop);
  await app.close();
  db.$client.close();
  return how;
}
while ((await run()) === 'again');
process.exit(0);
