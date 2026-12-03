import { NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LiveBadge } from '../components/states';
import { useStaff } from './staffAuth';

export const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/orders', label: 'Orders' },
  { to: '/admin/users', label: 'Users' },
  { to: '/admin/partners', label: 'Partners and routing' },
  { to: '/admin/fees', label: 'Fees' },
  { to: '/admin/wallet', label: 'Wallet operations' },
  { to: '/admin/compliance', label: 'Compliance' },
  { to: '/admin/staff', label: 'Staff and roles' },
  { to: '/admin/audit', label: 'Audit log' },
];

export function AdminLayout() {
  const { me, loading, signOut } = useStaff();
  const navigate = useNavigate();
  const location = useLocation();
  if (loading) return null;
  if (!me) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;

  return (
    <div className="admin">
      <aside className="admin-side">
        <p className="admin-side__brand">
          [BRAND] <span>Admin</span>
        </p>
        <nav aria-label="Admin" className="admin-side__nav">
          {ADMIN_NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end}>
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
      <div className="admin-main">
        <Outlet />
      </div>
    </div>
  );
}
