import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { request } from '../api/client';
import { num } from '../api/format';
import { useQuery } from '../api/hooks';
import type { Quote } from '../api/types';
import { useDebounced } from '../api/useDebounced';
import { Icon } from '../components/Icon';
import { ErrorNote } from '../components/states';
import { SiteFooter, SiteHeader } from './SiteHeader';
import { assetOf, loadDraft, saveDraft, type TradeDraft } from './tradeDraft';
import { mmss, useCountdown } from './useCountdown';
import { profileLabel, useProfiles } from './profiles';
import { useUser } from './userAuth';

const NETWORKS = ['TRC20', 'ERC20', 'BEP20'] as const;
const FIATS = ['USD', 'EUR', 'GBP', 'NGN', 'BRL', 'PHP', 'ZAR', 'GHS'];
const COINS = ['USDT', 'USDC', 'BTC'] as const;

const STEPS = [
  {
    title: 'Pick an amount and a wallet',
    body: 'Choose the coin, network and where it should arrive: your own address or our in-app wallet.',
  },
  {
    title: 'Pay with the best partner',
    body: 'We compare live offers and send you to the partner with the most coins for your money.',
  },
  {
    title: 'Track it to your wallet',
    body: 'Follow every step until the coins land, with the transaction link when it is on-chain.',
  },
];

export function HomePage() {
  return (
    <div className="site">
      <SiteHeader />
      <main className="container hero">
        <section className="hero__copy">
          <p className="hero__eyebrow">Card · Apple Pay · Google Pay · Bank transfer</p>
          <h1 className="hero__title">Buy and sell crypto in minutes</h1>
          <p className="hero__lead">
            We compare licensed payment partners on every order and show you the best price before you pay.
          </p>
          <ul className="hero__points">
            {[
              'Coins go to your own wallet or to our in-app wallet',
              'BTC, USDT and USDC on TRC20, ERC20 and BEP20',
              'Payments and identity checks handled by licensed partners',
            ].map((t) => (
              <li key={t}>
                <Icon name="check" size={22} color="var(--accent)" style={{ marginTop: 1 }} />
                {t}
              </li>
            ))}
          </ul>
          <div className="hero__partners">
            <p className="hero__partners-label">Offers from partners such as</p>
            <p className="hero__partners-list">
              <span>Transak</span>
              <span>MoonPay</span>
              <span>Banxa</span>
              <span>Ramp</span>
            </p>
          </div>
        </section>
        <TradeWidget />
      </main>

      <section id="how" aria-labelledby="how-title" className="container how">
        <h2 id="how-title" className="how__title">
          How it works
        </h2>
        <div className="how__grid">
          {STEPS.map((s, i) => (
            <div key={s.title} className="how__step">
              <p className="how__num">{String(i + 1).padStart(2, '0')}</p>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </div>
          ))}
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}


function TradeWidget() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { me } = useUser();
  const { current } = useProfiles();
  const initial = loadDraft();
  const [d, setD] = useState<TradeDraft>(() => ({
    mode: (params.get('mode') as 'sell') ?? initial?.mode ?? 'buy',
    fiat: initial?.fiat ?? 'USD',
    coin: initial?.coin ?? 'USDT',
    network: initial?.network ?? 'TRC20',
    amount: initial?.amount ?? '500',
    dest: initial?.dest ?? 'inapp',
    address: initial?.address ?? '',
  }));
  const set = (patch: Partial<TradeDraft>) => setD((x) => ({ ...x, ...patch }));
  useEffect(() => {
    const m = params.get('mode');
    if (m === 'sell' || m === 'buy') set({ mode: m });
    else set({ mode: 'buy' });
  }, [params]);

  const isBuy = d.mode === 'buy';
  const amount = parseFloat(d.amount);
  const asset = assetOf(d);
  const payouts = useQuery<{ accounts: { id: string; label: string; detail: string }[] }>(me && !isBuy ? '/v1/me/payout-accounts' : null, { as: 'user' });
  const payout = payouts.data?.accounts.find((a) => a.id === d.payoutAccountId) ?? payouts.data?.accounts[0];

  // Live quote: refreshed when inputs change and before the price expires.
  const key = useDebounced(JSON.stringify([d.mode, d.fiat, asset, d.amount, d.dest]), 350);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [qErr, setQErr] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!(amount > 0)) {
      setQuote(null);
      return;
    }
    const ctl = new AbortController();
    request<Quote>('/v1/quotes', {
      as: me ? 'user' : undefined,
      signal: ctl.signal,
      body: {
        side: isBuy ? 'BUY' : 'SELL',
        asset,
        fiatCurrency: d.fiat,
        ...(isBuy ? { fiatAmount: amount } : { cryptoAmount: amount }),
        destination: d.dest,
      },
    })
      .then((q) => {
        setQuote(q);
        setQErr(null);
      })
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') {
          setQuote(null);
          setQErr(e);
        }
      });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tick, me?.id]);
  const left = useCountdown(quote?.expiresAt);
  useEffect(() => {
    if (quote && left === 0) setTick((t) => t + 1);
  }, [left, quote]);

  const best = quote?.offers[0];
  const dp = d.coin === 'BTC' ? 5 : 2;
  const receive = best ? (isBuy ? num(best.receive, dp) : num(best.receive, 2)) : '—';
  const addressOk = !isBuy || d.dest === 'inapp' || d.address.trim().length > 20;
  const canGo = !!best && addressOk && (isBuy || !!payout || !me);

  const go = () => {
    const draft = { ...d, payoutAccountId: payout?.id, quote: quote ?? undefined };
    saveDraft(draft);
    navigate(me ? '/offers' : '/signin?next=/offers');
  };

  const coinLabel = useMemo(() => (d.coin === 'BTC' ? 'BTC' : `${d.coin} · ${d.network}`), [d.coin, d.network]);

  return (
    <section aria-label="Buy or sell crypto" className="trade">
      <div className="trade__tabs">
        <button type="button" className="trade__tab" aria-pressed={isBuy} onClick={() => navigate('/')}>
          Buy
        </button>
        <button type="button" className="trade__tab" aria-pressed={!isBuy} onClick={() => navigate('/?mode=sell')}>
          Sell
        </button>
      </div>

      <label htmlFor="pay" className="trade__label trade__label--first">
        {isBuy ? 'You pay' : 'You sell'}
      </label>
      <div className="trade__amount">
        <input id="pay" value={d.amount} inputMode="decimal" onChange={(e) => set({ amount: e.target.value.replace(/[^\d.]/g, '') })} />
        <CurrencySelect label={isBuy ? 'Currency you pay' : 'Coin you sell'} value={isBuy ? d.fiat : d.coin} options={isBuy ? FIATS : [...COINS]} onChange={(v) => set(isBuy ? { fiat: v } : { coin: v as TradeDraft['coin'] })} />
      </div>

      <p className="trade__label">You get (estimate)</p>
      <div className="trade__amount trade__amount--readonly">
        <span className="trade__amount-value" aria-live="polite">
          {receive}
        </span>
        <CurrencySelect label={isBuy ? 'Coin you get' : 'Currency you get'} value={isBuy ? d.coin : d.fiat} options={isBuy ? [...COINS] : FIATS} onChange={(v) => set(isBuy ? { coin: v as TradeDraft['coin'] } : { fiat: v })} />
      </div>

      {d.coin !== 'BTC' && (
        <>
          <p className="trade__label">Network</p>
          <div className="trade__options">
            {NETWORKS.map((n) => (
              <button key={n} type="button" className="option" aria-pressed={d.network === n} onClick={() => set({ network: n })}>
                {d.coin} · {n}
              </button>
            ))}
          </div>
        </>
      )}

      <p className="trade__label">{isBuy ? 'Deliver to' : 'Send from'}</p>
      <div className="trade__options trade__options--2">
        <button type="button" className="option" aria-pressed={d.dest === 'inapp'} onClick={() => set({ dest: 'inapp' })}>
          {current?.type === 'BUSINESS' ? `${profileLabel(current)} wallet` : 'In-app wallet'}
        </button>
        <button type="button" className="option" aria-pressed={d.dest === 'external'} onClick={() => set({ dest: 'external' })}>
          External wallet
        </button>
      </div>

      {isBuy && d.dest === 'inapp' && me && (
        <p className="cell-sub" style={{ marginTop: 8 }}>
          Delivered to your {d.coin === 'BTC' ? 'BTC' : `${d.coin} (${d.network})`} wallet{current?.type === 'BUSINESS' ? ` in ${profileLabel(current)}` : ''}. We make the wallet for you if you do not have one yet.
        </p>
      )}

      {isBuy && d.dest === 'external' && (
        <>
          <label htmlFor="addr" className="field-label" style={{ marginTop: 12 }}>
            Your wallet address ({d.coin === 'BTC' ? 'BTC' : d.network})
          </label>
          <input id="addr" className="input input--lg" placeholder="Paste address" value={d.address} onChange={(e) => set({ address: e.target.value.trim() })} />
        </>
      )}

      {!isBuy && (
        <>
          <p className="trade__label">Payout to</p>
          <div className="trade__payout">
            <Icon name="bank" color="var(--muted)" />
            {me ? (
              payout ? (
                <>
                  <span>
                    {payout.label} · {payout.detail}
                  </span>
                  {(payouts.data?.accounts.length ?? 0) > 1 && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        const list = payouts.data!.accounts;
                        set({ payoutAccountId: list[(list.indexOf(payout) + 1) % list.length]!.id });
                      }}
                    >
                      Change
                    </button>
                  )}
                </>
              ) : (
                <span>
                  <Link to="/wallet#payout">Add a bank account or card</Link> to sell.
                </span>
              )
            ) : (
              <span>Sign in to choose a bank account or card</span>
            )}
          </div>
        </>
      )}

      <div className="offer">
        <div className="offer__head">
          <span>{best ? `Best offer · ${best.name}` : 'Finding offers…'}</span>
          {quote && quote.offers.length > 1 && (
            <button type="button" className="link-btn" style={{ padding: 0 }} onClick={go}>
              Compare {quote.offers.length} offers
            </button>
          )}
        </div>
        {best && (
          <dl className="offer__fees">
            <dt>Partner fee</dt>
            <dd>
              {num(best.partnerFee)} {d.fiat}
            </dd>
            <dt>Platform fee</dt>
            <dd>
              {num(best.platformFee)} {d.fiat}
            </dd>
            <dt>Price</dt>
            <dd>
              1 {d.coin} = {num(quote!.price, quote!.price > 100 ? 0 : 4)} {d.fiat}
            </dd>
          </dl>
        )}
      </div>
      <ErrorNote error={qErr} />

      <button type="button" className="trade__cta" style={{ border: 0, width: '100%', cursor: canGo ? 'pointer' : 'not-allowed', opacity: canGo ? 1 : 0.6 }} disabled={!canGo} onClick={go}>
        {me ? (isBuy ? 'Continue to payment' : 'Continue to sell') : 'Sign in to continue'}
      </button>
      <p className="trade__fine">
        {quote ? `Price held for ${mmss(left)}. ` : ''}The partner runs the payment and identity check. {coinLabel}.
      </p>
    </section>
  );
}

function CurrencySelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <label className="trade__currency" style={{ position: 'relative', cursor: 'pointer' }}>
      <span className="sr-only">{label}</span>
      {value}
      <Icon name="chevronDown" size={14} strokeWidth={2.5} />
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}
