import { useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LiveBadge } from '../components/states';
import { useStaff } from './staffAuth';
import { BRAND } from '../brand';

export const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/orders', label: 'Orders' },
  { to: '/admin/users', label: 'Users' },
  { to: '/admin/partners', label: 'Partners and routing' },
  { to: '/admin/fees', label: 'Fees' },
  { to: '/admin/wallet', label: 'Wallet operations' },
  { to: '/admin/crypto', label: 'Crypto' },
  { to: '/admin/business', label: 'Business profiles' },
  { to: '/admin/compliance', label: 'Compliance' },
  { to: '/admin/staff', label: 'Staff and roles' },
  { to: '/admin/audit', label: 'Audit log' },
];

export function AdminLayout() {
  const { me, loading, signOut } = useStaff();
  const navigate = useNavigate();
  const location = useLocation();
  // Below 1024px the sidebar is a drawer opened from the top bar.
  const [open, setOpen] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);
  const firstLink = useRef<HTMLAnchorElement>(null);

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    firstLink.current?.focus();
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        menuBtn.current?.focus();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open]);

  if (loading) return null;
  if (!me) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  const current = ADMIN_NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));

  return (
    <div className="admin">
      <header className="admin-top">
        <p className="admin-side__brand">
          {BRAND} <span>{current?.label ?? 'Admin'}</span>
        </p>
        <LiveBadge as="staff" />
        <button ref={menuBtn} type="button" className="admin-top__menu" aria-expanded={open} aria-controls="admin-nav" onClick={() => setOpen(true)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          Menu
        </button>
      </header>
      <button type="button" className={`admin-scrim${open ? ' admin-scrim--open' : ''}`} aria-label="Close menu" tabIndex={-1} onClick={() => setOpen(false)} />
      <aside id="admin-nav" className={`admin-side${open ? ' admin-side--open' : ''}`}>
        <p className="admin-side__brand">
          {BRAND} <span>Admin</span>
        </p>
        <nav aria-label="Admin" className="admin-side__nav">
          {ADMIN_NAV.map((n, i) => (
            <NavLink key={n.to} to={n.to} end={n.end} ref={i === 0 ? firstLink : undefined}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="admin-side__user">
          {me.staff.name} · {me.staff.roleLabel}
          <br />
          <button
            type="button"
            className="link-btn"
            style={{ color: '#fff', padding: '8px 0', fontWeight: 600 }}
            onClick={async () => {
              await signOut();
              navigate('/admin/login');
            }}
          >
            Sign out
          </button>
          <div style={{ marginTop: 8 }}>
            <LiveBadge as="staff" />
          </div>
        </div>
      </aside>
      <main className="admin-main">
        <Outlet />
      </main>
    </div>
  );
}
