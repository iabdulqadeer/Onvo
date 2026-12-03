import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api/client';
import { ago, changeLabel, clock, num, short, STATUS_LABEL, STATUS_TONE } from '../../api/format';
import { useAction, useFeedEvent, useQuery } from '../../api/hooks';
import type { Order } from '../../api/types';
import { Icon } from '../../components/Icon';
import { ErrorNote, Skel } from '../../components/states';
import { Card, KvRow, Pill } from '../../components/ui';
import { useStaff } from '../staffAuth';

interface Detail {
  order: Order;
  customer: { id: string; handle: string; name: string; email: string; country: string; kyc: string; kycStatus: string; twoFactor: boolean; orders: number; status: string };
  checks: { k: string; v: string; tone: string }[];
  notes: { id: string; author: string; body: string; at: string }[];
}

export function OrderDetailPage() {
  const { orderId = '' } = useParams();
  const { can } = useStaff();
  const { data, error, reload, setData } = useQuery<Detail>(`/admin/v1/orders/${orderId}`, { as: 'staff' });
  const [note, setNote] = useState('');
  const [recheck, setRecheck] = useState<string | null>(null);

  useFeedEvent('staff', 'order.updated', (o: Order) => {
    if (o.id === orderId) setData((d) => d && { ...d, order: o });
  });
  useFeedEvent('staff', 'order.note', (m: { orderId: string; note: Detail['notes'][number] }) => {
    if (m.orderId === orderId) setData((d) => d && (d.notes.some((n) => n.id === m.note.id) ? d : { ...d, notes: [...d.notes, m.note] }));
  });

  const resolve = useAction(async () => {
    await request(`/admin/v1/orders/${orderId}/resolve`, { as: 'staff', body: { note: note.trim() || undefined } });
    await reload();
  });
  const check = useAction(async () => {
    const r = await request<{ partnerStatus: string }>(`/admin/v1/orders/${orderId}/recheck`, { as: 'staff', body: {} });
    setRecheck(r.partnerStatus.replace('_', ' '));
    await reload();
  });
  const save = useAction(async () => {
    await request(`/admin/v1/orders/${orderId}/notes`, { as: 'staff', body: { body: note } });
    setNote('');
    await reload();
  });

  if (error) {
    return (
      <>
        <nav aria-label="Breadcrumb" className="breadcrumb">
          <Link to="/admin/orders">Orders</Link> / {orderId}
        </nav>
        <ErrorNote error={error} />
      </>
    );
  }
  const o = data?.order;
  const review = o?.status === 'NEEDS_REVIEW';
  const summary: [string, string][] = o
    ? [
        ['Type', o.side === 'BUY' ? 'Buy' : 'Sell'],
        o.side === 'BUY' ? ['Paid', `${num(o.fiatAmount)} ${o.fiatCurrency} by ${o.paymentMethod.toLowerCase()}`] : ['Sold', `${num(o.cryptoAmount)} ${o.coin}`],
        o.side === 'BUY' ? ['Receives (quoted)', `${num(o.cryptoAmount, o.coin === 'BTC' ? 5 : 2)} ${o.coin}`] : ['Receives (quoted)', `${num(o.fiatAmount)} ${o.fiatCurrency}`],
        ['Network', o.network],
        o.side === 'BUY'
          ? ['Delivered to', o.destinationType === 'inapp' ? 'In-app wallet' : short(o.destinationAddress ?? '')]
          : ['Payout to', o.payoutLabel ?? '—'],
        ['Partner', o.partnerName],
        ['Partner order ID', o.partnerOrderId ?? 'Not created'],
        ['Fees', `${num(o.fees)} ${o.fiatCurrency} (partner ${num(o.partnerFee)}, platform ${num(o.platformFee)})`],
        ['Transaction hash', o.txHash ?? 'Not sent yet'],
      ]
    : [];

  return (
    <>
      <nav aria-label="Breadcrumb" className="breadcrumb">
        <Link to="/admin/orders">Orders</Link> / {orderId}
      </nav>
      <div className="page-head page-head--tight">
        <h1 className="page-title page-title--auto">{orderId}</h1>
        {o ? (
          <Pill tone={STATUS_TONE[o.status]} size="lg">
            {STATUS_LABEL[o.status]}
          </Pill>
        ) : (
          <Skel w={90} />
        )}
        <span className="spacer" />
        {can('orders.resolve') && (
          <>
            <button type="button" className="btn btn--secondary" style={{ minHeight: 42, padding: '0 14px' }} disabled={check.busy || !o?.partnerOrderId} onClick={() => void check.run()}>
              {check.busy ? 'Checking…' : 'Re-check with partner'}
            </button>
            <button
              type="button"
              className={`btn ${review ? 'btn--primary' : 'btn--done'}`}
              style={{ minHeight: 42 }}
              disabled={!review || resolve.busy}
              onClick={() => void resolve.run()}
            >
              {review ? (resolve.busy ? 'Resolving…' : 'Mark resolved') : 'Resolved'}
            </button>
          </>
        )}
      </div>
      <ErrorNote error={resolve.error ?? check.error} />
      {recheck && (
        <p role="status" className="ok-note">
          Partner reports: {recheck}.
        </p>
      )}

      {review && o && (
        <p role="status" className="notice" style={{ marginTop: 16 }}>
          <Icon name="alertCircle" size={18} color="var(--warn-fg)" style={{ marginTop: 2 }} />
          No update from {o.partnerName} since {ago(o.statusChangedAt)} after payment was confirmed. Re-check with the partner before resolving.
        </p>
      )}

      <div className="split">
        <div className="split__main stack">
          <Card title="Summary" labelledBy="summary">
            <dl style={{ margin: '6px 0 0', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px 24px', fontSize: 14 }}>
              {summary.map(([k, v]) => (
                <div key={k}>
                  <dt style={{ fontSize: 12.5 }} className="muted">
                    {k}
                  </dt>
                  <dd style={{ margin: '3px 0 0', fontWeight: 500, wordBreak: 'break-all' }}>
                    {k === 'Transaction hash' && o?.explorerUrl ? (
                      <a href={o.explorerUrl} target="_blank" rel="noreferrer">
                        {short(v)}
                      </a>
                    ) : (
                      v
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card head="bar" title="Event log" labelledBy="events">
            <div className="table-wrap">
              <table className="table table--dense" style={{ minWidth: 640 }}>
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Status change</th>
                    <th scope="col">Source</th>
                    <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {o?.events?.map((e) => (
                    <tr key={e.id}>
                      <td className="num" style={{ color: 'var(--ink-2)' }}>
                        {clock(e.at)}
                      </td>
                      <td style={{ fontWeight: 500 }}>{changeLabel(e.from, e.to)}</td>
                      <td>
                        <span className="code-tag">{e.source}</span>
                      </td>
                      <td style={{ color: 'var(--ink-2)' }}>{e.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="split__side stack">
          <Card title="Customer" labelledBy="user">
            {data && (
              <>
                <p style={{ marginTop: 6, fontWeight: 600 }}>{data.customer.name || data.customer.email}</p>
                <p style={{ marginTop: 2, fontSize: 13 }} className="muted">
                  {data.customer.email} · {data.customer.country}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  <Pill tone={data.customer.kycStatus === 'LEVEL2' || data.customer.kycStatus === 'LEVEL1' ? 'success' : 'warn'} size="xs">
                    KYC {data.customer.kyc.toLowerCase()}
                  </Pill>
                  <Pill tone={data.customer.twoFactor ? 'success' : 'warn'} size="xs">
                    2FA {data.customer.twoFactor ? 'on' : 'off'}
                  </Pill>
                  <Pill tone="neutral" size="xs">
                    {data.customer.orders} orders
                  </Pill>
                  {data.customer.status === 'FROZEN' && (
                    <Pill tone="danger" size="xs">
                      Frozen
                    </Pill>
                  )}
                </div>
                <Link to={`/admin/users/${data.customer.handle}`} style={{ display: 'inline-block', marginTop: 10, padding: '6px 0', fontSize: 14, fontWeight: 600 }}>
                  Open customer
                </Link>
              </>
            )}
          </Card>

          <Card title="Checks" labelledBy="checks">
            {data?.checks.map((c) => (
              <KvRow key={c.k} k={c.k} v={c.v} vClass={`text-${c.tone}`} />
            ))}
          </Card>

          <Card title="Notes" labelledBy="notes">
            {data?.notes.map((n) => (
              <p key={n.id} style={{ marginTop: 6, fontSize: 13, lineHeight: 1.5, color: 'var(--ink-2)', background: 'var(--bg)', borderRadius: 10, padding: '10px 12px' }}>
                <strong style={{ fontWeight: 600 }}>{n.author}</strong> · {n.body}
              </p>
            ))}
            <label htmlFor="note" className="field-label field-label--sm" style={{ marginTop: 12 }}>
              Add a note
            </label>
            <textarea id="note" rows={3} className="textarea" placeholder="What did you check?" value={note} onChange={(e) => setNote(e.target.value)} />
            <ErrorNote error={save.error} />
            <button type="button" className="btn btn--secondary btn--md" style={{ marginTop: 8 }} disabled={!note.trim() || save.busy} onClick={() => void save.run()}>
              Save note
            </button>
          </Card>
        </div>
      </div>
    </>
  );
}
