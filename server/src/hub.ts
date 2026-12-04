import {
  clientMessageSchema,
  LIMITS,
  ROOMS,
  type ClientMessage,
  type Room,
  type ServerMessage,
  type User,
} from '@chat/shared';

import { RateLimiter } from './rate-limit.ts';
import type { MessageStore } from './store.ts';

/** The part of a WebSocket the hub needs; keeps the hub testable without sockets. */
export interface Peer {
  send(data: string): void;
}

interface Connection {
  peer: Peer;
  user: User;
  rooms: Set<Room>;
}

/**
 * Routes chat events between connections. One user may have several connections (tabs, devices);
 * presence lists each user once, and they leave a room only when their last connection does.
 */
export class ChatHub {
  private connections = new Map<Peer, Connection>();
  private limiter = new RateLimiter(LIMITS.rateLimit.count, LIMITS.rateLimit.windowMs);

  constructor(private store: MessageStore) {}

  connect(peer: Peer, user: User): void {
    this.connections.set(peer, { peer, user, rooms: new Set() });
    this.send(peer, { type: 'welcome', user, rooms: ROOMS });
  }

  disconnect(peer: Peer): void {
    const conn = this.connections.get(peer);
    if (!conn) return;
    this.connections.delete(peer);
    for (const room of conn.rooms) {
      if (!this.userInRoom(conn.user.id, room)) {
        this.broadcast(room, { type: 'typing', room, user: conn.user, typing: false });
      }
      this.broadcastPresence(room);
    }
  }

  /** Parses and handles one raw message from a peer. Invalid input gets an error reply, never a crash. */
  receive(peer: Peer, raw: string): void {
    const conn = this.connections.get(peer);
    if (!conn) return;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return this.send(peer, { type: 'error', code: 'invalid', message: 'Geçersiz JSON' });
    }
    const parsed = clientMessageSchema.safeParse(json);
    if (!parsed.success) {
      const clientId = (json as { clientId?: unknown })?.clientId;
      return this.send(peer, {
        type: 'error',
        code: 'invalid',
        message: parsed.error.issues[0]?.message ?? 'Geçersiz mesaj',
        ...(typeof clientId === 'string' ? { clientId } : {}),
      });
    }
    this.handle(conn, parsed.data);
  }

  private handle(conn: Connection, msg: ClientMessage): void {
    switch (msg.type) {
      case 'ping':
        return this.send(conn.peer, { type: 'pong' });
      case 'join': {
        conn.rooms.add(msg.room);
        const { messages, hasMore } = this.store.page(msg.room, LIMITS.historyPage);
        this.send(conn.peer, { type: 'joined', room: msg.room, members: this.members(msg.room), messages, hasMore });
        return this.broadcastPresence(msg.room);
      }
      case 'leave':
        conn.rooms.delete(msg.room);
        return this.broadcastPresence(msg.room);
    }

    if (!conn.rooms.has(msg.room)) {
      return this.send(conn.peer, { type: 'error', code: 'not_joined', message: 'Önce odaya katılın' });
    }

    switch (msg.type) {
      case 'send': {
        if (!this.limiter.allow(conn.user.id)) {
          return this.send(conn.peer, {
            type: 'error',
            code: 'rate_limited',
            message: 'Çok hızlı mesaj gönderiyorsunuz, birkaç saniye bekleyin',
            clientId: msg.clientId,
          });
        }
        const message = this.store.add(msg.room, conn.user, msg.text);
        this.send(conn.peer, { type: 'ack', clientId: msg.clientId, message });
        this.broadcast(msg.room, { type: 'message', message }, conn.peer);
        this.broadcast(msg.room, { type: 'typing', room: msg.room, user: conn.user, typing: false }, conn.peer);
        return;
      }
      case 'typing':
        return this.broadcast(
          msg.room,
          { type: 'typing', room: msg.room, user: conn.user, typing: msg.typing },
          conn.peer,
        );
      case 'history': {
        const { messages, hasMore } = this.store.page(msg.room, LIMITS.historyPage, msg.before);
        return this.send(conn.peer, { type: 'history', room: msg.room, messages, hasMore });
      }
      case 'sync': {
        for (const message of this.store.after(msg.room, msg.after, 500))
          this.send(conn.peer, { type: 'message', message });
        return;
      }
    }
  }

  members(room: Room): User[] {
    const byId = new Map<string, User>();
    for (const c of this.connections.values()) if (c.rooms.has(room)) byId.set(c.user.id, c.user);
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  }

  pruneRateLimits(): void {
    this.limiter.prune();
  }

  private userInRoom(userId: string, room: Room): boolean {
    for (const c of this.connections.values()) if (c.user.id === userId && c.rooms.has(room)) return true;
    return false;
  }

  private broadcastPresence(room: Room): void {
    this.broadcast(room, { type: 'presence', room, members: this.members(room) });
  }

  /** Sends to every connection in the room except `except` (the sender's own connection). */
  private broadcast(room: Room, msg: ServerMessage, except?: Peer): void {
    const data = JSON.stringify(msg);
    for (const c of this.connections.values()) if (c.peer !== except && c.rooms.has(room)) c.peer.send(data);
  }

  private send(peer: Peer, msg: ServerMessage): void {
    peer.send(JSON.stringify(msg));
  }
}
