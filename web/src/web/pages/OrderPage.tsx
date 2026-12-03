import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { request } from '../../api/client';
import { dayTime, num, type OrderStatus } from '../../api/format';
import { useQuery } from '../../api/hooks';
import type { Order } from '../../api/types';
import { Icon } from '../../components/Icon';
import { ErrorNote, LiveBadge } from '../../components/states';
import { Card, KvRow, Pill } from '../../components/ui';
import { SiteFooter, SiteHeader } from '../SiteHeader';
import { CUSTOMER_TONE } from '../tone';

const RANK: Record<OrderStatus, number> = {
  CREATED: 0,
  AWAITING_PAYMENT: 1,
  PAYMENT_CONFIRMED: 2,
  NEEDS_REVIEW: 2,
  CRYPTO_SENT: 3,
  PAYOUT_SENT: 3,
  COMPLETED: 4,
  FAILED: -1,
  REFUNDED: -1,
  CANCELLED: -1,
};

function steps(o: Order) {
  const buy = o.side === 'BUY';
  return buy
    ? [
        { label: 'Order placed', sub: `Price locked with ${o.partnerName}` },
        { label: 'Pay the partner', sub: `${o.paymentMethod} · ${num(o.fiatAmount)} ${o.fiatCurrency}` },
        { label: 'Payment confirmed', sub: `${o.partnerName} confirmed your payment` },
        { label: 'Coins on the way', sub: 'Sent on-chain, waiting for confirmations' },
        { label: 'Delivered', sub: o.destinationType === 'inapp' ? 'In your Onvo wallet' : 'In your wallet' },
      ]
    : [
        { label: 'Order placed', sub: `Price locked with ${o.partnerName}` },
        { label: o.destinationType === 'inapp' ? 'Coins sent from your wallet' : `Send ${o.coin} to the partner`, sub: `${o.cryptoAmount} ${o.coin} on ${o.network}` },
        { label: 'Coins received', sub: `${o.partnerName} received your coins` },
        { label: 'Payout sent', sub: o.payoutLabel ?? 'To your bank or card' },
        { label: 'Paid', sub: `${num(o.fiatAmount)} ${o.fiatCurrency}` },
      ];
}

export function OrderPage() {
  const { orderId } = useParams();
  const q = useQuery<{ order: Order }>(`/v1/orders/${orderId}`, { as: 'user', liveOn: ['order.updated'] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const o = q.data?.order;

  // Back from the partner's checkout: hand over what the partner added to the URL; the server checks it with the partner.
  const [params, setParams] = useSearchParams();
  const returned = useRef(false);
  useEffect(() => {
    if (params.get('from') !== 'partner' || returned.current) return;
    returned.current = true;
    const body = Object.fromEntries([...params.entries()].filter(([k]) => k !== 'from'));
    request<{ order: Order }>(`/v1/orders/${orderId}/partner-return`, { as: 'user', body })
      .then((r) => q.setData(() => r))
      .catch(() => undefined)
      .finally(() => setParams({}, { replace: true }));
  }, [params, orderId, q, setParams]);

  const act = async (path: string) => {
    setBusy(true);
    setError(null);
    try {
      const r = await request<{ order: Order }>(`/v1/orders/${orderId}/${path}`, { as: 'user', method: 'POST' });
      q.setData(() => r);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const rank = o ? RANK[o.status] : 0;
  const failed = rank < 0;
  // Where a failed order stopped: the last step it reached.
  const reached = o && failed ? Math.max(0, ...(o.events ?? []).map((e) => (e.to ? RANK[e.to] : 0))) : rank;
  const sentByUser = o?.events?.some((e) => e.detail.startsWith('User says'));

  return (
    <div className="site">
      <SiteHeader />
      <main className="container page page--mid">
        <Link to="/wallet" className="back-link">
          <Icon name="chevronLeft" size={18} /> Wallet
        </Link>
        <ErrorNote error={q.error} />
        {o && (
          <>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
              <h1 className="page__title" style={{ margin: 0 }}>
                {o.side === 'BUY' ? 'Buying' : 'Selling'} {o.coin}
              </h1>
              {o.customerStatus && (
                <Pill tone={CUSTOMER_TONE[o.customerStatus.tone]} size="lg">
                  {o.customerStatus.label}
                </Pill>
              )}
              <LiveBadge as="user" />
            </div>
            <p className="page__lead">
              Order {o.id} · {dayTime(o.createdAt)}
            </p>

            <div className="wallet-grid">
              <Card title="Progress" labelledBy="progress">
                <ol className="steps" style={{ marginTop: 16 }} aria-live="polite">
                  {steps(o).map((s, i) => {
                    const done = i < reached || (i === reached && o.status === 'COMPLETED');
                    const current = !failed && i === reached && o.status !== 'COMPLETED';
                    const stop = failed && i === reached + 1;
                    return (
                      <li
                        key={s.label}
                        className={`steps__item${done ? ' steps__item--done' : ''}${current ? ' steps__item--current' : ''}${stop ? ' steps__item--failed' : ''}`}
                        aria-current={current ? 'step' : undefined}
                      >
                        <span className="steps__dot">{done ? <Icon name="check" size={14} strokeWidth={3} /> : stop ? '!' : null}</span>
                        <div>
                          <div className="steps__label">{s.label}</div>
                          <div className="steps__sub">{stop ? (o.failureReason ?? o.customerStatus?.label) : s.sub}</div>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                {o.checkoutUrl && (
                  <div className="notice">
                    <p style={{ margin: 0 }}>Finish this order on {o.partnerName}'s secure page.</p>
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      style={{ marginTop: 8 }}
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setError(null);
                        try {
                          const r = await request<{ url: string }>(`/v1/orders/${orderId}/checkout`, { as: 'user', method: 'POST' });
                          window.location.assign(r.url);
                        } catch (e) {
                          setError(e);
                          setBusy(false);
                        }
                      }}
                    >
                      Continue to {o.partnerName}
                    </button>
                  </div>
                )}

                {o.status === 'NEEDS_REVIEW' && (
                  <p className="notice">Our team is checking this order. Most checks finish within an hour; you don't need to do anything.</p>
                )}

                {o.side === 'SELL' && o.destinationType === 'own' && o.status === 'AWAITING_PAYMENT' && o.depositAddress && (
                  <div className="card card--pad" style={{ background: 'var(--accent-soft)', borderColor: 'var(--accent-line)', marginTop: 8 }}>
                    <p style={{ margin: '0 0 6px', fontWeight: 600 }}>
                      Send exactly {o.cryptoAmount} {o.coin} on {o.network} to:
                    </p>
                    <p className="mono" style={{ margin: '0 0 12px' }}>
                      {o.depositAddress}
                    </p>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="btn btn--secondary btn--sm" onClick={() => navigator.clipboard?.writeText(o.depositAddress!)}>
                        Copy address
                      </button>
                      <button type="button" className="btn btn--primary btn--sm" disabled={busy || sentByUser} onClick={() => act('deposit-sent')}>
                        {sentByUser ? 'Waiting for the network…' : "I've sent the coins"}
                      </button>
                    </div>
                  </div>
                )}

                {o.side === 'BUY' && o.status === 'AWAITING_PAYMENT' && (
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                    <p className="text-muted" style={{ margin: 0, flex: 1 }}>
                      Finish paying in the {o.partnerName} window. This page updates by itself.
                    </p>
                    <button type="button" className="btn btn--danger-outline btn--sm" disabled={busy} onClick={() => act('cancel')}>
                      Cancel order
                    </button>
                  </div>
                )}
                <ErrorNote error={error} style={{ marginTop: 12 }} />
              </Card>

              <Card title="Details" labelledBy="details">
                <KvRow k={o.side === 'BUY' ? 'You pay' : 'You get'} v={`${num(o.fiatAmount)} ${o.fiatCurrency}`} />
                <KvRow k={o.side === 'BUY' ? 'You get' : 'You sell'} v={`${o.cryptoAmount} ${o.coin}`} />
                <KvRow k="Network" v={o.network} />
                <KvRow k="Partner" v={o.partnerName} />
                <KvRow k="Fees" v={`${num(o.fees)} ${o.fiatCurrency}`} />
                {o.side === 'BUY' && <KvRow k="Deliver to" v={o.destinationType === 'inapp' ? 'Onvo wallet' : (o.destinationAddress ?? '—')} />}
                {o.side === 'SELL' && o.payoutLabel && <KvRow k="Payout to" v={o.payoutLabel} />}
                {o.txHash && (
                  <KvRow
                    k="Transaction"
                    v={
                      o.explorerUrl ? (
                        <a href={o.explorerUrl} target="_blank" rel="noreferrer" className="mono">
                          {o.txHash.slice(0, 10)}…
                        </a>
                      ) : (
                        <span className="mono">{o.txHash.slice(0, 10)}…</span>
                      )
                    }
                  />
                )}
              </Card>
            </div>
          </>
        )}
        {!o && !q.error && <p className="text-muted">Loading order…</p>}
      </main>
      <SiteFooter />
    </div>
  );
}
