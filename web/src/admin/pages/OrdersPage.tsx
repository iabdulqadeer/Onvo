import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, ChoiceGroup, Pill, Switch } from '../../components/ui';
import { DEFAULT_PAUSED, ORDERS, ORDER_STATUS_TONE, PARTNERS } from '../../data/admin';

type Filter = 'all' | 'review' | 'failed';

export function OrdersPage() {
  const [filter, setFilter] = useState<Filter>('all');
  const [paused, setPaused] = useState(DEFAULT_PAUSED);
  const orders = ORDERS.filter(
    (o) => filter === 'all' || (filter === 'review' && o.status === 'Needs review') || (filter === 'failed' && o.status === 'Failed'),
  );

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Orders</h1>
        <label htmlFor="q" className="sr-only">
          Search orders
        </label>
        <input id="q" className="page-search" placeholder="Order, user email or tx hash" />
        <button type="button" className="btn btn--secondary">
          Today
        </button>
      </div>

      <div className="kpis">
        <div className="kpi">
          <p className="kpi__label">Orders today</p>
          <p className="kpi__value">1,284</p>
        </div>
        <div className="kpi">
          <p className="kpi__label">Volume today</p>
          <p className="kpi__value">
            412,600 <small>USD</small>
          </p>
        </div>
        <div className="kpi">
          <p className="kpi__label">Completed</p>
          <p className="kpi__value">92.4%</p>
        </div>
        <div className="kpi kpi--warn">
          <p className="kpi__label">Stuck over 15 min</p>
          <p className="kpi__value">7</p>
        </div>
      </div>

      <div className="split">
        <section aria-labelledby="recent-orders" className="card split__main" style={{ flexBasis: 600 }}>
          <div className="card__head" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            <h2 id="recent-orders" className="card__title" style={{ flex: 1 }}>
              Latest orders
            </h2>
            <ChoiceGroup
              variant="chips"
              label="Filter orders"
              value={filter}
              onChange={setFilter}
              choices={[
                { id: 'all', label: 'All' },
                { id: 'review', label: 'Needs review' },
                { id: 'failed', label: 'Failed' },
              ]}
            />
          </div>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">User</th>
                  <th scope="col">Type</th>
                  <th scope="col" className="r">Amount</th>
                  <th scope="col">Partner</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="r">Updated</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link to={`/admin/orders/${o.id}`} className="strong">
                        {o.id}
                      </Link>
                    </td>
                    <td style={{ color: 'var(--ink-2)' }}>{o.user}</td>
                    <td>{o.type}</td>
                    <td className="r num">{o.amount}</td>
                    <td>{o.partner}</td>
                    <td>
                      <Pill tone={ORDER_STATUS_TONE[o.status]}>{o.status}</Pill>
                    </td>
                    <td className="r muted">{o.updated}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="split__side stack">
          <section aria-labelledby="routing" className="card" style={{ padding: '14px 16px' }}>
            <h2 id="routing" className="card__title" style={{ marginBottom: 4 }}>
              Partner routing
            </h2>
            <p className="card__sub" style={{ margin: '0 0 6px' }}>
              Success rate, last 24 hours
            </p>
            {PARTNERS.map((p) => {
              const on = !paused[p.id];
              return (
                <div key={p.id} className="list-row" style={{ padding: '8px 0' }}>
                  <span className="list-row__main">
                    <span className="list-row__title">{p.name}</span>
                    <span className="list-row__sub">{on ? `${p.rate}% success` : 'Paused by admin'}</span>
                  </span>
                  <Switch on={on} label={`Route orders to ${p.name}`} onChange={(v) => setPaused({ ...paused, [p.id]: !v })} />
                </div>
              );
            })}
          </section>

          <Card title="Compliance alerts" labelledBy="alerts">
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {[
                ['High-risk withdrawal address', 'R-20391 · held for review'],
                ['Travel Rule reply pending', 'R-20377 · transfer to another exchange'],
                ['Sign-up from blocked country', 'Stopped at registration'],
              ].map(([t, s]) => (
                <li key={t} className="list-row">
                  <span className="list-row__main">
                    <span className="list-row__title">{t}</span>
                    <span className="list-row__sub">{s}</span>
                  </span>
                </li>
              ))}
            </ul>
            <Link to="/admin/compliance" className="btn btn--secondary btn--block" style={{ marginTop: 6 }}>
              Open compliance queue
            </Link>
          </Card>
        </div>
      </div>
    </>
  );
}
