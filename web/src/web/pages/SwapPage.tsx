import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, request } from '../../api/client';
import { ago, amt, num } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import type { SwapQuote } from '../../api/types';
import { ErrorNote, LiveBadge } from '../../components/states';
import { Card } from '../../components/ui';
import { ProfileNotice } from '../cryptoUi';
import { ProfileSwitcher, useProfiles } from '../profiles';
import { SiteFooter, SiteHeader } from '../SiteHeader';
import { useCountdown } from '../useCountdown';
import { useUser } from '../userAuth';

interface Rates {
  feePercent: number;
  minUsd: number;
  maxUsd: number;
  quoteTtlSeconds: number;
  source: string;
  assets: { asset: string; coin: string; network: string; label: string; usd: number }[];
}
interface Bal {
  asset: string;
  coin: string;
  amount: string;
}

export function SwapPage() {
  const { me } = useUser();
  const { current, meta } = useProfiles();
  const [params] = useSearchParams();
  const rates = useQuery<Rates>('/v1/swap/rates', { as: 'user', liveOn: ['features.updated'] });
  const wallet = useQuery<{ balances: Bal[] }>('/v1/wallet', { as: 'user', liveOn: ['balances.updated', 'swap.completed'] });
  const history = useQuery<{ swaps: SwapQuote[] }>('/v1/swaps', { as: 'user', liveOn: ['swap.completed'] });
  const assets = rates.data?.assets ?? [];
  const [from, setFrom] = useState(params.get('from') ?? 'USDT_TRC20');
  const [to, setTo] = useState('BTC');
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [done, setDone] = useState<SwapQuote | null>(null);
  const left = useCountdown(quote?.expiresAt);

  // Keep the pair valid when the list of swappable assets changes.
  useEffect(() => {
    if (!assets.length) return;
    if (!assets.some((a) => a.asset === from)) setFrom(assets[0]!.asset);
    if (!assets.some((a) => a.asset === to) || to === from) setTo(assets.find((a) => a.asset !== from)?.asset ?? '');
  }, [assets, from, to]);
  useEffect(() => setQuote(null), [from, to, amount, current?.id]);

  const getQuote = useAction(async () => {
    setDone(null);
    setQuote((await request<{ quote: SwapQuote }>('/v1/swap/quote', { as: 'user', body: { fromAsset: from, toAsset: to, amount: Number(amount) } })).quote);
  });
  const execute = useAction(async () => {
    try {
      setDone((await request<{ swap: SwapQuote }>(`/v1/swap/${quote!.id}/execute`, { as: 'user', method: 'POST' })).swap);
      setQuote(null);
      setAmount('');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'quote_expired') setQuote(null);
      throw e;
    }
  });

  if (!me) return null;
  const fa = assets.find((a) => a.asset === from);
  const ta = assets.find((a) => a.asset === to);
  const bal = wallet.data?.balances.find((b) => b.asset === from)?.amount ?? '0';
  const indicative = fa && ta && Number(amount) > 0 ? ((Number(amount) * (1 - (rates.data?.feePercent ?? 0) / 100) * fa.usd) / ta.usd).toPrecision(6) : null;
  const off = meta && !meta.crypto.features.swap;

  return (
    <div className="site">
      <SiteHeader />
      <main className="container page">
        <div className="wallet-head">
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <h1 className="page__title" style={{ margin: 0 }}>
              Swap
            </h1>
            <LiveBadge as="user" />
          </div>
          <ProfileSwitcher />
        </div>
        <p className="page__lead">Change one coin for another inside your wallet. No network fee, done in a second.</p>
        <ProfileNotice profile={current} />
        {off && <p className="warn-note">Swaps are switched off right now. Try again later.</p>}

        <div className="wallet-grid">
          <div className="stack">
            <Card title="Swap coins" labelledBy="swap">
              <div className="form-grid">
                <label className="field-label">
                  From
                  <select className="select" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: '100%' }}>
                    {assets.map((a) => (
                      <option key={a.asset} value={a.asset}>
                        {a.label} · {amt(wallet.data?.balances.find((b) => b.asset === a.asset)?.amount ?? '0')} available
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field-label">
                  Amount
                  <div className="inline-form" style={{ marginTop: 4 }}>
                    <input className="input" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} style={{ flex: 1, minWidth: 0 }} />
                    <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAmount(bal)}>
                      Max
                    </button>
                  </div>
                </label>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    aria-label="Swap direction"
                    onClick={() => {
                      setFrom(to);
                      setTo(from);
                    }}
                  >
                    ⇅
                  </button>
                </div>
                <label className="field-label">
                  To
                  <select className="select" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: '100%' }}>
                    {assets
                      .filter((a) => a.asset !== from)
                      .map((a) => (
                        <option key={a.asset} value={a.asset}>
                          {a.label}
                        </option>
                      ))}
                  </select>
                </label>
                {fa && ta && (
                  <p className="cell-sub">
                    1 {fa.coin} ≈ {(fa.usd / ta.usd).toPrecision(6)} {ta.coin} · fee {rates.data?.feePercent}% · prices from {rates.data?.source === 'vaultody' ? 'Vaultody' : 'the market feed'}
                  </p>
                )}
                {quote ? (
                  <div className="summary-box" aria-live="polite">
                    <div className="kv-row">
                      <span>You pay</span>
                      <span>
                        {quote.fromAmount} {quote.fromCoin}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span>Fee ({quote.feePercent}%)</span>
                      <span>
                        {quote.feeAmount} {quote.fromCoin}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span>You get</span>
                      <strong>
                        {quote.toAmount} {quote.toCoin}
                      </strong>
                    </div>
                    <p className="cell-sub">{left > 0 ? `This rate holds for ${left}s.` : 'This rate has expired.'}</p>
                    <div className="btn-row">
                      {left > 0 ? (
                        <button type="button" className="btn btn--primary btn--md" disabled={execute.busy} onClick={() => void execute.run()}>
                          {execute.busy ? 'Swapping…' : 'Confirm swap'}
                        </button>
                      ) : (
                        <button type="button" className="btn btn--primary btn--md" disabled={getQuote.busy} onClick={() => void getQuote.run()}>
                          Get a new rate
                        </button>
                      )}
                      <button type="button" className="btn btn--secondary btn--md" onClick={() => setQuote(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {indicative && (
                      <p>
                        You get about <strong>{indicative} {ta?.coin}</strong>
                      </p>
                    )}
                    <button
                      type="button"
                      className="btn btn--primary btn--md"
                      disabled={getQuote.busy || off || current?.status !== 'ACTIVE' || !(Number(amount) > 0) || !to}
                      onClick={() => void getQuote.run()}
                    >
                      {getQuote.busy ? 'Getting rate…' : 'Get rate'}
                    </button>
                  </>
                )}
                {done && (
                  <p className="ok-note" role="status">
                    Swapped {done.fromAmount} {done.fromCoin} for {done.toAmount} {done.toCoin}. <Link to="/wallet">See wallet</Link>
                  </p>
                )}
                <ErrorNote error={rates.error ?? getQuote.error ?? execute.error} />
              </div>
            </Card>
          </div>
          <div className="stack">
            <Card title="Recent swaps" labelledBy="recent">
              {history.data?.swaps.length === 0 && <p className="empty">No swaps yet.</p>}
              {history.data?.swaps.map((s) => (
                <div key={s.id} className="activity-row">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>
                      {s.fromCoin} → {s.toCoin}
                    </div>
                    <div className="cell-sub">
                      {s.fromAmount} {s.fromCoin} · {ago(s.executedAt ?? s.createdAt)}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 600 }}>
                      +{s.toAmount} {s.toCoin}
                    </div>
                    <div className="cell-sub">≈ ${num(s.usdValue)}</div>
                  </div>
                </div>
              ))}
            </Card>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
