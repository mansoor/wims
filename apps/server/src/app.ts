import { existsSync } from 'node:fs';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { API_LEVEL, APP_NAME, AppError, MIN_APP_API_LEVEL, VERSION, type ErrorCode } from '@wims/core';
import { Ai } from './ai';
import { Auth, sameSiteOnly, versionsMatch } from './auth';
import { Backups } from './backup';
import type { Config } from './config';
import type { ServerDb } from './db';
import type { Deps } from './deps';
import { Jobs } from './jobs';
import type { Keys } from './keys';
import { sendMail, type Mail } from './mail';
import { nightly, scheduleNightly } from './maintenance';
import { askLeakService, type LeakCheck } from './passwords';
import { Photos } from './photos';
import { exportRoutes } from './export';
import { adminRoutes } from './routes-admin';
import { authRoutes } from './routes-auth';
import { coreRoutes } from './routes-core';
import { scanRoutes } from './routes-scans';
import { SettingsStore } from './settings';
import { Throttle } from './throttle';

export type Start = { config: Config; db: ServerDb; keys: Keys; restart?: () => void; leaked?: LeakCheck | null };

const STATUS: Record<ErrorCode, number> = {
  not_found: 404,
  forbidden: 403,
  invalid: 400,
  conflict: 409,
  needs_confirmation: 409,
  unauthorized: 401,
  too_many: 429,
  unavailable: 503,
  offline: 503,
  version: 426,
};

export async function buildApp({ config, db, keys, restart, leaked }: Start): Promise<{ app: FastifyInstance; deps: Deps }> {
  const app = Fastify({
    logger: config.logLevel === 'silent' ? false : { level: config.logLevel, redact: ['req.headers.authorization', 'req.headers.cookie'] },
    trustProxy: config.trustProxy.split(',').map((x) => x.trim()),
    bodyLimit: 8 * 1024 * 1024,
    routerOptions: { maxParamLength: 300 },
  });
  const settings = new SettingsStore(db, keys, config);
  const deps: Deps = {
    config,
    db,
    keys,
    settings,
    auth: new Auth(db, keys),
    jobs: new Jobs(db, keys, (m) => app.log.warn(m)),
    photos: new Photos(db, config.photoDir),
    ai: new Ai(db, settings),
    backups: new Backups(db, config),
    throttle: new Throttle(),
    leaked: leaked === undefined ? (config.checkLeakedOnline ? askLeakService : null) : leaked,
    restart: restart ?? (() => undefined),
  };
  deps.jobs.handle('mail', (payload) => sendMail(settings, payload as unknown as Mail));
  deps.jobs.handle('nightly', async () => {
    try {
      await nightly(deps);
    } finally {
      setImmediate(() => scheduleNightly(deps));
    }
  });
  await app.register(cookie);
  await app.register(compress, { global: true });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'blob:', 'data:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    // Set by whatever handles HTTPS in front, because a home server may start on plain HTTP.
    strictTransportSecurity: false,
    crossOriginResourcePolicy: { policy: 'same-origin' },
    // Browsers ignore this one on plain HTTP and complain about it on every page.
    crossOriginOpenerPolicy: false,
  });
  app.addHook('onRequest', async (req, reply) => {
    if (req.protocol === 'https') void reply.header('cross-origin-opener-policy', 'same-origin');
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
    if (error instanceof AppError)
      return reply.status(STATUS[error.code]).send({ error: { code: error.code, message: error.message, data: error.data } });
    const status = error.statusCode ?? 500;
    if (status >= 500) req.log.error(error);
    return reply.status(status).send({
      error: {
        code: status >= 500 ? 'unavailable' : 'invalid',
        message:
          status === 413
            ? 'That file is too large.'
            : status >= 500
              ? 'Something went wrong on the server. Please try again.'
              : 'Something in that request isn’t right.',
      },
    });
  });

  app.addHook('onRequest', (req, _reply, done) => {
    if (req.url.startsWith('/api/')) {
      sameSiteOnly(req);
      if (!req.url.startsWith('/api/identity')) versionsMatch(req);
    }
    done();
  });
  app.addHook('onSend', (req, reply, _payload, done) => {
    if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) void reply.header('cache-control', 'no-store');
    done();
  });

  app.get('/health', () => {
    db.$client.prepare('SELECT 1').get();
    return { ok: true, name: APP_NAME, version: VERSION, api: API_LEVEL, minApi: MIN_APP_API_LEVEL };
  });
  app.get<{ Querystring: { nonce?: string } }>('/api/identity', (req, reply) => {
    const nonce = req.query.nonce ?? '';
    if (!/^[\w-]{16,128}$/.test(nonce)) throw new AppError('invalid', 'A nonce is needed.');
    reply.header('cache-control', 'no-store');
    return {
      serverId: keys.serverId,
      name: APP_NAME,
      version: VERSION,
      api: API_LEVEL,
      minApi: MIN_APP_API_LEVEL,
      publicKey: keys.publicKey,
      setupDone: deps.auth.setupDone,
      signature: keys.proveIdentity(nonce),
    };
  });

  authRoutes(app, deps);
  coreRoutes(app, deps);
  scanRoutes(app, deps);
  adminRoutes(app, deps);
  exportRoutes(app, deps);

  if (config.webDir && existsSync(config.webDir)) {
    await app.register(fastifyStatic, {
      root: config.webDir,
      wildcard: true,
      setHeaders: (res, path) =>
        void res.header('cache-control', path.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache'),
    });
  }
  app.setNotFoundHandler((req, reply) => {
    if (req.method === 'GET' && !req.url.startsWith('/api') && config.webDir && existsSync(config.webDir))
      return reply.sendFile('index.html');
    return reply.status(404).send({ error: { code: 'not_found', message: 'There is nothing at that address.' } });
  });
  app.addHook('onClose', () => deps.jobs.stop());
  return { app, deps };
}
