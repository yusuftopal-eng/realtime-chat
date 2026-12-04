import { z } from 'zod';

export const ROOMS = ['genel', 'yazilim', 'oyun', 'muzik'] as const;
export type Room = (typeof ROOMS)[number];

export const LIMITS = {
  nameMin: 2,
  nameMax: 24,
  textMax: 1000,
  historyPage: 50,
  /** Messages per user in a sliding window. */
  rateLimit: { count: 8, windowMs: 5_000 },
} as const;

export const nameSchema = z
  .string()
  .trim()
  .min(LIMITS.nameMin, `Ad en az ${LIMITS.nameMin} karakter olmalı`)
  .max(LIMITS.nameMax, `Ad en fazla ${LIMITS.nameMax} karakter olabilir`)
  .regex(/^[\p{L}\p{N} _.-]+$/u, 'Ad yalnızca harf, rakam, boşluk ve _ . - içerebilir');

export const roomSchema = z.enum(ROOMS);

// ---- client → server ------------------------------------------------------------------------

export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('join'), room: roomSchema }),
  z.object({ type: z.literal('leave'), room: roomSchema }),
  z.object({
    type: z.literal('send'),
    room: roomSchema,
    /** Client-generated id so the sender can match the server's ack to its optimistic message. */
    clientId: z.string().min(1).max(64),
    text: z
      .string()
      .trim()
      .min(1, 'Mesaj boş olamaz')
      .max(LIMITS.textMax, `Mesaj en fazla ${LIMITS.textMax} karakter olabilir`),
  }),
  z.object({ type: z.literal('typing'), room: roomSchema, typing: z.boolean() }),
  z.object({ type: z.literal('history'), room: roomSchema, before: z.number().int().positive() }),
  /** After a reconnect: everything newer than the last message the client has. */
  z.object({ type: z.literal('sync'), room: roomSchema, after: z.number().int().nonnegative() }),
  z.object({ type: z.literal('ping') }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

// ---- server → client ------------------------------------------------------------------------

export interface User {
  id: string;
  name: string;
  color: string;
}

export interface ChatMessage {
  id: number;
  room: Room;
  user: User;
  text: string;
  createdAt: number;
}

export type ServerMessage =
  | { type: 'welcome'; user: User; rooms: readonly Room[] }
  | { type: 'joined'; room: Room; members: User[]; messages: ChatMessage[]; hasMore: boolean }
  | { type: 'message'; message: ChatMessage }
  | { type: 'ack'; clientId: string; message: ChatMessage }
  | { type: 'history'; room: Room; messages: ChatMessage[]; hasMore: boolean }
  | { type: 'presence'; room: Room; members: User[] }
  | { type: 'typing'; room: Room; user: User; typing: boolean }
  | { type: 'error'; code: ErrorCode; message: string; clientId?: string }
  | { type: 'pong' };

export type ErrorCode = 'invalid' | 'rate_limited' | 'not_joined' | 'unauthorized';

/** Deterministic, readable colour per user id (HSL hue from a string hash). */
export function colorFor(id: string): string {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return `hsl(${h % 360} 65% 45%)`;
}
