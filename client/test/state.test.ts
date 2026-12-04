import { describe, expect, it } from 'vitest';

import type { ChatMessage, User } from '@chat/shared';

import { initialState, mergeMessages, reducer, typingLabel, type ChatState } from '../src/lib/state.ts';

const ali: User = { id: 'a', name: 'Ali', color: '' };
const ayse: User = { id: 'b', name: 'Ayşe', color: '' };
const msg = (id: number, user = ali, room: ChatMessage['room'] = 'genel'): ChatMessage => ({
  id,
  room,
  user,
  text: `m${id}`,
  createdAt: id,
});

const welcome = (s: ChatState) =>
  reducer(s, { type: 'server', msg: { type: 'welcome', user: ali, rooms: ['genel'] }, now: 0 });

describe('reducer', () => {
  it('merges history and live messages without duplicates, in id order', () => {
    expect(mergeMessages([msg(1), msg(3)], [msg(2), msg(3)]).map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it('replaces an optimistic message with the acknowledged one', () => {
    let s = welcome(initialState());
    s = reducer(s, {
      type: 'queue',
      room: 'genel',
      pending: { clientId: 'c1', text: 'hi', createdAt: 0, status: 'sending' },
    });
    expect(s.rooms.genel.pending).toHaveLength(1);
    s = reducer(s, { type: 'server', msg: { type: 'ack', clientId: 'c1', message: msg(7) }, now: 0 });
    expect(s.rooms.genel.pending).toHaveLength(0);
    expect(s.rooms.genel.messages.map((m) => m.id)).toEqual([7]);
  });

  it('marks a pending message failed on a matching error, and can retry it', () => {
    let s = welcome(initialState());
    s = reducer(s, {
      type: 'queue',
      room: 'genel',
      pending: { clientId: 'c1', text: 'hi', createdAt: 0, status: 'sending' },
    });
    s = reducer(s, {
      type: 'server',
      msg: { type: 'error', code: 'rate_limited', message: 'Yavaş', clientId: 'c1' },
      now: 0,
    });
    expect(s.rooms.genel.pending[0]).toMatchObject({ status: 'failed', error: 'Yavaş' });
    expect(s.notice).toBeNull();
    s = reducer(s, { type: 'retry', room: 'genel', clientId: 'c1' });
    expect(s.rooms.genel.pending[0]?.status).toBe('sending');
  });

  it('counts unread messages only for rooms not on screen', () => {
    let s = welcome(initialState('genel'));
    s = reducer(s, { type: 'server', msg: { type: 'message', message: msg(1, ayse, 'oyun') }, now: 0 });
    s = reducer(s, { type: 'server', msg: { type: 'message', message: msg(2, ayse, 'genel') }, now: 0 });
    expect(s.rooms.oyun.unread).toBe(1);
    expect(s.rooms.genel.unread).toBe(0);
    s = reducer(s, { type: 'select', room: 'oyun' });
    expect(s.rooms.oyun.unread).toBe(0);
  });

  it('tracks typing with expiry and clears it when that user sends', () => {
    let s = welcome(initialState());
    s = reducer(s, { type: 'server', msg: { type: 'typing', room: 'genel', user: ayse, typing: true }, now: 1000 });
    s = reducer(s, { type: 'server', msg: { type: 'typing', room: 'genel', user: ali, typing: true }, now: 1000 });
    expect(Object.keys(s.rooms.genel.typing)).toEqual(['b']); // own typing ignored
    expect(reducer(s, { type: 'expireTyping', now: 8000 }).rooms.genel.typing).toEqual({});
    s = reducer(s, { type: 'server', msg: { type: 'message', message: msg(3, ayse) }, now: 1500 });
    expect(s.rooms.genel.typing).toEqual({});
  });

  it('forgets joined rooms when the connection drops', () => {
    let s = reducer(initialState(), {
      type: 'server',
      msg: { type: 'joined', room: 'genel', members: [ali], messages: [msg(1)], hasMore: true },
      now: 0,
    });
    expect(s.rooms.genel.joined).toBe(true);
    s = reducer(s, { type: 'status', status: 'reconnecting' });
    expect(s.rooms.genel).toMatchObject({ joined: false, messages: [msg(1)] });
  });
});

it('typing labels', () => {
  expect(typingLabel([])).toBeNull();
  expect(typingLabel([ali])).toBe('Ali yazıyor…');
  expect(typingLabel([ali, ayse])).toBe('Ali ve Ayşe yazıyor…');
  expect(typingLabel([ali, ayse, ali])).toBe('3 kişi yazıyor…');
});
