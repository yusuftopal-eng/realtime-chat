import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';

import type { ChatMessage, Room, User } from '@chat/shared';
import { colorFor } from '@chat/shared';

interface Row {
  id: number;
  room: Room;
  user_id: string;
  user_name: string;
  text: string;
  created_at: number;
}

const toMessage = (r: Row): ChatMessage => ({
  id: r.id,
  room: r.room,
  user: { id: r.user_id, name: r.user_name, color: colorFor(r.user_id) },
  text: r.text,
  createdAt: r.created_at,
});

/**
 * Message history in SQLite, using Node's built-in `node:sqlite` (no native module to compile on install).
 * Ids are monotonic, so they double as a cursor for paging and reconnect sync.
 */
export class MessageStore {
  private db: DatabaseSync;
  private stmts: Record<'insert' | 'before' | 'after', StatementSync>;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        room       TEXT    NOT NULL,
        user_id    TEXT    NOT NULL,
        user_name  TEXT    NOT NULL,
        text       TEXT    NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ix_messages_room_id ON messages (room, id);
    `);
    this.stmts = {
      insert: this.db.prepare(
        'INSERT INTO messages (room, user_id, user_name, text, created_at) VALUES (?, ?, ?, ?, ?)',
      ),
      before: this.db.prepare('SELECT * FROM messages WHERE room = ? AND id < ? ORDER BY id DESC LIMIT ?'),
      after: this.db.prepare('SELECT * FROM messages WHERE room = ? AND id > ? ORDER BY id ASC LIMIT ?'),
    };
  }

  add(room: Room, user: User, text: string, now = Date.now()): ChatMessage {
    const info = this.stmts.insert.run(room, user.id, user.name, text, now);
    return { id: Number(info.lastInsertRowid), room, user, text, createdAt: now };
  }

  /** The `limit` messages before `beforeId` (newest page when omitted), oldest first, plus whether more exist. */
  page(room: Room, limit: number, beforeId = Number.MAX_SAFE_INTEGER): { messages: ChatMessage[]; hasMore: boolean } {
    const rows = this.stmts.before.all(room, beforeId, limit + 1) as unknown as Row[];
    return { messages: rows.slice(0, limit).reverse().map(toMessage), hasMore: rows.length > limit };
  }

  after(room: Room, afterId: number, limit: number): ChatMessage[] {
    return (this.stmts.after.all(room, afterId, limit) as unknown as Row[]).map(toMessage);
  }

  close(): void {
    this.db.close();
  }
}
