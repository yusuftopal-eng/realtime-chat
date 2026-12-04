import { resolve } from 'node:path';

import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { MessageStore } from './store.ts';

const config = loadConfig();
const store = new MessageStore(config.databasePath);
const { app } = await buildApp({
  store,
  secret: config.sessionSecret,
  clientDist: config.clientDist ? resolve(config.clientDist) : null,
  logger: true,
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    store.close();
    process.exit(0);
  });
}

await app.listen({ port: config.port, host: config.host });
