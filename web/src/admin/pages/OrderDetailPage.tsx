import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { Card, KvRow, Pill } from '../../components/ui';

const BASE_EVENTS = [
  { t: '14:02:10', change: 'Order created', src: 'api', detail: 'Quote locked at 1,951.60 USDT' },
  { t: '14:02:48', change: 'Created → Awaiting payment', src: 'api', detail: 'User sent to Transak checkout' },
  { t: '14:05:31', change: 'Awaiting payment → Payment confirmed', src: 'webhook', detail: 'Signature valid; confirmed by partner API' },
  { t: '14:15:31', change: 'No change', src: 'poll', detail: 'Partner status: processing' },
  { t: '14:20:31', change: 'Payment confirmed → Needs review', src: 'system', detail: 'No update for 15 minutes' },
];

const CHECKS = [
  { k: 'Payment KYC (partner)', v: 'Passed', cls: 'text-success' },
  { k: 'Sanctions screening', v: 'Clear', cls: 'text-success' },
  { k: 'Wallet screening', v: 'Runs on arrival', cls: 'text-muted' },
];

export function OrderDetailPage() {
  const { orderId = 'R-20412' } = useParams();
  const [resolved, setResolved] = useState(false);

  const events = resolved
    ? [...BASE_EVENTS, { t: '14:34:02', change: 'Needs review → Crypto sent', src: 'admin', detail: 'Lena Okafor: partner confirmed the transfer' }]
    : BASE_EVENTS;

  const summary = [
    ['Type', 'Buy'],
    ['Paid', '2,000.00 USD by card'],
    ['Receives (quoted)', '1,951.60 USDT'],
    ['Network', 'TRC20'],
    ['Delivered to', 'In-app wallet'],
    ['Partner', 'Transak'],
    ['Partner order ID', '[PARTNER ORDER ID]'],
    ['Transaction hash', resolved ? '[TX HASH]' : 'Not sent yet'],
  ];

  return (
    <>
      <nav aria-label="Breadcrumb" className="breadcrumb">
        <Link to="/admin/orders">Orders</Link> / {orderId}
      </nav>
      <div className="page-head page-head--tight">
        <h1 className="page-title page-title--auto">{orderId}</h1>
        <Pill tone={resolved ? 'info' : 'warn'} size="lg">
          {resolved ? 'Crypto sent' : 'Needs review'}
        </Pill>
        <span className="spacer" />
        <button type="button" className="btn btn--secondary" style={{ minHeight: 42, padding: '0 14px' }}>
          Re-check with partner
        </button>
        <button
          type="button"
          className={`btn ${resolved ? 'btn--done' : 'btn--primary'}`}
          style={{ minHeight: 42 }}
          disabled={resolved}
          onClick={() => setResolved(true)}
        >
          {resolved ? 'Resolved' : 'Mark resolved'}
        </button>
      </div>

      {!resolved && (
        <p role="status" className="notice" style={{ marginTop: 16 }}>
          <Icon name="alertCircle" size={18} color="var(--warn-fg)" style={{ marginTop: 2 }} />
          No update from Transak for 15 minutes after payment was confirmed. Re-check with the partner before resolving.
        </p>
      )}

      <div className="split">
        <div className="split__main stack">
          <Card title="Summary" labelledBy="summary">
            <dl
              style={{
                margin: '6px 0 0',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '14px 24px',
                fontSize: 14,
              }}
            >
              {summary.map(([k, v]) => (
                <div key={k}>
                  <dt style={{ fontSize: 12.5 }} className="muted">
                    {k}
                  </dt>
                  <dd style={{ margin: '3px 0 0', fontWeight: 500, wordBreak: 'break-all' }}>{v}</dd>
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
                  {events.map((e) => (
                    <tr key={e.t}>
                      <td className="num" style={{ color: 'var(--ink-2)' }}>{e.t}</td>
                      <td style={{ fontWeight: 500 }}>{e.change}</td>
                      <td>
                        <span className="code-tag">{e.src}</span>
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
            <p style={{ marginTop: 6, fontWeight: 600 }}>Paolo Reyes</p>
            <p style={{ marginTop: 2, fontSize: 13 }} className="muted">
              p.reyes@example.com · Philippines
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              <Pill tone="success" size="xs">KYC level 2</Pill>
              <Pill tone="success" size="xs">2FA on</Pill>
              <Pill tone="neutral" size="xs">14 orders</Pill>
            </div>
            <Link to="/admin/users/p.reyes" style={{ display: 'inline-block', marginTop: 10, padding: '6px 0', fontSize: 14, fontWeight: 600 }}>
              Open customer
            </Link>
          </Card>

          <Card title="Checks" labelledBy="checks">
            {CHECKS.map((c) => (
              <KvRow key={c.k} k={c.k} v={c.v} vClass={c.cls} />
            ))}
          </Card>

          <Card title="Notes" labelledBy="notes">
            <p
              style={{ marginTop: 6, fontSize: 13, lineHeight: 1.5, color: 'var(--ink-2)', background: 'var(--bg)', borderRadius: 10, padding: '10px 12px' }}
            >
              <strong style={{ fontWeight: 600 }}>System</strong> · Flagged after 15 minutes without a partner update.
            </p>
            <label htmlFor="note" className="field-label field-label--sm" style={{ marginTop: 12 }}>
              Add a note
            </label>
            <textarea id="note" rows={3} className="textarea" placeholder="What did you check?" />
            <button type="button" className="btn btn--secondary btn--md" style={{ marginTop: 8 }}>
              Save note
            </button>
          </Card>
        </div>
      </div>
    </>
  );
}
