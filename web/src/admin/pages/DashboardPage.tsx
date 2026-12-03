import { useState } from 'react';
import { Link } from 'react-router-dom';
import { int, num } from '../../api/format';
import { useQuery } from '../../api/hooks';
import { Icon } from '../../components/Icon';
import { ErrorNote, LiveBadge, Skel } from '../../components/states';
import { Bar, Card, ChoiceGroup } from '../../components/ui';

type Period = 'today' | '7d' | '30d';

interface Dashboard {
  kpis: { orders: number; completed: number; completionRate: number; volumeUsd: string; revenueUsd: string; stuck: number };
  shares: { partnerId: string; name: string; pct: number }[];
  attention: { stuckOrders: number; pendingWithdrawals: number; openAlerts: number; kycPending: number };
  float: { asset: string; label: string; hot: string; pct: number; low: boolean }[];
  countries: { code: string; name: string; orders: number; volumeUsd: string }[];
}

export function DashboardPage() {
  const [period, setPeriod] = useState<Period>('today');
  const { data, error } = useQuery<Dashboard>(`/admin/v1/dashboard?period=${period}`, { as: 'staff', liveOn: ['stats.changed'] });

  const kpis = data && [
    { label: 'Volume', value: `${int(data.kpis.volumeUsd)} USD`, note: 'Completed orders only' },
    { label: 'Orders', value: int(data.kpis.orders), note: `${int(data.kpis.completed)} completed` },
    { label: 'Completion rate', value: `${data.kpis.completionRate}%`, note: 'Of orders that reached payment' },
    { label: 'Platform revenue', value: `${num(data.kpis.revenueUsd)} USD`, note: 'Platform fee on completed orders' },
  ];
  const attention = data && [
    { count: data.attention.stuckOrders, label: 'Orders stuck over 15 minutes', to: '/admin/orders?filter=stuck', tone: 'warn' },
    { count: data.attention.pendingWithdrawals, label: 'Withdrawals waiting for approval', to: '/admin/wallet', tone: 'warn' },
    { count: data.attention.openAlerts, label: 'Open compliance alerts', to: '/admin/compliance', tone: 'danger' },
    { count: data.attention.kycPending, label: 'KYC reviews pending', to: '/admin/users?filter=pending', tone: 'neutral' },
  ];

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Dashboard</h1>
        <LiveBadge as="staff" />
        <ChoiceGroup
          variant="segmented"
          label="Period"
          value={period}
          onChange={setPeriod}
          choices={[
            { id: 'today', label: 'Today' },
            { id: '7d', label: '7 days' },
            { id: '30d', label: '30 days' },
          ]}
        />
      </div>
      <ErrorNote error={error} />
      <Readiness />

      <div className="kpis" style={{ ['--min' as string]: '190px' }}>
        {(kpis ?? Array.from({ length: 4 }, (_, i) => ({ label: ['Volume', 'Orders', 'Completion rate', 'Platform revenue'][i]!, value: '', note: '' }))).map((k) => (
          <div key={k.label} className="kpi">
            <p className="kpi__label">{k.label}</p>
            <p className="kpi__value">{k.value || <Skel w={110} />}</p>
            <p className="kpi__note">{k.note}</p>
          </div>
        ))}
      </div>

      <div className="grid-auto" style={{ ['--min' as string]: '340px' }}>
        <Card title="Volume by partner" sub="Share of completed volume" labelledBy="by-partner">
          <div style={{ marginTop: 4 }}>
            {data?.shares.map((s) => (
              <div key={s.partnerId} className="share-row">
                <span style={{ fontWeight: 500 }}>{s.name}</span>
                <Bar pct={`${s.pct}%`} />
                <span className="num" style={{ textAlign: 'right' }}>
                  {s.pct}%
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Needs attention" labelledBy="attention">
          {attention?.map((a) => (
            <Link key={a.label} to={a.to} className="list-row" style={{ padding: '11px 0' }}>
              <span className={`count-badge tone-${a.count ? a.tone : 'neutral'}`}>{a.count}</span>
              <span className="list-row__main">{a.label}</span>
              <Icon name="chevronRight" size={16} strokeWidth={2.4} color="var(--subtle)" />
            </Link>
          ))}
        </Card>

        <Card title="Hot wallet float" sub="Against the daily limit set in Wallet operations" labelledBy="float">
          {data?.float.map((f) => (
            <div key={f.asset} style={{ padding: '7px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <span style={{ fontWeight: 500 }}>{f.label}</span>
                <span className="num">{num(f.hot, f.asset === 'BTC' ? 2 : 0)}</span>
              </div>
              <span style={{ display: 'block', marginTop: 6 }}>
                <Bar pct={`${Math.min(100, f.pct)}%`} low={f.low} />
              </span>
              <span className={f.low ? 'text-warn' : 'text-muted'} style={{ display: 'block', marginTop: 4, fontSize: 12.5 }}>
                {f.low ? 'Low: top up from cold storage' : `${f.pct}% of daily limit`}
              </span>
            </div>
          ))}
        </Card>

        <Card title="Top countries" labelledBy="countries">
          <table className="table" style={{ marginTop: 4 }}>
            <thead>
              <tr>
                <th scope="col" style={{ padding: '6px 0' }}>Country</th>
                <th scope="col" className="r" style={{ padding: '6px 0' }}>Orders</th>
                <th scope="col" className="r" style={{ padding: '6px 0' }}>Volume</th>
              </tr>
            </thead>
            <tbody>
              {data?.countries.map((c) => (
                <tr key={c.code}>
                  <td style={{ padding: '9px 0' }}>{c.name}</td>
                  <td className="r num" style={{ padding: '9px 0' }}>{int(c.orders)}</td>
                  <td className="r num" style={{ padding: '9px 0' }}>{int(c.volumeUsd)} USD</td>
                </tr>
              ))}
              {data && !data.countries.length && (
                <tr>
                  <td colSpan={3} className="muted" style={{ padding: '9px 0' }}>
                    No completed orders in this period yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}

interface ReadinessData {
  production: boolean;
  providers: Record<string, string>;
  livePartners: string[];
  problems: string[];
}

/** What still keeps this deployment from serving real customers. Hidden once everything is live. */
function Readiness() {
  const { data } = useQuery<ReadinessData>('/admin/v1/system/readiness', { as: 'staff' });
  if (!data || !data.problems.length) return null;
  return (
    <Card title={data.production ? 'Setup problems' : 'Before you go live'} sub="This deployment is not ready for real customers yet." labelledBy="ready" className="mt-20">
      <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 14, lineHeight: 1.6 }}>
        {data.problems.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      <p className="cell-sub" style={{ marginTop: 8 }}>
        Providers now: {Object.entries(data.providers).map(([k, v]) => `${k} ${v}`).join(' · ')}. Keys go in the server's environment file; see DEPLOY.md.
      </p>
    </Card>
  );
}
