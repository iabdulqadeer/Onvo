import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { request } from '../../api/client';
import { num } from '../../api/format';
import type { Order, Quote } from '../../api/types';
import { Icon } from '../../components/Icon';
import { ErrorNote } from '../../components/states';
import { Pill } from '../../components/ui';
import { SiteFooter, SiteHeader } from '../SiteHeader';
import { assetOf, loadDraft, saveDraft } from '../tradeDraft';
import { mmss, useCountdown } from '../useCountdown';

export function OffersPage() {
  const navigate = useNavigate();
  const [draft] = useState(loadDraft);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const left = useCountdown(quote?.expiresAt);

  // Fresh, signed-in quote: offers can change once we know the user's country and history.
  useEffect(() => {
    if (!draft) return;
    const isBuy = draft.mode === 'buy';
    const amount = parseFloat(draft.amount);
    request<Quote>('/v1/quotes', {
      as: 'user',
      body: {
        side: isBuy ? 'BUY' : 'SELL',
        asset: assetOf(draft),
        fiatCurrency: draft.fiat,
        ...(isBuy ? { fiatAmount: amount } : { cryptoAmount: amount }),
        destination: draft.dest,
      },
    })
      .then((q) => {
        setQuote(q);
        setError(null);
      })
      .catch(setError);
  }, [draft, n]);

  useEffect(() => {
    if (quote && left === 0) setN((x) => x + 1);
  }, [left, quote]);

  if (!draft) return <Navigate to="/" replace />;
  const isBuy = draft.mode === 'buy';

  const choose = async (partnerId: string) => {
    if (!quote) return;
    setBusy(partnerId);
    setError(null);
    try {
      const { order } = await request<{ order: Order }>('/v1/orders', {
        as: 'user',
        body: {
          quoteId: quote.id,
          partnerId,
          destination: isBuy ? draft.dest : draft.dest === 'inapp' ? 'inapp' : 'own',
          address: isBuy && draft.dest === 'external' ? draft.address : undefined,
          payoutAccountId: isBuy ? undefined : draft.payoutAccountId,
        },
      });
      saveDraft({ ...draft, quote: undefined });
      // Live partners: the payment (or the sale) is completed in the partner's own checkout,
      // which sends the customer back to the order page.
      if (order.checkoutUrl) window.location.assign(order.checkoutUrl);
      else navigate(`/orders/${order.id}`);
    } catch (e) {
      setError(e);
      setN((x) => x + 1);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="site">
      <SiteHeader />
      <main className="container page page--mid">
        <Link to={isBuy ? '/' : '/?mode=sell'} className="back-link">
          <Icon name="chevronLeft" size={18} /> Change amount
        </Link>
        <h1 className="page__title">Choose an offer</h1>
        <p className="page__lead">
          {isBuy
            ? `Pay ${num(draft.amount)} ${draft.fiat} for ${draft.coin}${draft.coin === 'BTC' ? '' : ` on ${draft.network}`}.`
            : `Sell ${draft.amount} ${draft.coin} for ${draft.fiat}.`}{' '}
          {quote && <>Prices are held for {mmss(left)}, then refresh.</>}
        </p>
        <ErrorNote error={error} style={{ marginBottom: 16 }} />
        <div className="stack" aria-live="polite">
          {!quote && !error && <p className="text-muted">Asking partners for prices…</p>}
          {quote?.offers.length === 0 && <p className="empty">No partner can take this order right now. Try another amount or coin.</p>}
          {quote?.offers.map((o) => (
            <article key={o.partnerId} className={`offer-card${o.best ? ' offer-card--best' : ''}`}>
              <div>
                <div className="offer-card__name">
                  {o.name}
                  {o.best && <Pill tone="success" size="xs">Best price</Pill>}
                  {o.verifiedBefore && <Pill tone="info" size="xs">You're verified here</Pill>}
                </div>
                <div className="offer-card__get">
                  {num(o.receive, isBuy && draft.coin === 'BTC' ? 6 : 2)} {isBuy ? draft.coin : draft.fiat}
                </div>
                <div className="offer-card__meta">
                  Fees {num(o.fees)} {draft.fiat} (partner {num(o.partnerFee)} · platform {num(o.platformFee)}) · {o.methods.join(', ')} ·{' '}
                  {o.successRate}% complete
                </div>
              </div>
              <button type="button" className={`btn btn--md ${o.best ? 'btn--primary' : 'btn--secondary'}`} disabled={!!busy} onClick={() => choose(o.partnerId)}>
                {busy === o.partnerId ? 'Starting…' : `Continue with ${o.name}`}
              </button>
            </article>
          ))}
        </div>
        <p className="trade__fine" style={{ marginTop: 20 }}>
          The partner handles payment and identity checks. You'll see each step here as it happens.
        </p>
      </main>
      <SiteFooter />
    </div>
  );
}
