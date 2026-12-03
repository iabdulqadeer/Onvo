import { useState } from 'react';
import { download, request } from '../../api/client';
import { dayTime } from '../../api/format';
import { useAction, useFeedEvent, useQuery } from '../../api/hooks';
import { useDebounced } from '../../api/useDebounced';
import { Empty, ErrorNote, LiveBadge } from '../../components/states';
import { ChoiceGroup } from '../../components/ui';
import { useStaff } from '../staffAuth';

type Filter = 'all' | 'orders' | 'wallet' | 'compliance' | 'config' | 'access';
interface Entry {
  id: string;
  at: string;
  who: string;
  category: Filter;
  action: string;
  target: string;
  change: string;
  ip: string;
}

export function AuditPage() {
  const { can } = useStaff();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const path = `/admin/v1/audit?category=${filter}${query ? `&q=${encodeURIComponent(query)}` : ''}`;
  const { data, error, setData } = useQuery<{ entries: Entry[]; nextBefore: string | null }>(path, { as: 'staff' });
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  // New entries stream in at the top.
  useFeedEvent('staff', 'audit.created', (e: Entry) => {
    if (query || (filter !== 'all' && e.category !== filter)) return;
    setData((d) => d && (d.entries.some((x) => x.id === e.id) ? d : { ...d, entries: [e, ...d.entries] }));
    setFresh((s) => new Set(s).add(e.id));
  });
  const more = useAction(async () => {
    const r = await request<{ entries: Entry[]; nextBefore: string | null }>(`${path}&before=${data!.nextBefore}`, { as: 'staff' });
    setData((d) => d && { entries: [...d.entries, ...r.entries], nextBefore: r.nextBefore });
  });
  const exp = useAction(() => download(`/admin/v1/audit.csv?category=${filter}${query ? `&q=${encodeURIComponent(query)}` : ''}`, 'audit-log.csv'));

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Audit log</h1>
        <LiveBadge as="staff" />
        <label htmlFor="aq" className="sr-only">
          Search the log
        </label>
        <input id="aq" className="page-search" style={{ flexBasis: 300 }} placeholder="Staff, order, user or IP" value={q} onChange={(e) => setQ(e.target.value)} />
        {can('reports.export') && (
          <button type="button" className="btn btn--secondary" disabled={exp.busy} onClick={() => void exp.run()}>
            Export CSV
          </button>
        )}
      </div>
      <p className="page-desc">Every staff sign-in and change, kept read-only. Entries cannot be edited or deleted.</p>
      <ErrorNote error={error ?? exp.error ?? more.error} />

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
              {data?.entries.map((r) => (
                <tr key={r.id} className={fresh.has(r.id) ? 'flash' : undefined}>
                  <td className="num" style={{ color: 'var(--ink-2)', whiteSpace: 'nowrap' }}>
                    {dayTime(r.at)}
                  </td>
                  <td style={{ fontWeight: 500 }}>{r.who}</td>
                  <td>
                    <span className="code-tag">{r.action}</span>
                  </td>
                  <td>{r.target}</td>
                  <td style={{ color: 'var(--ink-2)' }}>{r.change}</td>
                  <td className="mono muted">{r.ip || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !data.entries.length && <Empty>No entries match.</Empty>}
        </div>
        {data?.nextBefore && (
          <div className="table-foot">
            <span />
            <button type="button" className="btn btn--secondary btn--sm" disabled={more.busy} onClick={() => void more.run()}>
              Load older entries
            </button>
          </div>
        )}
      </section>
    </>
  );
}
