import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { profileStore, request } from '../api/client';
import { useProfileId, useQuery } from '../api/hooks';
import { userFeed } from '../api/realtime';
import type { Meta, Profile } from '../api/types';
import { useUser } from './userAuth';

interface Ctx {
  profiles: Profile[];
  current: Profile | null;
  select: (id: string) => void;
  reload: () => Promise<void>;
  meta: Meta | undefined;
  reloadMeta: () => Promise<void>;
}

const ProfileCtx = createContext<Ctx | null>(null);

/** The signed-in customer's profiles (personal, and business if they have one) and which one is in use. */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const { me } = useUser();
  const selected = useProfileId();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  // Feature and asset switches from the admin; refreshed when staff change them.
  const metaQ = useQuery<Meta>('/v1/meta', { liveOn: ['features.updated'] });
  const reloadMeta = metaQ.reload;

  const reload = useCallback(async () => {
    if (!me) {
      setProfiles([]);
      return;
    }
    try {
      const r = await request<{ profiles: Profile[] }>('/v1/profiles', { as: 'user' });
      setProfiles(r.profiles);
      const id = profileStore.get();
      if (id && !r.profiles.some((p) => p.id === id)) profileStore.set(null);
    } catch {
      /* shown where it matters */
    }
  }, [me]);

  useEffect(() => {
    void reload();
    if (!me) profileStore.set(null);
  }, [me, reload]);

  useEffect(() => {
    const offs = [userFeed.on('profile.updated', () => void reload()), userFeed.on('features.updated', () => void reloadMeta())];
    return () => offs.forEach((o) => o());
  }, [reload, reloadMeta]);

  const value = useMemo<Ctx>(() => {
    const current = profiles.find((p) => p.id === selected) ?? profiles.find((p) => p.type === 'PERSONAL') ?? null;
    return {
      profiles,
      current,
      select: (id) => profileStore.set(profiles.find((p) => p.id === id)?.type === 'PERSONAL' ? null : id),
      reload,
      meta: metaQ.data,
      reloadMeta: metaQ.reload,
    };
  }, [profiles, selected, reload, metaQ.data, metaQ.reload]);

  return <ProfileCtx.Provider value={value}>{children}</ProfileCtx.Provider>;
}

export function useProfiles() {
  const c = useContext(ProfileCtx);
  if (!c) throw new Error('useProfiles outside ProfileProvider');
  return c;
}

export const profileLabel = (p: Profile) => (p.type === 'BUSINESS' ? p.businessName || p.name : 'Personal');

/** Switch between personal and business. Hidden when there is only one profile. */
export function ProfileSwitcher({ onApply }: { onApply?: () => void }) {
  const { profiles, current, select, meta } = useProfiles();
  if (!current) return null;
  const hasBusiness = profiles.some((p) => p.type === 'BUSINESS');
  return (
    <div className="profile-switch" role="group" aria-label="Profile">
      {profiles.map((p) => (
        <button key={p.id} type="button" className="segmented__btn" aria-pressed={p.id === current.id} onClick={() => select(p.id)}>
          {profileLabel(p)}
          {p.status === 'PENDING_REVIEW' && <span className="profile-switch__tag">In review</span>}
          {p.status === 'REJECTED' && <span className="profile-switch__tag">Not approved</span>}
        </button>
      ))}
      {!hasBusiness && meta?.crypto.features.businessProfiles && onApply && (
        <button type="button" className="segmented__btn" onClick={onApply}>
          + Business
        </button>
      )}
    </div>
  );
}
