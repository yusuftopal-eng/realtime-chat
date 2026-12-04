import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import { z } from 'zod';

import { createSession, verifySession } from './auth.ts';
import { ChatHub } from './hub.ts';
import type { MessageStore } from './store.ts';

export interface AppOptions {
  store: MessageStore;
  secret: string;
  clientDist?: string | null;
  logger?: boolean;
  /** Interval for WebSocket heartbeats; dead connections are dropped after one missed pong. */
  heartbeatMs?: number;
}

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; hub: ChatHub }> {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 16 * 1024 });
  const hub = new ChatHub(opts.store);

  await app.register(fastifyWebsocket, { options: { maxPayload: 8 * 1024 } });

  app.get('/api/health', async () => ({ status: 'ok' }));

  app.post('/api/session', async (req, reply) => {
    const body = z.object({ name: z.string() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'name is required' });
    try {
      return createSession(body.data.name, opts.secret);
    } catch (e) {
      const issue = e instanceof z.ZodError ? e.issues[0]?.message : undefined;
      return reply.code(400).send({ error: issue ?? 'Geçersiz ad' });
    }
  });

  const alive = new WeakMap<WebSocket, boolean>();

  app.get('/ws', { websocket: true }, (socket, req) => {
    const token = (req.query as { token?: string }).token;
    const user = verifySession(token, opts.secret);
    if (!user) {
      socket.close(4401, 'unauthorized');
      return;
    }
    alive.set(socket, true);
    socket.on('pong', () => alive.set(socket, true));
    hub.connect(socket, user);
    socket.on('message', (data) => hub.receive(socket, data.toString()));
    socket.on('close', () => hub.disconnect(socket));
    socket.on('error', () => hub.disconnect(socket));
  });

  const heartbeat = setInterval(() => {
    for (const socket of app.websocketServer?.clients ?? []) {
      if (alive.get(socket) === false) {
        socket.terminate();
        continue;
      }
      alive.set(socket, false);
      socket.ping();
    }
    hub.pruneRateLimits();
  }, opts.heartbeatMs ?? 30_000);
  app.addHook('onClose', async () => clearInterval(heartbeat));

  if (opts.clientDist) {
    await app.register(fastifyStatic, { root: opts.clientDist });
    app.setNotFoundHandler((req, reply) =>
      req.url.startsWith('/api') ? reply.code(404).send({ error: 'not found' }) : reply.sendFile('index.html'),
    );
  }

  return { app, hub };
}
