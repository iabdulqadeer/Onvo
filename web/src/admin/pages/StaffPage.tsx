import { Card, Pill } from '../../components/ui';

const ROLES = ['Support', 'Operations', 'Compliance', 'Finance', 'Admin'];

const PERMISSIONS: [string, number[]][] = [
  ['View orders and users', [1, 1, 1, 1, 1]],
  ['Resolve stuck orders', [0, 1, 0, 0, 1]],
  ['Freeze or unfreeze accounts', [0, 0, 1, 0, 1]],
  ['Clear compliance alerts', [0, 0, 1, 0, 1]],
  ['Approve large withdrawals', [0, 0, 0, 1, 1]],
  ['Edit fees and routing', [0, 1, 0, 1, 1]],
  ['Manage staff and roles', [0, 0, 0, 0, 1]],
  ['Export reports', [0, 1, 1, 1, 1]],
];

const STAFF = [
  { name: 'Lena Okafor', email: 'lena@[company].com', role: 'Operations', tf: 'Authenticator', last: 'Now', active: true },
  { name: 'Ade Kumar', email: 'ade@[company].com', role: 'Compliance', tf: 'Security key', last: '5 min ago', active: true },
  { name: 'Rita Banda', email: 'rita@[company].com', role: 'Finance', tf: 'Security key', last: '1 h ago', active: true },
  { name: 'Omar Haddad', email: 'omar@[company].com', role: 'Support', tf: 'Authenticator', last: 'Yesterday', active: true },
  { name: 'New invite', email: 'sam@[company].com', role: 'Support', tf: null, last: 'Never', active: false },
];

export function StaffPage() {
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Staff and roles</h1>
        <button type="button" className="btn btn--primary">
          Invite staff member
        </button>
      </div>

      <Card head="bar" title="Staff" labelledBy="people" className="mt-20">
        <div className="table-wrap">
          <table className="table table--dense" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">2FA</th>
                <th scope="col">Last active</th>
                <th scope="col">Status</th>
                <th scope="col" className="r">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {STAFF.map((s) => (
                <tr key={s.email}>
                  <td>
                    <span style={{ display: 'block', fontWeight: 600 }}>{s.name}</span>
                    <span className="cell-sub">{s.email}</span>
                  </td>
                  <td>{s.role}</td>
                  <td style={{ fontWeight: 500 }} className={s.tf ? 'text-success' : 'text-warn'}>
                    {s.tf ?? 'Not set up'}
                  </td>
                  <td style={{ color: 'var(--ink-2)' }}>{s.last}</td>
                  <td>
                    <Pill tone={s.active ? 'success' : 'neutral'}>{s.active ? 'Active' : 'Invited'}</Pill>
                  </td>
                  <td className="r">
                    <a href="#" style={{ fontWeight: 600, fontSize: 13, padding: '8px 0' }}>
                      Edit
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card head="bar" title="What each role can do" sub="Changes need a second admin to approve." labelledBy="perms" className="mt-20">
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th scope="col">Permission</th>
                {ROLES.map((r) => (
                  <th key={r} scope="col" className="c">
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSIONS.map(([label, cells]) => (
                <tr key={label}>
                  <th scope="row" style={{ padding: '10px 16px', color: 'var(--ink)', fontSize: 14, fontWeight: 500 }}>
                    {label}
                  </th>
                  {cells.map((on, i) => (
                    <td key={ROLES[i]} className="c" style={{ padding: '10px 8px' }}>
                      <input type="checkbox" className="checkbox" defaultChecked={!!on} aria-label={`${label} · ${ROLES[i]}`} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
