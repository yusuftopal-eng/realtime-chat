import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react';

import type { Room } from '@chat/shared';

import { ChatConnection } from './connection.ts';
import type { Session } from './session.ts';
import { initialState, reducer } from './state.ts';

const newId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

export function useChat(session: Session, onUnauthorized: () => void) {
  const [state, dispatch] = useReducer(reducer, undefined, () => initialState());
  const conn = useRef<ChatConnection | null>(null);
  // Latest state for callbacks and socket handlers, which must not be re-created on every render.
  const stateRef = useRef(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  });

  useEffect(() => {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const c = new ChatConnection(`${proto}://${location.host}/ws?token=${encodeURIComponent(session.token)}`, {
      onMessage: (msg) => dispatch({ type: 'server', msg, now: Date.now() }),
      onOpen: () => {
        // (Re)join the active room and any room we had messages in; ask for anything missed while offline.
        const s = stateRef.current;
        for (const [room, r] of Object.entries(s.rooms) as [Room, (typeof s.rooms)[Room]][]) {
          if (room !== s.active && !r.messages.length) continue;
          c.send({ type: 'join', room });
          const last = r.messages.at(-1);
          if (last) c.send({ type: 'sync', room, after: last.id });
          for (const p of r.pending) c.send({ type: 'send', room, clientId: p.clientId, text: p.text });
        }
      },
      onDrop: () => dispatch({ type: 'status', status: 'reconnecting' }),
      onUnauthorized: () => {
        dispatch({ type: 'status', status: 'unauthorized' });
        onUnauthorized();
      },
    });
    conn.current = c;
    c.open();
    const t = setInterval(() => dispatch({ type: 'expireTyping', now: Date.now() }), 1_000);
    return () => {
      clearInterval(t);
      c.close();
    };
  }, [session.token, onUnauthorized]);

  const select = useCallback((room: Room) => {
    dispatch({ type: 'select', room });
    if (!stateRef.current.rooms[room].joined) conn.current?.send({ type: 'join', room });
  }, []);

  const send = useCallback((text: string) => {
    const room = stateRef.current.active;
    const clientId = newId();
    dispatch({ type: 'queue', room, pending: { clientId, text, createdAt: Date.now(), status: 'sending' } });
    // If offline, the message stays pending and is re-sent on reconnect.
    conn.current?.send({ type: 'send', room, clientId, text });
  }, []);

  const retry = useCallback((room: Room, clientId: string) => {
    const p = stateRef.current.rooms[room].pending.find((x) => x.clientId === clientId);
    if (!p) return;
    dispatch({ type: 'retry', room, clientId });
    conn.current?.send({ type: 'send', room, clientId, text: p.text });
  }, []);

  const discard = useCallback((room: Room, clientId: string) => dispatch({ type: 'discard', room, clientId }), []);

  const loadOlder = useCallback(() => {
    const { active, rooms } = stateRef.current;
    const first = rooms[active].messages[0];
    if (!first || rooms[active].loadingOlder) return;
    dispatch({ type: 'loadingOlder', room: active });
    conn.current?.send({ type: 'history', room: active, before: first.id });
  }, []);

  const typing = useCallback((isTyping: boolean) => {
    conn.current?.send({ type: 'typing', room: stateRef.current.active, typing: isTyping });
  }, []);

  const dismissNotice = useCallback(() => dispatch({ type: 'dismissNotice' }), []);

  return { state, select, send, retry, discard, loadOlder, typing, dismissNotice };
}
