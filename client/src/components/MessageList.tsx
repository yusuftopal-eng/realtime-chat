import { Fragment, useEffect, useLayoutEffect, useRef } from 'react';

import type { ChatMessage, User } from '@chat/shared';

import { formatDay, formatTime, linkify, sameGroup } from '../lib/format.ts';
import type { Pending } from '../lib/state.ts';
import { Avatar } from './Avatar.tsx';

function Text({ text }: { text: string }) {
  return (
    <>
      {linkify(text).map((p, i) =>
        p.kind === 'link' ? (
          <a key={i} href={p.value} target="_blank" rel="noopener noreferrer nofollow">
            {p.value}
          </a>
        ) : (
          <Fragment key={i}>{p.value}</Fragment>
        ),
      )}
    </>
  );
}

interface Props {
  me: User;
  messages: ChatMessage[];
  pending: Pending[];
  hasMore: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
  onRetry: (clientId: string) => void;
  onDiscard: (clientId: string) => void;
}

export function MessageList({ me, messages, pending, hasMore, loadingOlder, onLoadOlder, onRetry, onDiscard }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const prevHeight = useRef(0);
  const prevFirst = useRef<number | undefined>(undefined);

  // Keep the view pinned to the bottom for new messages, and keep the scroll position when older ones are prepended.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = messages[0]?.id;
    if (prevFirst.current !== undefined && first !== undefined && first < prevFirst.current) {
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
    prevFirst.current = first;
    prevHeight.current = el.scrollHeight;
  }, [messages, pending]);

  useEffect(() => {
    stick.current = true;
  }, [me.id]);

  const onScroll = () => {
    const el = ref.current!;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 40 && hasMore && !loadingOlder) onLoadOlder();
  };

  return (
    <div className="messages" ref={ref} onScroll={onScroll} role="log" aria-live="polite" aria-label="Mesajlar">
      {hasMore && (
        <button className="load-older" onClick={onLoadOlder} disabled={loadingOlder}>
          {loadingOlder ? 'Yükleniyor…' : 'Eski mesajları yükle'}
        </button>
      )}
      {!messages.length && !pending.length && <p className="empty">Henüz mesaj yok. İlk mesajı siz yazın 👋</p>}
      {messages.map((m, i) => {
        const prev = messages[i - 1];
        const newDay = !prev || formatDay(prev.createdAt) !== formatDay(m.createdAt);
        const grouped = !newDay && prev && sameGroup(prev, m);
        const mine = m.user.id === me.id;
        return (
          <Fragment key={m.id}>
            {newDay && <div className="day">{formatDay(m.createdAt)}</div>}
            <div className={`msg ${mine ? 'mine' : ''} ${grouped ? 'grouped' : ''}`}>
              {!grouped ? <Avatar user={m.user} /> : <span className="avatar-gap" />}
              <div className="bubble-wrap">
                {!grouped && (
                  <div className="meta">
                    <span className="author" style={{ color: m.user.color }}>
                      {mine ? 'Siz' : m.user.name}
                    </span>
                    <time dateTime={new Date(m.createdAt).toISOString()}>{formatTime(m.createdAt)}</time>
                  </div>
                )}
                <div className="bubble">
                  <Text text={m.text} />
                </div>
              </div>
            </div>
          </Fragment>
        );
      })}
      {pending.map((p) => (
        <div key={p.clientId} className={`msg mine grouped pending ${p.status}`}>
          <span className="avatar-gap" />
          <div className="bubble-wrap">
            <div className="bubble">
              <Text text={p.text} />
            </div>
            {p.status === 'failed' ? (
              <div className="pending-meta failed">
                {p.error ?? 'Gönderilemedi'} · <button onClick={() => onRetry(p.clientId)}>Tekrar dene</button> ·{' '}
                <button onClick={() => onDiscard(p.clientId)}>Sil</button>
              </div>
            ) : (
              <div className="pending-meta">Gönderiliyor…</div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
