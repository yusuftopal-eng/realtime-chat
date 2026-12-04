import { useCallback, useState } from 'react';

import { ChatView } from './components/ChatView.tsx';
import { Login } from './components/Login.tsx';
import { loadSession, saveSession, type Session } from './lib/session.ts';

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);

  const login = (s: Session) => {
    saveSession(s);
    setSession(s);
  };
  const logout = useCallback(() => {
    saveSession(null);
    setSession(null);
  }, []);

  return session ? <ChatView key={session.token} session={session} onLogout={logout} /> : <Login onLogin={login} />;
}
