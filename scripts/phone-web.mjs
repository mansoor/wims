// Builds the browser version of the phone app, which exists only for tests and pictures.
import { spawnSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const r = spawnSync('npx', ['expo', 'export', '-p', 'web', '--output-dir', 'dist'], {
  cwd: at('apps/mobile'),
  stdio: 'inherit',
  shell: true,
});
if (r.status) process.exit(r.status);
cpSync(at('node_modules/@sqlite.org/sqlite-wasm/dist'), at('apps/mobile/dist/sqlite'), { recursive: true });
