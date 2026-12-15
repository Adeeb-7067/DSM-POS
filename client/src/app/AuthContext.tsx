import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, setAccessToken, setUnauthenticatedHandler, tryRefresh, type SessionUser } from '../lib/api';

interface AuthValue {
  user: SessionUser | null;
  ready: boolean;
  setUser: (user: SessionUser | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setUnauthenticatedHandler(() => setUser(null));
    let cancelled = false;
    tryRefresh()
      .then(async (ok) => {
        if (!ok) return null;
        return api<SessionUser>('/api/v1/auth/me');
      })
      .then((me) => {
        if (!cancelled) setUser(me);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      user,
      ready,
      setUser,
      logout: async () => {
        try {
          await api('/api/v1/auth/logout', { method: 'POST' });
        } catch {
          // The cookie is cleared locally even if the server is unreachable.
        }
        setAccessToken(null);
        setUser(null);
      },
    }),
    [user, ready],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
