import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { Bar, Card, ChoiceGroup } from '../../components/ui';

type Period = 'today' | '7d' | '30d';

const KPIS = [
  { label: 'Volume', value: '412,600 USD', note: 'Completed orders only' },
  { label: 'Orders', value: '1,284', note: '1,186 completed' },
  { label: 'Completion rate', value: '92.4%', note: 'Of orders that reached payment' },
  { label: 'Platform revenue', value: '[REVENUE]', note: 'Platform fee + partner share' },
];

const SHARES = [
  { name: 'Transak', pct: '41%' },
  { name: 'MoonPay', pct: '32%' },
  { name: 'Banxa', pct: '19%' },
  { name: 'Ramp', pct: '8%' },
];

const ATTENTION = [
  { count: '7', label: 'Orders stuck over 15 minutes', to: '/admin/orders', tone: 'warn' },
  { count: '3', label: 'Withdrawals waiting for approval', to: '/admin/wallet', tone: 'warn' },
  { count: '5', label: 'Open compliance alerts', to: '/admin/compliance', tone: 'danger' },
  { count: '12', label: 'KYC reviews pending', to: '/admin/users', tone: 'neutral' },
];

const FLOAT = [
  { asset: 'USDT (TRC20)', amount: '38,200', pct: '76%', note: '76% of daily limit', low: false },
  { asset: 'USDC (ERC20)', amount: '9,450', pct: '19%', note: 'Low: top up from cold storage', low: true },
  { asset: 'BTC', amount: '0.84', pct: '56%', note: '56% of daily limit', low: false },
];

const COUNTRIES = [
  { name: 'Germany', orders: '214', volume: '71,300 USD' },
  { name: 'United Kingdom', orders: '188', volume: '64,900 USD' },
  { name: 'Nigeria', orders: '161', volume: '38,200 USD' },
  { name: 'Brazil', orders: '140', volume: '29,800 USD' },
  { name: 'Philippines', orders: '122', volume: '21,400 USD' },
];

export function DashboardPage() {
  const [period, setPeriod] = useState<Period>('today');
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Dashboard</h1>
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

      <div className="kpis" style={{ ['--min' as string]: '190px' }}>
        {KPIS.map((k) => (
          <div key={k.label} className="kpi">
            <p className="kpi__label">{k.label}</p>
            <p className="kpi__value">{k.value}</p>
            <p className="kpi__note">{k.note}</p>
          </div>
        ))}
      </div>

      <div className="grid-auto" style={{ ['--min' as string]: '340px' }}>
        <Card title="Volume by partner" sub="Share of completed volume" labelledBy="by-partner">
          <div style={{ marginTop: 4 }}>
            {SHARES.map((s) => (
              <div key={s.name} className="share-row">
                <span style={{ fontWeight: 500 }}>{s.name}</span>
                <Bar pct={s.pct} />
                <span className="num" style={{ textAlign: 'right' }}>
                  {s.pct}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Needs attention" labelledBy="attention">
          {ATTENTION.map((a) => (
            <Link key={a.label} to={a.to} className="list-row" style={{ padding: '11px 0' }}>
              <span className={`count-badge tone-${a.tone}`}>{a.count}</span>
              <span className="list-row__main">{a.label}</span>
              <Icon name="chevronRight" size={16} strokeWidth={2.4} color="var(--subtle)" />
            </Link>
          ))}
        </Card>

        <Card title="Hot wallet float" sub="Against the daily limit set in Wallet operations" labelledBy="float">
          {FLOAT.map((f) => (
            <div key={f.asset} style={{ padding: '7px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <span style={{ fontWeight: 500 }}>{f.asset}</span>
                <span className="num">{f.amount}</span>
              </div>
              <span style={{ display: 'block', marginTop: 6 }}>
                <Bar pct={f.pct} low={f.low} />
              </span>
              <span className={f.low ? 'text-warn' : 'text-muted'} style={{ display: 'block', marginTop: 4, fontSize: 12.5 }}>
                {f.note}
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
              {COUNTRIES.map((c) => (
                <tr key={c.name}>
                  <td style={{ padding: '9px 0' }}>{c.name}</td>
                  <td className="r num" style={{ padding: '9px 0' }}>{c.orders}</td>
                  <td className="r num" style={{ padding: '9px 0' }}>{c.volume}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
