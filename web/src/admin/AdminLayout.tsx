import { NavLink, Outlet, Link } from 'react-router-dom';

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
          Lena Okafor · Operations
          <br />
          <Link to="/admin/login">Sign out</Link>
        </div>
      </aside>
      <div className="admin-main">
        <Outlet />
      </div>
    </div>
  );
}
