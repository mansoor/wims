import { cpSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

rmSync('dist', { recursive: true, force: true });
await build({
  entryPoints: ['src/main.ts', 'src/cli.ts'],
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: true,
  external: [
    'better-sqlite3',
    'sharp',
    'heic-convert',
    'better-auth',
    'fastify',
    '@fastify/*',
    'nodemailer',
    'tar',
    'yazl',
    'drizzle-orm',
    'drizzle-orm/*',
    'zod',
  ],
});
cpSync('migrations', 'dist/migrations', { recursive: true });
