import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, Card, KvRow, Pill } from '../../components/ui';

type Tab = 'overview' | 'orders' | 'security';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'orders', label: 'Orders' },
  { id: 'security', label: 'Security' },
];

const KYC = [
  ['Level', 'Level 2'],
  ['Verified by', '[KYC VENDOR]'],
  ['Document', 'Passport'],
  ['Reviewed', '14 Mar 2026'],
];
const LIMITS = [
  { k: 'Daily buy', v: '2,000 / 5,000 USD', pct: '40%' },
  { k: 'Daily sell', v: '0 / 5,000 USD', pct: '0%' },
  { k: 'Daily withdrawal', v: '250 / 3,000 USD', pct: '8%' },
];
const BALANCES = [
  ['USDT (TRC20)', '1,204.30'],
  ['USDC (ERC20)', '0.00'],
  ['BTC', '0.01200'],
];
const ORDERS = [
  { id: 'R-20412', type: 'Buy', amount: '2,000.00 USD', partner: 'Transak', status: 'Needs review', date: 'Today' },
  { id: 'R-19876', type: 'Sell', amount: '600.00 USDT', partner: 'MoonPay', status: 'Completed', date: '22 Nov' },
  { id: 'R-19302', type: 'Buy', amount: '1,000.00 USD', partner: 'Banxa', status: 'Completed', date: '9 Nov' },
  { id: 'R-18744', type: 'Buy', amount: '500.00 USD', partner: 'Transak', status: 'Completed', date: '28 Oct' },
];
const DEVICES = [
  { name: 'iPhone 15 · app', where: 'Manila · active now' },
  { name: 'Chrome on Windows', where: 'Manila · 2 days ago' },
];
const ADDRESSES = [
  { name: 'Hardware wallet', addr: 'TQ7m…8kLp · TRC20' },
  { name: 'Exchange deposit', addr: 'bc1q…r4x2 · BTC' },
];

export function UserDetailPage() {
  const [tab, setTab] = useState<Tab>('overview');
  const [frozen, setFrozen] = useState(false);

  return (
    <>
      <nav aria-label="Breadcrumb" className="breadcrumb">
        <Link to="/admin/users">Users</Link> / Paolo Reyes
      </nav>
      <div className="page-head page-head--tight">
        <span aria-hidden="true" className="avatar">
          PR
        </span>
        <div style={{ flex: '1 1 240px' }}>
          <h1 className="page-title" style={{ fontSize: 26 }}>
            Paolo Reyes
          </h1>
          <p style={{ marginTop: 2, fontSize: 13 }} className="muted">
            p.reyes@example.com · Philippines · joined Mar 2026
          </p>
        </div>
        <Pill tone={frozen ? 'danger' : 'success'} size="lg">
          {frozen ? 'Frozen' : 'Active'}
        </Pill>
        <button type="button" className="btn btn--secondary" style={{ minHeight: 42, padding: '0 14px' }}>
          Reset 2FA
        </button>
        <button type="button" className="btn btn--secondary" style={{ minHeight: 42, padding: '0 14px' }}>
          Change limits
        </button>
        <button
          type="button"
          className={`btn ${frozen ? 'btn--secondary' : 'btn--danger'}`}
          style={{ minHeight: 42, padding: '0 14px' }}
          onClick={() => setFrozen(!frozen)}
        >
          {frozen ? 'Unfreeze account' : 'Freeze account'}
        </button>
      </div>

      <div role="tablist" aria-label="User sections" className="tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="tab" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid-auto" style={{ ['--min' as string]: '300px' }}>
          <Card title="Identity (KYC)" labelledBy="kyc">
            {KYC.map(([k, v]) => (
              <div key={k} className="kv-row">
                <span className="muted">{k}</span>
                <span style={{ fontWeight: 500, textAlign: 'right' }}>{v}</span>
              </div>
            ))}
          </Card>
          <Card title="Limits" labelledBy="limits">
            {LIMITS.map((l) => (
              <div key={l.k} style={{ padding: '9px 0', borderTop: '1px solid var(--line-soft)', fontSize: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="muted">{l.k}</span>
                  <span className="num">{l.v}</span>
                </div>
                <span style={{ display: 'block', marginTop: 6 }}>
                  <Bar pct={l.pct} />
                </span>
              </div>
            ))}
          </Card>
          <Card title="In-app wallet" labelledBy="bal">
            {BALANCES.map(([k, v]) => (
              <KvRow key={k} k={k} v={<span className="num">{v}</span>} />
            ))}
            <p style={{ marginTop: 8, fontSize: 12.5 }} className="muted">
              From the ledger. Last reconciled 06:00 today.
            </p>
          </Card>
        </div>
      )}

      {tab === 'orders' && (
        <section aria-label="Orders" className="card mt-20 table-wrap">
          <table className="table table--dense" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Type</th>
                <th scope="col" className="r">Amount</th>
                <th scope="col">Partner</th>
                <th scope="col">Status</th>
                <th scope="col" className="r">Date</th>
              </tr>
            </thead>
            <tbody>
              {ORDERS.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link to={`/admin/orders/${o.id}`} className="strong">
                      {o.id}
                    </Link>
                  </td>
                  <td>{o.type}</td>
                  <td className="r num">{o.amount}</td>
                  <td>{o.partner}</td>
                  <td>{o.status}</td>
                  <td className="r muted">{o.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'security' && (
        <div className="grid-auto" style={{ ['--min' as string]: '300px' }}>
          <Card title="Devices and sessions" labelledBy="dev">
            {DEVICES.map((d) => (
              <div key={d.name} className="list-row">
                <span className="list-row__main">
                  <span style={{ display: 'block', fontWeight: 500 }}>{d.name}</span>
                  <span className="list-row__sub">{d.where}</span>
                </span>
                <button type="button" className="btn btn--secondary btn--sm" style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5 }}>
                  Sign out
                </button>
              </div>
            ))}
          </Card>
          <Card title="Saved withdrawal addresses" labelledBy="addr">
            {ADDRESSES.map((a) => (
              <div key={a.name} style={{ padding: '10px 0', borderTop: '1px solid var(--line-soft)', fontSize: 14 }}>
                <span style={{ display: 'block', fontWeight: 500 }}>{a.name}</span>
                <span className="mono muted" style={{ display: 'block', marginTop: 2 }}>
                  {a.addr}
                </span>
              </div>
            ))}
          </Card>
        </div>
      )}
    </>
  );
}
