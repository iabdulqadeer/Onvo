import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { request, tokens } from '../api/client';
import { publicFeed, userFeed } from '../api/realtime';
import type { Me } from '../api/types';

interface Ctx {
  me: Me | null;
  loading: boolean;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const UserCtx = createContext<Ctx | null>(null);

export function UserProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!tokens.get('user')) {
      setMe(null);
      setLoading(false);
      return;
    }
    try {
      setMe((await request<{ user: Me }>('/v1/me', { as: 'user' })).user);
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const off = tokens.onChange((p) => p === 'user' && void reload());
    const offUser = userFeed.on('user.updated', (u: Me) => setMe(u));
    return () => {
      off();
      offUser();
    };
  }, [reload]);

  useEffect(() => {
    if (me) {
      userFeed.start();
      publicFeed.stop();
    } else {
      userFeed.stop();
      publicFeed.start();
    }
  }, [me]);

  const signOut = useCallback(async () => {
    try {
      await request('/v1/auth/logout', { as: 'user', method: 'POST' });
    } catch {
      /* ignore */
    }
    tokens.set('user', null);
  }, []);

  return <UserCtx.Provider value={{ me, loading, reload, signOut }}>{children}</UserCtx.Provider>;
}

export function useUser() {
  const c = useContext(UserCtx);
  if (!c) throw new Error('useUser outside UserProvider');
  return c;
}
