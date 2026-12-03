import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useUser } from './userAuth';

/** Sends signed-out visitors to sign-in and back here afterwards. */
export function RequireUser({ children }: { children: ReactNode }) {
  const { me, loading } = useUser();
  const loc = useLocation();
  if (loading) return <p className="container page text-muted">Loading…</p>;
  if (!me) return <Navigate to={`/signin?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (!me.emailVerified) return <Navigate to={`/signup?verify=1&next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <>{children}</>;
}
