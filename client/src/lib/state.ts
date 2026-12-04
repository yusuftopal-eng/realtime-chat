import { ROOMS, type ChatMessage, type Room, type ServerMessage, type User } from '@chat/shared';

export interface Pending {
  clientId: string;
  text: string;
  createdAt: number;
  status: 'sending' | 'failed';
  error?: string;
}

export interface RoomState {
  joined: boolean;
  messages: ChatMessage[];
  pending: Pending[];
  members: User[];
  /** userId → expiry timestamp; entries expire so a dropped "stopped typing" event can't stick. */
  typing: Record<string, { user: User; until: number }>;
  hasMore: boolean;
  loadingOlder: boolean;
  unread: number;
}

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'unauthorized';

export interface ChatState {
  me: User | null;
  active: Room;
  status: ConnectionStatus;
  rooms: Record<Room, RoomState>;
  notice: string | null;
}

const emptyRoom = (): RoomState => ({
  joined: false,
  messages: [],
  pending: [],
  members: [],
  typing: {},
  hasMore: false,
  loadingOlder: false,
  unread: 0,
});

export const initialState = (active: Room = 'genel'): ChatState => ({
  me: null,
  active,
  status: 'connecting',
  rooms: Object.fromEntries(ROOMS.map((r) => [r, emptyRoom()])) as Record<Room, RoomState>,
  notice: null,
});

export type Action =
  | { type: 'server'; msg: ServerMessage; now: number }
  | { type: 'status'; status: ConnectionStatus }
  | { type: 'select'; room: Room }
  | { type: 'queue'; room: Room; pending: Pending }
  | { type: 'retry'; room: Room; clientId: string }
  | { type: 'discard'; room: Room; clientId: string }
  | { type: 'loadingOlder'; room: Room }
  | { type: 'expireTyping'; now: number }
  | { type: 'dismissNotice' };

/** Merges messages by id and keeps them sorted; tolerant of duplicates from reconnect syncs. */
export function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (!incoming.length) return existing;
  const byId = new Map(existing.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

const TYPING_TTL = 6_000;

function updateRoom(state: ChatState, room: Room, fn: (r: RoomState) => RoomState): ChatState {
  return { ...state, rooms: { ...state.rooms, [room]: fn(state.rooms[room]) } };
}

export function reducer(state: ChatState, action: Action): ChatState {
  switch (action.type) {
    case 'status':
      return {
        ...state,
        status: action.status,
        // After a drop the server forgets our rooms; mark them so the app re-joins.
        rooms:
          action.status === 'reconnecting'
            ? (Object.fromEntries(
                Object.entries(state.rooms).map(([k, r]) => [k, { ...r, joined: false, typing: {} }]),
              ) as Record<Room, RoomState>)
            : state.rooms,
      };
    case 'select':
      return updateRoom({ ...state, active: action.room }, action.room, (r) => ({ ...r, unread: 0 }));
    case 'queue':
      return updateRoom(state, action.room, (r) => ({ ...r, pending: [...r.pending, action.pending] }));
    case 'retry':
      return updateRoom(state, action.room, (r) => ({
        ...r,
        pending: r.pending.map((p) =>
          p.clientId === action.clientId ? { ...p, status: 'sending', error: undefined } : p,
        ),
      }));
    case 'discard':
      return updateRoom(state, action.room, (r) => ({
        ...r,
        pending: r.pending.filter((p) => p.clientId !== action.clientId),
      }));
    case 'loadingOlder':
      return updateRoom(state, action.room, (r) => ({ ...r, loadingOlder: true }));
    case 'expireTyping': {
      let changed = false;
      const rooms = { ...state.rooms };
      for (const room of ROOMS) {
        const typing = Object.fromEntries(Object.entries(rooms[room].typing).filter(([, t]) => t.until > action.now));
        if (Object.keys(typing).length !== Object.keys(rooms[room].typing).length) {
          rooms[room] = { ...rooms[room], typing };
          changed = true;
        }
      }
      return changed ? { ...state, rooms } : state;
    }
    case 'dismissNotice':
      return { ...state, notice: null };
    case 'server':
      return onServer(state, action.msg, action.now);
  }
}

function onServer(state: ChatState, msg: ServerMessage, now: number): ChatState {
  switch (msg.type) {
    case 'welcome':
      return { ...state, me: msg.user, status: 'open' };
    case 'joined':
      return updateRoom(state, msg.room, (r) => ({
        ...r,
        joined: true,
        members: msg.members,
        messages: mergeMessages(r.messages, msg.messages),
        // Keep "load older" available if we had already scrolled further back.
        hasMore: r.messages.length ? r.hasMore || msg.hasMore : msg.hasMore,
      }));
    case 'message': {
      const { message } = msg;
      return updateRoom(state, message.room, (r) => {
        const { [message.user.id]: _, ...typing } = r.typing;
        return {
          ...r,
          typing,
          messages: mergeMessages(r.messages, [message]),
          unread: message.room === state.active ? 0 : r.unread + 1,
        };
      });
    }
    case 'ack':
      return updateRoom(state, msg.message.room, (r) => ({
        ...r,
        pending: r.pending.filter((p) => p.clientId !== msg.clientId),
        messages: mergeMessages(r.messages, [msg.message]),
      }));
    case 'history':
      return updateRoom(state, msg.room, (r) => ({
        ...r,
        loadingOlder: false,
        hasMore: msg.hasMore,
        messages: mergeMessages(r.messages, msg.messages),
      }));
    case 'presence':
      return updateRoom(state, msg.room, (r) => ({ ...r, members: msg.members }));
    case 'typing':
      if (msg.user.id === state.me?.id) return state;
      return updateRoom(state, msg.room, (r) => {
        const { [msg.user.id]: _, ...rest } = r.typing;
        return {
          ...r,
          typing: msg.typing ? { ...rest, [msg.user.id]: { user: msg.user, until: now + TYPING_TTL } } : rest,
        };
      });
    case 'error': {
      if (msg.clientId) {
        for (const room of ROOMS) {
          if (state.rooms[room].pending.some((p) => p.clientId === msg.clientId)) {
            return updateRoom(state, room, (r) => ({
              ...r,
              pending: r.pending.map((p) =>
                p.clientId === msg.clientId ? { ...p, status: 'failed', error: msg.message } : p,
              ),
            }));
          }
        }
      }
      return { ...state, notice: msg.message };
    }
    case 'pong':
      return state;
  }
}

/** "Ali yazıyor…", "Ali ve Ayşe yazıyor…", "3 kişi yazıyor…" */
export function typingLabel(users: User[]): string | null {
  if (users.length === 0) return null;
  if (users.length === 1) return `${users[0]!.name} yazıyor…`;
  if (users.length === 2) return `${users[0]!.name} ve ${users[1]!.name} yazıyor…`;
  return `${users.length} kişi yazıyor…`;
}
