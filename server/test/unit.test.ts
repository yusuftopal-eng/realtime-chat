import { describe, expect, it } from 'vitest';

import type { ServerMessage, User } from '@chat/shared';

import { createSession, verifySession } from '../src/auth.ts';
import { ChatHub, type Peer } from '../src/hub.ts';
import { RateLimiter } from '../src/rate-limit.ts';
import { MessageStore } from '../src/store.ts';

const SECRET = 'test-secret-test-secret-test-secret';

describe('sessions', () => {
  it('round-trips and rejects tampering, expiry and bad names', () => {
    const { token, user } = createSession('  Ayşe  ', SECRET, 1_000);
    expect(user.name).toBe('Ayşe');
    expect(verifySession(token, SECRET, 2_000)).toEqual(user);
    expect(verifySession(token, 'other-secret', 2_000)).toBeNull();
    const [payload, sig] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ id: user.id, name: 'Admin', iat: 1_000 })).toString('base64url');
    expect(verifySession(`${forged}.${sig}`, SECRET, 2_000)).toBeNull();
    expect(verifySession(`${payload}.`, SECRET)).toBeNull();
    expect(verifySession(token, SECRET, 1_000 + 31 * 24 * 3600 * 1000)).toBeNull();
    expect(() => createSession('a', SECRET)).toThrow();
    expect(() => createSession('<script>', SECRET)).toThrow();
  });
});

describe('MessageStore', () => {
  it('pages history newest-first in chunks, oldest-first within a page', () => {
    const store = new MessageStore(':memory:');
    const u: User = { id: 'u1', name: 'Ali', color: '' };
    for (let i = 1; i <= 120; i++) store.add('genel', u, `m${i}`, i);
    store.add('oyun', u, 'other room');
    const first = store.page('genel', 50);
    expect(first.messages.map((m) => m.text).slice(0, 2)).toEqual(['m71', 'm72']);
    expect(first.messages.at(-1)?.text).toBe('m120');
    expect(first.hasMore).toBe(true);
    const last = store.page('genel', 50, store.page('genel', 50, first.messages[0]!.id).messages[0]!.id);
    expect(last.messages).toHaveLength(20);
    expect(last.hasMore).toBe(false);
    expect(store.after('genel', 118, 10).map((m) => m.text)).toEqual(['m119', 'm120']);
    store.close();
  });
});

describe('RateLimiter', () => {
  it('allows a burst, then blocks until the window slides', () => {
    const rl = new RateLimiter(3, 1000);
    expect([0, 10, 20, 30].map((t) => rl.allow('a', t))).toEqual([true, true, true, false]);
    expect(rl.allow('b', 30)).toBe(true);
    expect(rl.allow('a', 1001)).toBe(true);
  });
});

class FakePeer implements Peer {
  inbox: ServerMessage[] = [];
  send(data: string) {
    this.inbox.push(JSON.parse(data) as ServerMessage);
  }
  last<T extends ServerMessage['type']>(type: T) {
    return this.inbox.filter((m) => m.type === type).at(-1) as Extract<ServerMessage, { type: T }> | undefined;
  }
}

function setup() {
  const hub = new ChatHub(new MessageStore(':memory:'));
  const mk = (id: string, name: string) => {
    const peer = new FakePeer();
    hub.connect(peer, { id, name, color: '' });
    return peer;
  };
  const tx = (peer: Peer, msg: object) => hub.receive(peer, JSON.stringify(msg));
  return { hub, mk, tx };
}

describe('ChatHub', () => {
  it('delivers messages to the room, acks the sender and keeps rooms separate', () => {
    const { mk, tx } = setup();
    const ali = mk('1', 'Ali');
    const ayse = mk('2', 'Ayşe');
    const can = mk('3', 'Can');
    tx(ali, { type: 'join', room: 'genel' });
    tx(ayse, { type: 'join', room: 'genel' });
    tx(can, { type: 'join', room: 'oyun' });

    expect(ali.last('presence')?.members.map((m) => m.name)).toEqual(['Ali', 'Ayşe']);
    tx(ali, { type: 'send', room: 'genel', clientId: 'c1', text: '  Merhaba!  ' });

    expect(ali.last('ack')).toMatchObject({ clientId: 'c1', message: { text: 'Merhaba!', user: { name: 'Ali' } } });
    expect(ali.last('message')).toBeUndefined();
    expect(ayse.last('message')?.message.text).toBe('Merhaba!');
    expect(can.last('message')).toBeUndefined();

    const late = mk('4', 'Deniz');
    tx(late, { type: 'join', room: 'genel' });
    expect(late.last('joined')?.messages.map((m) => m.text)).toEqual(['Merhaba!']);
  });

  it('rejects invalid input and sending to rooms not joined', () => {
    const { mk, tx, hub } = setup();
    const p = mk('1', 'Ali');
    hub.receive(p, '{not json');
    expect(p.last('error')?.code).toBe('invalid');
    tx(p, { type: 'join', room: 'nope' });
    expect(p.last('error')?.code).toBe('invalid');
    tx(p, { type: 'send', room: 'genel', clientId: 'x', text: 'hi' });
    expect(p.last('error')?.code).toBe('not_joined');
    tx(p, { type: 'join', room: 'genel' });
    tx(p, { type: 'send', room: 'genel', clientId: 'x2', text: '   ' });
    expect(p.last('error')).toMatchObject({ code: 'invalid', clientId: 'x2', message: 'Mesaj boş olamaz' });
    tx(p, { type: 'send', room: 'genel', clientId: 'x3', text: 'a'.repeat(1001) });
    expect(p.last('error')?.clientId).toBe('x3');
  });

  it('rate limits floods per user', () => {
    const { mk, tx } = setup();
    const p = mk('1', 'Ali');
    tx(p, { type: 'join', room: 'genel' });
    for (let i = 0; i < 9; i++) tx(p, { type: 'send', room: 'genel', clientId: `c${i}`, text: `m${i}` });
    expect(p.inbox.filter((m) => m.type === 'ack')).toHaveLength(8);
    expect(p.last('error')).toMatchObject({ code: 'rate_limited', clientId: 'c8' });
  });

  it('lists a user with two tabs once and keeps them present until the last tab closes', () => {
    const { hub, tx } = setup();
    const watcher = new FakePeer();
    hub.connect(watcher, { id: 'w', name: 'Watcher', color: '' });
    tx(watcher, { type: 'join', room: 'genel' });
    const tab1 = new FakePeer();
    const tab2 = new FakePeer();
    hub.connect(tab1, { id: 'u', name: 'Ali', color: '' });
    hub.connect(tab2, { id: 'u', name: 'Ali', color: '' });
    tx(tab1, { type: 'join', room: 'genel' });
    tx(tab2, { type: 'join', room: 'genel' });
    expect(hub.members('genel').map((m) => m.name)).toEqual(['Ali', 'Watcher']);
    hub.disconnect(tab1);
    expect(watcher.last('presence')?.members).toHaveLength(2);
    hub.disconnect(tab2);
    expect(watcher.last('presence')?.members.map((m) => m.name)).toEqual(['Watcher']);
    expect(watcher.last('typing')).toMatchObject({ typing: false, user: { name: 'Ali' } });
  });

  it('relays typing, pages history and syncs missed messages', () => {
    const { mk, tx } = setup();
    const a = mk('1', 'Ali');
    const b = mk('2', 'Ayşe');
    tx(a, { type: 'join', room: 'genel' });
    tx(b, { type: 'join', room: 'genel' });
    tx(a, { type: 'typing', room: 'genel', typing: true });
    expect(b.last('typing')).toMatchObject({ typing: true, user: { name: 'Ali' } });
    expect(a.last('typing')).toBeUndefined();
    tx(a, { type: 'send', room: 'genel', clientId: '1', text: 'bir' });
    tx(a, { type: 'send', room: 'genel', clientId: '2', text: 'iki' });
    const firstId = a.last('ack')!.message.id - 1;
    tx(b, { type: 'sync', room: 'genel', after: firstId });
    expect(b.last('message')?.message.text).toBe('iki');
    tx(b, { type: 'history', room: 'genel', before: firstId + 1 });
    expect(b.last('history')).toMatchObject({ messages: [{ text: 'bir' }], hasMore: false });
    tx(a, { type: 'ping' });
    expect(a.last('pong')).toBeDefined();
  });
});
