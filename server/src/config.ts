import { randomBytes } from 'node:crypto';

export interface Config {
  port: number;
  host: string;
  databasePath: string;
  sessionSecret: string;
  clientDist: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const secret = env.SESSION_SECRET ?? '';
  if (env.NODE_ENV === 'production' && secret.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 characters in production');
  }
  return {
    port: Number(env.PORT ?? 3000),
    host: env.HOST ?? '0.0.0.0',
    databasePath: env.DATABASE_PATH ?? 'data/chat.db',
    // A random secret in development simply logs everyone out on restart.
    sessionSecret: secret || randomBytes(32).toString('hex'),
    clientDist: env.CLIENT_DIST ?? null,
  };
}
