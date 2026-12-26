/** Looks for secrets and personal details in every tracked file, and in the whole history with --history. */
import { execFileSync } from 'node:child_process';
import { homedir, userInfo } from 'node:os';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30 });
const rules = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}|\bgithub_pat_\w{60,}/],
  ['Anthropic key', /\bsk-ant-[\w-]{20,}/],
  ['OpenAI key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/],
  ['Google key', /\bAIza[\w-]{35}/],
  ['AWS key', /\bAKIA[A-Z0-9]{16}\b/],
  ['Slack token', /\bxox[abprs]-[\w-]{10,}/],
  ['personal email', /[\w.+-]+@(?:gmail|outlook|hotmail|yahoo|icloud|proton(?:mail)?)\.(?:com|me)\b/i],
  ['Windows home path', /[A-Z]:[\\/]Users[\\/](?!(?:runner|you|name|\.\.\.)\b)\w+/i],
  ['Unix home path', /\/(?:home|Users)\/(?!(?:runner|node|you|name|linuxbrew)\b)[a-z]\w+\//],
];
// On the owner's machine, their name is known and must not appear either. GitHub's own user name is needed in links.
const who = userInfo().username;
if (!process.env.CI && who.length > 3)
  rules.push(['owner name', new RegExp(`(?<!github\\.com[/:]|ghcr\\.io/|/|\\d\\+)\\b${who}\\b(?!/wims)`, 'i')]);
void homedir;

const badNames = /(^|\/)(\.env(\..+)?|.*\.(keystore|jks|p12|p8|pem|db|sqlite3?|mobileprovision)|server-keys\.json)$/;
const found = [];
const scan = (label, text) => {
  text.split('\n').forEach((line, i) => {
    if (line.includes('secrets-scan: allow')) return;
    for (const [name, re] of rules) if (re.test(line)) found.push(`${label}:${i + 1} ${name}`);
  });
};
const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean);
for (const f of files) {
  if (badNames.test(f) && !f.endsWith('.env.example')) found.push(`${f} should not be committed`);
  if (/\.(png|jpe?g|woff2|ttf|wasm|heic|webp)$/.test(f) || f === 'scripts/secrets.mjs') continue;
  try {
    scan(f, (await import('node:fs')).readFileSync(f, 'utf8'));
  } catch {
    // Deleted but not yet staged.
  }
}
if (process.argv.includes('--history')) {
  const log = git(
    'log',
    '--all',
    '-p',
    '--no-color',
    '--format=commit %h %an <%ae>',
    '--',
    '.',
    ':!scripts/secrets.mjs',
    ':!pnpm-lock.yaml',
  );
  let commit = '';
  for (const line of log.split('\n')) {
    if (line.startsWith('commit ')) commit = line;
    if (line.startsWith('commit ') || (line.startsWith('+') && !line.startsWith('+++'))) scan(commit.split(' ')[1] ?? 'history', line);
  }
}
if (found.length) {
  console.error(`Found ${found.length} problem(s):\n${[...new Set(found)].slice(0, 50).join('\n')}`);
  process.exit(1);
}
console.log(`No secrets in ${files.length} files.`);
