import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { profileStore, request, type Principal } from './client';
import { publicFeed, staffFeed, userFeed } from './realtime';

const feedFor = (p?: Principal) => (p === 'staff' ? staffFeed : p === 'user' ? userFeed : publicFeed);

export interface Query<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  reload: () => Promise<void>;
  setData: (fn: (d: T | undefined) => T | undefined) => void;
}

/**
 * Fetch a path and keep it fresh: refetches when any of `liveOn` events
 * arrive on the realtime feed (debounced) and after a reconnect.
 */
export function useQuery<T>(path: string | null, opts: { as?: Principal; liveOn?: string[] } = {}): Query<T> {
  const [data, setDataState] = useState<T>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);
  const live = (opts.liveOn ?? []).join(',');
  // Customer data belongs to the selected profile: refetch when it changes.
  const profile = useProfileId();
  const profileKey = opts.as === 'user' ? profile : null;

  const reload = useCallback(async () => {
    if (!path) return;
    const n = ++seq.current;
    try {
      const d = await request<T>(path, { as: opts.as });
      if (n === seq.current) {
        setDataState(d);
        setError(undefined);
      }
    } catch (e) {
      if (n === seq.current) setError(e);
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, opts.as, profileKey]);

  useEffect(() => {
    setLoading(!!path);
    void reload();
  }, [reload, path]);

  useEffect(() => {
    if (!live || !path) return;
    const feed = feedFor(opts.as);
    let t: ReturnType<typeof setTimeout> | null = null;
    const bump = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => void reload(), 250);
    };
    const offs = [...live.split(','), 'connected'].map((ev) => feed.on(ev, bump));
    return () => {
      if (t) clearTimeout(t);
      offs.forEach((o) => o());
    };
  }, [live, path, opts.as, reload]);

  const setData = useCallback((fn: (d: T | undefined) => T | undefined) => setDataState((d) => fn(d)), []);
  return { data, error, loading, reload, setData };
}

export function useProfileId() {
  return useSyncExternalStore(profileStore.subscribe, profileStore.get, () => null);
}

/** Subscribe to one realtime event type. */
export function useFeedEvent(p: Principal | undefined, type: string, handler: (data: any) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => feedFor(p).on(type, (d) => ref.current(d)), [p, type]);
}

export function useFeedStatus(p?: Principal) {
  const feed = feedFor(p);
  const [c, setC] = useState(feed.connected);
  useEffect(() => {
    setC(feed.connected);
    return feed.onStatus(setC);
  }, [feed]);
  return c;
}

/** Run an action with busy and error state. */
export function useAction<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const run = useCallback(
    async (...args: A): Promise<R | undefined> => {
      setBusy(true);
      setError(undefined);
      try {
        return await fn(...args);
      } catch (e) {
        setError(e);
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [fn],
  );
  return { run, busy, error, setError };
}
