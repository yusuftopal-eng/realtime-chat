import { useState, type FormEvent } from 'react';

import { LIMITS } from '@chat/shared';

import { createSession, type Session } from '../lib/session.ts';

export function Login({ onLogin }: { onLogin: (s: Session) => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onLogin(await createSession(name));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bir hata oluştu');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <form onSubmit={submit} className="login-card">
        <div className="logo" aria-hidden>
          💬
        </div>
        <h1>Sohbete katıl</h1>
        <p className="muted">Hesap gerekmez. Bir takma ad seçin, odalarda gerçek zamanlı sohbet edin.</p>
        <label htmlFor="name">Takma ad</label>
        <input
          id="name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={LIMITS.nameMax}
          placeholder="ör. yusuf"
          autoComplete="nickname"
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy || name.trim().length < LIMITS.nameMin}>
          {busy ? 'Bağlanıyor…' : 'Devam et'}
        </button>
      </form>
    </main>
  );
}
