import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

import { LIMITS } from '@chat/shared';

interface Props {
  room: string;
  disabled?: boolean;
  onSend: (text: string) => void;
  onTyping: (typing: boolean) => void;
}

/** Enter sends, Shift+Enter adds a line. Typing events are throttled: one "start" and one "stop" per burst. */
export function Composer({ room, disabled, onSend, onTyping }: Props) {
  const [text, setText] = useState('');
  const typingSent = useRef(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ref = useRef<HTMLTextAreaElement>(null);

  const stopTyping = () => {
    clearTimeout(stopTimer.current);
    if (typingSent.current) {
      typingSent.current = false;
      onTyping(false);
    }
  };

  useEffect(() => {
    ref.current?.focus();
    return stopTyping;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room]);

  const change = (value: string) => {
    setText(value);
    if (!value.trim()) return stopTyping();
    if (!typingSent.current) {
      typingSent.current = true;
      onTyping(true);
    }
    clearTimeout(stopTimer.current);
    stopTimer.current = setTimeout(stopTyping, 3_000);
  };

  const submit = () => {
    const value = text.trim();
    if (!value || value.length > LIMITS.textMax) return;
    onSend(value);
    setText('');
    clearTimeout(stopTimer.current);
    typingSent.current = false; // the server clears our typing state when the message arrives
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const remaining = LIMITS.textMax - text.length;
  return (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}>
      <textarea
        ref={ref}
        value={text}
        rows={1}
        placeholder={`#${room} odasına yazın…`}
        aria-label="Mesaj"
        maxLength={LIMITS.textMax}
        disabled={disabled}
        onChange={(e) => change(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={stopTyping}
      />
      {remaining < 100 && <span className="counter">{remaining}</span>}
      <button className="primary" disabled={disabled || !text.trim()} aria-label="Gönder">
        Gönder
      </button>
    </form>
  );
}
