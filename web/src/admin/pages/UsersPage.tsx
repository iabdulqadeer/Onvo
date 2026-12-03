import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { download } from '../../api/client';
import { int, KYC_TONE, monthYear } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import { useDebounced } from '../../api/useDebounced';
import { Empty, ErrorNote } from '../../components/states';
import { ChoiceGroup, Pill } from '../../components/ui';
import { useStaff } from '../staffAuth';

type Filter = 'all' | 'pending' | 'no2fa' | 'frozen';

interface UserRow {
  id: string;
  handle: string;
  name: string;
  email: string;
  country: string;
  kyc: string;
  twoFactor: boolean;
  orders: number;
  volumeUsd: string;
  frozen: boolean;
  createdAt: string;
}

export function UsersPage() {
  const [params, setParams] = useSearchParams();
  const filter = (params.get('filter') as Filter) || 'all';
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const { can } = useStaff();
  const { data, error } = useQuery<{ users: UserRow[]; total: number; all: number; page: number; pageSize: number }>(
    `/admin/v1/users?filter=${filter}&page=${page}${query ? `&q=${encodeURIComponent(query)}` : ''}`,
    { as: 'staff', liveOn: ['user.updated', 'stats.changed'] },
  );
  const exp = useAction(() => download('/admin/v1/users.csv', 'users.csv'));
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Users</h1>
        <label htmlFor="uq" className="sr-only">
          Search users
        </label>
        <input
          id="uq"
          className="page-search"
          placeholder="Name, email or user ID"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        {can('reports.export') && (
          <button type="button" className="btn btn--secondary" disabled={exp.busy} onClick={() => void exp.run()}>
            Export CSV
          </button>
        )}
      </div>
      <ErrorNote error={error ?? exp.error} />

      <section aria-label="User list" className="card mt-20">
        <div className="filter-bar">
          <ChoiceGroup
            variant="chips"
            label="Filter"
            value={filter}
            onChange={(f) => {
              setParams(f === 'all' ? {} : { filter: f });
              setPage(1);
            }}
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
              {data?.users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <Link to={`/admin/users/${u.handle}`} className="strong" style={{ display: 'block' }}>
                      {u.name || u.email}
                    </Link>
                    <span className="cell-sub">{u.email}</span>
                  </td>
                  <td>{u.country}</td>
                  <td>
                    <Pill tone={KYC_TONE[u.kyc] ?? 'neutral'}>{u.kyc}</Pill>
                  </td>
                  <td className={u.twoFactor ? 'text-success' : 'text-warn'} style={{ fontWeight: 500 }}>
                    {u.twoFactor ? 'On' : 'Off'}
                  </td>
                  <td className="r num">{u.orders}</td>
                  <td className="r num">{int(u.volumeUsd)} USD</td>
                  <td>
                    <Pill tone={u.frozen ? 'danger' : 'success'}>{u.frozen ? 'Frozen' : 'Active'}</Pill>
                  </td>
                  <td className="r muted">{monthYear(u.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !data.users.length && <Empty>No users match.</Empty>}
        </div>
        <div className="table-foot">
          <span>
            Showing {data?.users.length ?? 0} of {data ? int(data.total) : '…'}
            {data && data.total !== data.all ? ` (${int(data.all)} in total)` : ''}
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn--secondary btn--sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button type="button" className="btn btn--secondary btn--sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </span>
        </div>
      </section>
    </>
  );
}
