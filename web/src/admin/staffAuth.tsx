import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { request, tokens } from '../api/client';
import { staffFeed } from '../api/realtime';

export interface StaffMe {
  staff: { id: string; email: string; name: string; role: string; roleLabel: string };
  permissions: string[];
}

interface Ctx {
  me: StaffMe | null;
  loading: boolean;
  can: (perm: string) => boolean;
  reload: () => Promise<void>;
  signOut: () => Promise<void>;
}

const StaffCtx = createContext<Ctx | null>(null);

export function StaffProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<StaffMe | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!tokens.get('staff')) {
      setMe(null);
      setLoading(false);
      return;
    }
    try {
      setMe(await request<StaffMe>('/admin/v1/auth/me', { as: 'staff' }));
    } catch {
      setMe(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
    const off = tokens.onChange((p) => {
      if (p === 'staff' && !tokens.get('staff')) setMe(null);
    });
    const offPerm = staffFeed.on('permissions.changed', () => void reload());
    const offStaff = staffFeed.on('staff.updated', () => void reload());
    return () => {
      off();
      offPerm();
      offStaff();
    };
  }, [reload]);

  useEffect(() => {
    if (me) staffFeed.start();
    else staffFeed.stop();
  }, [me]);

  const signOut = useCallback(async () => {
    try {
      await request('/admin/v1/auth/logout', { as: 'staff', method: 'POST' });
    } catch {
      /* already signed out */
    }
    tokens.set('staff', null);
    setMe(null);
  }, []);

  const can = useCallback((perm: string) => !!me?.permissions.includes(perm), [me]);
  return <StaffCtx.Provider value={{ me, loading, can, reload, signOut }}>{children}</StaffCtx.Provider>;
}

export function useStaff() {
  const c = useContext(StaffCtx);
  if (!c) throw new Error('useStaff outside StaffProvider');
  return c;
}
