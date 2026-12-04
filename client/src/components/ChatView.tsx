import { ROOMS, type Room } from '@chat/shared';

import { useChat } from '../lib/use-chat.ts';
import type { Session } from '../lib/session.ts';
import { typingLabel } from '../lib/state.ts';
import { Avatar } from './Avatar.tsx';
import { Composer } from './Composer.tsx';
import { MessageList } from './MessageList.tsx';

const ROOM_INFO: Record<Room, { label: string; topic: string }> = {
  genel: { label: 'genel', topic: 'Her konu serbest' },
  yazilim: { label: 'yazilim', topic: 'Kod, kariyer, araçlar' },
  oyun: { label: 'oyun', topic: 'Ne oynuyorsunuz?' },
  muzik: { label: 'muzik', topic: 'Öneriler ve çalma listeleri' },
};

const STATUS: Record<string, string> = {
  connecting: 'Bağlanıyor…',
  reconnecting: 'Bağlantı koptu, yeniden bağlanılıyor… Yazdıklarınız bağlanınca gönderilecek.',
};

export function ChatView({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const { state, select, send, retry, discard, loadOlder, typing, dismissNotice } = useChat(session, onLogout);
  const room = state.rooms[state.active];
  const me = state.me ?? session.user;
  const typingText = typingLabel(Object.values(room.typing).map((t) => t.user));

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">Sohbet</div>
        <nav aria-label="Odalar">
          {ROOMS.map((r) => (
            <button
              key={r}
              className={`room ${r === state.active ? 'on' : ''}`}
              onClick={() => select(r)}
              aria-current={r === state.active ? 'page' : undefined}>
              <span>
                <span className="hash">#</span>
                {ROOM_INFO[r].label}
              </span>
              {state.rooms[r].unread > 0 && (
                <span className="badge" aria-label={`${state.rooms[r].unread} okunmamış`}>
                  {state.rooms[r].unread}
                </span>
              )}
            </button>
          ))}
        </nav>
        <div className="me">
          <Avatar user={me} size={30} />
          <span className="me-name">{me.name}</span>
          <button className="link" onClick={onLogout}>
            Çıkış
          </button>
        </div>
      </aside>

      <main className="chat">
        <header className="chat-head">
          <div>
            <h1>#{ROOM_INFO[state.active].label}</h1>
            <p className="muted">{ROOM_INFO[state.active].topic}</p>
          </div>
          <span className={`dot ${state.status}`} title={state.status === 'open' ? 'Bağlı' : 'Bağlantı yok'} />
        </header>
        {STATUS[state.status] && <div className="banner">{STATUS[state.status]}</div>}
        {state.notice && (
          <div className="banner warn" role="alert">
            {state.notice}{' '}
            <button className="link" onClick={dismissNotice}>
              Kapat
            </button>
          </div>
        )}
        <MessageList
          me={me}
          messages={room.messages}
          pending={room.pending}
          hasMore={room.hasMore}
          loadingOlder={room.loadingOlder}
          onLoadOlder={loadOlder}
          onRetry={(id) => retry(state.active, id)}
          onDiscard={(id) => discard(state.active, id)}
        />
        <div className="typing" aria-live="polite">
          {typingText}
        </div>
        <Composer room={ROOM_INFO[state.active].label} onSend={send} onTyping={typing} />
      </main>

      <aside className="members" aria-label="Çevrimiçi">
        <h2>Çevrimiçi — {room.members.length}</h2>
        <ul>
          {room.members.map((u) => (
            <li key={u.id}>
              <Avatar user={u} size={26} />
              <span>{u.name}</span>
              {u.id === me.id && <span className="muted">(siz)</span>}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
