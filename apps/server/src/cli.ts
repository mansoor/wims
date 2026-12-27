import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildApp } from './app';
import { stageRestore } from './backup';
import { loadConfig } from './config';
import { openDb } from './db';
import { Keys } from './keys';
import { addSampleData } from './sample';
import * as s from './schema';
import { eq } from 'drizzle-orm';

const [command, arg] = process.argv.slice(2);
const config = { ...loadConfig(), logLevel: 'silent' };
const help = `Commands:
  backup                 Save the database and photos to one file
  restore <file>         Check a backup and use it at the next start
  reset-password <email> Make a one-time code to choose a new password
  make-admin <email>     Give someone admin rights
  two-step-off <email>   Let someone in with only a password, after they lost their phone
  sample                 Add a made-up family, on an empty server only`;

async function withServer<T>(work: (d: Awaited<ReturnType<typeof buildApp>>['deps']) => Promise<T> | T) {
  const db = openDb(config.dbFile);
  const { app, deps } = await buildApp({ config, db, keys: new Keys(config.dataDir) });
  try {
    return await work(deps);
  } finally {
    await app.close();
    db.$client.close();
  }
}
const theUser = (d: Awaited<ReturnType<typeof buildApp>>['deps']) => {
  const user = arg && d.auth.byEmail(arg);
  if (!user) throw new Error(`There is no account with the email ${arg ?? '(missing)'}.`);
  return user;
};
try {
  if (command === 'backup') {
    await withServer(async (d) => console.log(join(config.backupDir, await d.backups.create())));
  } else if (command === 'restore') {
    if (!arg || !existsSync(arg)) throw new Error('That file is not there.');
    const m = await stageRestore(config.dataDir, arg);
    console.log(`The backup from ${m.createdAt} is complete. It takes effect when the server restarts.`);
  } else if (command === 'reset-password') {
    // ACC-5: for an admin who is locked out.
    await withServer((d) => {
      const user = theUser(d);
      const code = d.auth.makeToken('code', user.id, 30);
      console.log(`Code: ${code}\nOn the sign-in page choose "Forgot password", then "I have a code". It works once, for 30 minutes.`);
    });
  } else if (command === 'make-admin') {
    await withServer((d) => {
      d.db
        .update(s.accounts)
        .set({ isAdmin: true, disabled: false })
        .where(eq(s.accounts.userId, theUser(d).id))
        .run();
      console.log('Done.');
    });
  } else if (command === 'two-step-off') {
    // ACC-13: for an admin who lost the phone and the recovery codes.
    await withServer((d) => console.log(d.auth.twoStep.off(theUser(d).id) ? 'Done.' : 'It was not on.'));
  } else if (command === 'sample') {
    const password = process.env.WIMS_SAMPLE_PASSWORD;
    if (!password) throw new Error('Set WIMS_SAMPLE_PASSWORD first.');
    const emails = await withServer((d) => addSampleData(d, password));
    console.log(`Added sample data. Sign in as ${emails.join(', ')} with the password in .env.`);
  } else {
    console.log(help);
    process.exitCode = command ? 1 : 0;
  }
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
}
