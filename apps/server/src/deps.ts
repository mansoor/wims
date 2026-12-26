import type { FastifyRequest } from 'fastify';
import { Ctx } from '@wims/core';
import type { Ai } from './ai';
import type { Auth } from './auth';
import type { Backups } from './backup';
import type { Config } from './config';
import { coreDb, type ServerDb } from './db';
import type { Jobs } from './jobs';
import type { Keys } from './keys';
import type { LeakCheck } from './passwords';
import type { Photos } from './photos';
import type { SettingsStore } from './settings';
import type { Throttle } from './throttle';

export type Deps = {
  config: Config;
  db: ServerDb;
  keys: Keys;
  settings: SettingsStore;
  auth: Auth;
  jobs: Jobs;
  photos: Photos;
  ai: Ai;
  backups: Backups;
  throttle: Throttle;
  leaked: LeakCheck | null;
  /** Stops and starts again, for example to finish a restore. */
  restart: () => void;
};
export const ctxFor = (db: ServerDb, userId: string, opId = '') => new Ctx({ db: coreDb(db), userId, opId, server: true });
export type Req<B = unknown> = FastifyRequest<{ Body: B; Params: Record<string, string>; Querystring: Record<string, string> }>;
