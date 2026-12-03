import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChoiceGroup, Pill } from '../../components/ui';
import { CUSTOMERS, KYC_TONE } from '../../data/admin';

type Filter = 'all' | 'pending' | 'no2fa' | 'frozen';

export function UsersPage() {
  const [filter, setFilter] = useState<Filter>('all');
  const rows = CUSTOMERS.filter(
    (u) =>
      filter === 'all' ||
      (filter === 'pending' && u.kyc === 'Pending review') ||
      (filter === 'frozen' && u.frozen) ||
      (filter === 'no2fa' && !u.twoFactor),
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Users</h1>
        <label htmlFor="uq" className="sr-only">
          Search users
        </label>
        <input id="uq" className="page-search" placeholder="Name, email or user ID" />
        <button type="button" className="btn btn--secondary">
          Export CSV
        </button>
      </div>

      <section aria-label="User list" className="card mt-20">
        <div className="filter-bar">
          <ChoiceGroup
            variant="chips"
            label="Filter"
            value={filter}
            onChange={setFilter}
            choices={[
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'KYC pending' },
              { id: 'no2fa', label: '2FA off' },
              { id: 'frozen', label: 'Frozen' },
            ]}
          />
        </div>
        <div className="table-wrap">
          <table className="table table--dense" style={{ minWidth: 860 }}>
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Country</th>
                <th scope="col">KYC</th>
                <th scope="col">2FA</th>
                <th scope="col" className="r">Orders</th>
                <th scope="col" className="r">Volume, 30 days</th>
                <th scope="col">Account</th>
                <th scope="col" className="r">Joined</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.email}>
                  <td>
                    <Link to={`/admin/users/${u.email.split('@')[0]}`} className="strong" style={{ display: 'block' }}>
                      {u.name}
                    </Link>
                    <span className="cell-sub">{u.email}</span>
                  </td>
                  <td>{u.country}</td>
                  <td>
                    <Pill tone={KYC_TONE[u.kyc]}>{u.kyc}</Pill>
                  </td>
                  <td className={u.twoFactor ? 'text-success' : 'text-warn'} style={{ fontWeight: 500 }}>
                    {u.twoFactor ? 'On' : 'Off'}
                  </td>
                  <td className="r num">{u.orders}</td>
                  <td className="r num">{u.volume}</td>
                  <td>
                    <Pill tone={u.frozen ? 'danger' : 'success'}>{u.frozen ? 'Frozen' : 'Active'}</Pill>
                  </td>
                  <td className="r muted">{u.joined}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-foot">
          <span>Showing {rows.length} of [TOTAL USERS]</span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn--secondary btn--sm">
              Previous
            </button>
            <button type="button" className="btn btn--secondary btn--sm">
              Next
            </button>
          </span>
        </div>
      </section>
    </>
  );
}
