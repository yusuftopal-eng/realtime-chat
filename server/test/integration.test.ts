import type { AddressInfo } from 'node:net';

import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import WebSocket from 'ws';

import type { ServerMessage } from '@chat/shared';

import { buildApp } from '../src/app.ts';
import { MessageStore } from '../src/store.ts';

let app: FastifyInstance;
let base: string;

beforeAll(async () => {
  ({ app } = await buildApp({ store: new MessageStore(':memory:'), secret: 'integration-secret-integration-secret' }));
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
afterAll(() => app.close());

async function session(name: string) {
  const res = await fetch(`http://${base}/api/session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return { status: res.status, body: (await res.json()) as { token: string; error?: string } };
}

/** Opens a socket and returns a helper that waits for the next message of a given type. */
async function client(token: string) {
  const ws = new WebSocket(`ws://${base}/ws?token=${encodeURIComponent(token)}`);
  const queue: ServerMessage[] = [];
  const waiters: (() => void)[] = [];
  ws.on('message', (d) => {
    queue.push(JSON.parse(d.toString()) as ServerMessage);
    waiters.splice(0).forEach((w) => w());
  });
  await new Promise((res, rej) => ws.once('open', res).once('error', rej));
  const next = async <T extends ServerMessage['type']>(type: T): Promise<Extract<ServerMessage, { type: T }>> => {
    for (;;) {
      const i = queue.findIndex((m) => m.type === type);
      if (i >= 0) return queue.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>;
      await new Promise<void>((res) => waiters.push(res));
    }
  };
  return { ws, next, send: (m: object) => ws.send(JSON.stringify(m)) };
}

it('validates names on session creation', async () => {
  expect((await session('x')).status).toBe(400);
  expect((await session('Çağla')).status).toBe(200);
});

it('two users chat in real time and a reconnecting user catches up', async () => {
  const ali = await client((await session('Ali')).body.token);
  const ayse = await client((await session('Ayşe')).body.token);
  expect((await ali.next('welcome')).user.name).toBe('Ali');

  ali.send({ type: 'join', room: 'yazilim' });
  await ali.next('joined');
  ayse.send({ type: 'join', room: 'yazilim' });
  await ayse.next('joined');
  expect((await ali.next('presence')).members).toHaveLength(1);
  expect((await ali.next('presence')).members.map((m) => m.name)).toEqual(['Ali', 'Ayşe']);

  ali.send({ type: 'send', room: 'yazilim', clientId: 'a1', text: 'Selam!' });
  const ack = await ali.next('ack');
  expect((await ayse.next('message')).message).toEqual(ack.message);

  // Ayşe drops; Ali keeps talking; Ayşe reconnects and syncs from her last id.
  const lastSeen = ack.message.id;
  ayse.ws.close();
  ali.send({ type: 'send', room: 'yazilim', clientId: 'a2', text: 'Orada mısın?' });
  await ali.next('ack');
  const back = await client((await session('Ayşe')).body.token);
  back.send({ type: 'join', room: 'yazilim' });
  await back.next('joined');
  back.send({ type: 'sync', room: 'yazilim', after: lastSeen });
  expect((await back.next('message')).message.text).toBe('Orada mısın?');
  ali.ws.close();
  back.ws.close();
});

it('closes unauthenticated sockets with 4401', async () => {
  const ws = new WebSocket(`ws://${base}/ws?token=forged.token`);
  const code = await new Promise<number>((res) => ws.on('close', (c) => res(c)));
  expect(code).toBe(4401);
});
