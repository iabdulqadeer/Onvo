import { useState } from 'react';
import { ChoiceGroup } from '../../components/ui';

type Category = 'orders' | 'wallet' | 'compliance' | 'config' | 'access';
type Filter = 'all' | Category;

const ENTRIES: { t: string; who: string; cat: Category; action: string; target: string; change: string; ip: string }[] = [
  { t: 'Today 14:34', who: 'Lena Okafor', cat: 'orders', action: 'order.resolve', target: 'R-20412', change: 'Needs review → Crypto sent', ip: '203.0.113.24' },
  { t: 'Today 14:12', who: 'Rita Banda', cat: 'wallet', action: 'withdrawal.approve', target: 'l.novak@example.com', change: '8,500.00 USDT approved', ip: '203.0.113.31' },
  { t: 'Today 13:50', who: 'Ade Kumar', cat: 'compliance', action: 'user.freeze', target: 'm.dube@example.com', change: 'Active → Frozen', ip: '203.0.113.40' },
  { t: 'Today 13:02', who: 'Lena Okafor', cat: 'config', action: 'partner.disable', target: 'Ramp', change: 'Routing on → off', ip: '203.0.113.24' },
  { t: 'Today 11:45', who: 'Rita Banda', cat: 'config', action: 'fee.update', target: 'Germany · Card · Buy', change: '0.50% → 0.60%', ip: '203.0.113.31' },
  { t: 'Today 09:01', who: 'Lena Okafor', cat: 'access', action: 'staff.login', target: 'Admin panel', change: '2FA passed', ip: '203.0.113.24' },
  { t: 'Today 08:58', who: 'Unknown', cat: 'access', action: 'staff.login_failed', target: 'lena@[company].com', change: 'Wrong password', ip: '198.51.100.7' },
  { t: 'Yesterday 17:20', who: 'Ade Kumar', cat: 'compliance', action: 'alert.clear', target: 'Alert A-1180', change: 'Open → Cleared', ip: '203.0.113.40' },
  { t: 'Yesterday 16:05', who: 'Admin', cat: 'access', action: 'staff.invite', target: 'sam@[company].com', change: 'Role: Support', ip: '203.0.113.10' },
];

export function AuditPage() {
  const [filter, setFilter] = useState<Filter>('all');
  const rows = ENTRIES.filter((r) => filter === 'all' || r.cat === filter);

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Audit log</h1>
        <label htmlFor="aq" className="sr-only">
          Search the log
        </label>
        <input id="aq" className="page-search" style={{ flexBasis: 300 }} placeholder="Staff, order, user or IP" />
        <button type="button" className="btn btn--secondary">
          Export CSV
        </button>
      </div>
      <p className="page-desc">Every staff sign-in and change, kept read-only. Entries cannot be edited or deleted.</p>

      <section aria-label="Log entries" className="card mt-20">
        <div className="filter-bar">
          <ChoiceGroup
            variant="chips"
            label="Filter"
            value={filter}
            onChange={setFilter}
            choices={[
              { id: 'all', label: 'All' },
              { id: 'orders', label: 'Orders' },
              { id: 'wallet', label: 'Wallet' },
              { id: 'compliance', label: 'Compliance' },
              { id: 'config', label: 'Fees and routing' },
              { id: 'access', label: 'Sign-ins and staff' },
            ]}
          />
        </div>
        <div className="table-wrap">
          <table className="table table--dense" style={{ minWidth: 900 }}>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Staff</th>
                <th scope="col">Action</th>
                <th scope="col">Target</th>
                <th scope="col">Change</th>
                <th scope="col">IP address</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.t}-${r.action}`}>
                  <td className="num" style={{ color: 'var(--ink-2)', whiteSpace: 'nowrap' }}>
                    {r.t}
                  </td>
                  <td style={{ fontWeight: 500 }}>{r.who}</td>
                  <td>
                    <span className="code-tag">{r.action}</span>
                  </td>
                  <td>{r.target}</td>
                  <td style={{ color: 'var(--ink-2)' }}>{r.change}</td>
                  <td className="mono muted">{r.ip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
