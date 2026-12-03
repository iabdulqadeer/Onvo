import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { request } from '../../api/client';
import { ago, int, num, STATUS_LABEL, STATUS_TONE } from '../../api/format';
import { useAction, useFeedEvent, useQuery } from '../../api/hooks';
import type { Order } from '../../api/types';
import { useDebounced, useNow } from '../../api/useDebounced';
import { Empty, ErrorNote, Skel } from '../../components/states';
import { Card, ChoiceGroup, Pill, Switch } from '../../components/ui';
import { useStaff } from '../staffAuth';

type Filter = 'all' | 'review' | 'failed' | 'stuck';
type Period = 'all' | 'today';

interface Summary {
  today: { orders: number; completionRate: number; volumeUsd: string; stuck: number };
  partners: { id: string; name: string; enabled: boolean; successRate: number }[];
  alerts: { id: string; title: string; subject: string; severity: string }[];
}

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const filter = (params.get('filter') as Filter) || 'all';
  const [period, setPeriod] = useState<Period>('all');
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const { can } = useStaff();
  const now = useNow();
  const [flash, setFlash] = useState<Record<string, number>>({});

  const list = useQuery<{ orders: (Order & { number: number })[]; nextBefore: number | null }>(
    `/admin/v1/orders?filter=${filter}&period=${period}&limit=50${query ? `&q=${encodeURIComponent(query)}` : ''}`,
    { as: 'staff', liveOn: ['order.updated'] },
  );
  const summary = useQuery<Summary>('/admin/v1/orders/summary', { as: 'staff', liveOn: ['stats.changed', 'partner.updated'] });
  useFeedEvent('staff', 'order.updated', (o: Order) => setFlash((f) => ({ ...f, [o.id]: Date.now() })));

  const toggle = useAction(async (id: string, enabled: boolean) => {
    summary.setData((s) => s && { ...s, partners: s.partners.map((p) => (p.id === id ? { ...p, enabled } : p)) });
    await request(`/admin/v1/partners/${id}`, { as: 'staff', method: 'PATCH', body: { enabled } });
    await summary.reload();
  });

  const t = summary.data?.today;
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Orders</h1>
        <label htmlFor="q" className="sr-only">
          Search orders
        </label>
        <input id="q" className="page-search" placeholder="Order, user email or tx hash" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn btn--secondary" aria-pressed={period === 'today'} onClick={() => setPeriod(period === 'today' ? 'all' : 'today')}>
          {period === 'today' ? 'Today ✓' : 'Today'}
        </button>
      </div>

      <div className="kpis">
        <div className="kpi">
          <p className="kpi__label">Orders today</p>
          <p className="kpi__value">{t ? int(t.orders) : <Skel />}</p>
        </div>
        <div className="kpi">
          <p className="kpi__label">Volume today</p>
          <p className="kpi__value">
            {t ? int(t.volumeUsd) : <Skel />} <small>USD</small>
          </p>
        </div>
        <div className="kpi">
          <p className="kpi__label">Completed</p>
          <p className="kpi__value">{t ? `${t.completionRate}%` : <Skel />}</p>
        </div>
        <div className={`kpi${t?.stuck ? ' kpi--warn' : ''}`}>
          <p className="kpi__label">Stuck over 15 min</p>
          <p className="kpi__value">{t ? t.stuck : <Skel />}</p>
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
              onChange={(f) => setParams(f === 'all' ? {} : { filter: f })}
              choices={[
                { id: 'all', label: 'All' },
                { id: 'review', label: 'Needs review' },
                { id: 'stuck', label: 'Stuck' },
                { id: 'failed', label: 'Failed' },
              ]}
            />
          </div>
          <ErrorNote error={list.error} style={{ margin: 16 }} />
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
                {list.data?.orders.map((o) => (
                  <tr key={o.id} className={flash[o.id] && now - flash[o.id]! < 2000 ? 'flash' : undefined}>
                    <td>
                      <Link to={`/admin/orders/${o.id}`} className="strong">
                        {o.id}
                      </Link>
                    </td>
                    <td style={{ color: 'var(--ink-2)' }}>{o.userEmail?.replace(/@.*/, '@…')}</td>
                    <td>{o.side === 'BUY' ? 'Buy' : 'Sell'}</td>
                    <td className="r num">{o.side === 'BUY' ? `${num(o.fiatAmount)} ${o.fiatCurrency}` : `${num(o.cryptoAmount)} ${o.coin}`}</td>
                    <td>{o.partnerName}</td>
                    <td>
                      <Pill tone={STATUS_TONE[o.status]}>{STATUS_LABEL[o.status]}</Pill>
                    </td>
                    <td className="r muted">{ago(o.updatedAt, now)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.data && !list.data.orders.length && <Empty>No orders match.</Empty>}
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
            {summary.data?.partners.map((p) => (
              <div key={p.id} className="list-row" style={{ padding: '8px 0' }}>
                <span className="list-row__main">
                  <span className="list-row__title">{p.name}</span>
                  <span className="list-row__sub">{p.enabled ? `${p.successRate}% success` : 'Paused by admin'}</span>
                </span>
                {can('config.edit') ? (
                  <Switch on={p.enabled} label={`Route orders to ${p.name}`} onChange={(v) => void toggle.run(p.id, v)} />
                ) : (
                  <span className="muted" style={{ fontSize: 12.5 }}>
                    {p.enabled ? 'On' : 'Off'}
                  </span>
                )}
              </div>
            ))}
            <ErrorNote error={toggle.error} />
          </section>

          <Card title="Compliance alerts" labelledBy="alerts">
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {summary.data?.alerts.map((a) => (
                <li key={a.id} className="list-row">
                  <span className="list-row__main">
                    <span className="list-row__title">{a.title}</span>
                    <span className="list-row__sub">{a.subject}</span>
                  </span>
                </li>
              ))}
              {summary.data && !summary.data.alerts.length && <li className="muted" style={{ padding: '8px 0', fontSize: 14 }}>No open alerts.</li>}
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
