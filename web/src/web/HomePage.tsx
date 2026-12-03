import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';

type Mode = 'buy' | 'sell';
type Dest = 'inapp' | 'external';
const NETWORKS = ['TRC20', 'ERC20', 'BEP20'] as const;
type Network = (typeof NETWORKS)[number];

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

      <section aria-labelledby="how" className="container how">
        <h2 id="how" className="how__title">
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

      <footer className="site-footer">
        <div className="container site-footer__inner">
          <span>[BRAND] is operated by [PARENT COMPANY], Zambia. [LICENCE DETAILS]</span>
          <span className="site-footer__links">
            <a href="#">Terms</a>
            <a href="#">Privacy</a>
            <a href="#">Supported countries</a>
          </span>
        </div>
      </footer>
    </div>
  );
}

function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link to="/" className="brand">
          [BRAND]
        </Link>
        <nav aria-label="Main" className="site-nav">
          <a href="#" aria-current="page">
            Buy
          </a>
          <a href="#">Sell</a>
          <a href="#">Wallet</a>
          <a href="#">Help</a>
        </nav>
        <div className="site-header__actions">
          <a href="#" className="site-header__signin">
            Sign in
          </a>
          <a href="#" className="site-header__cta">
            Create account
          </a>
        </div>
      </div>
    </header>
  );
}

function TradeWidget() {
  const [mode, setMode] = useState<Mode>('buy');
  const [dest, setDest] = useState<Dest>('inapp');
  const [net, setNet] = useState<Network>('TRC20');
  const [amount, setAmount] = useState('500');
  const isBuy = mode === 'buy';

  return (
    <section aria-label="Buy or sell crypto" className="trade">
      <div className="trade__tabs">
        <button type="button" className="trade__tab" aria-pressed={isBuy} onClick={() => setMode('buy')}>
          Buy
        </button>
        <button type="button" className="trade__tab" aria-pressed={!isBuy} onClick={() => setMode('sell')}>
          Sell
        </button>
      </div>

      <label htmlFor="pay" className="trade__label trade__label--first">
        {isBuy ? 'You pay' : 'You sell'}
      </label>
      <div className="trade__amount">
        <input id="pay" value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} />
        <button type="button" className="trade__currency">
          {isBuy ? 'USD' : 'USDT'}
          <Icon name="chevronDown" size={14} strokeWidth={2.5} />
        </button>
      </div>

      <p className="trade__label">You get (estimate)</p>
      <div className="trade__amount trade__amount--readonly">
        <span className="trade__amount-value">487.90</span>
        <button type="button" className="trade__currency">
          {isBuy ? 'USDT' : 'USD'}
          <Icon name="chevronDown" size={14} strokeWidth={2.5} />
        </button>
      </div>

      <p className="trade__label">Network</p>
      <div className="trade__options">
        {NETWORKS.map((n) => (
          <button key={n} type="button" className="option" aria-pressed={net === n} onClick={() => setNet(n)}>
            USDT · {n}
          </button>
        ))}
      </div>

      <p className="trade__label">{isBuy ? 'Deliver to' : 'Send from'}</p>
      <div className="trade__options trade__options--2">
        <button type="button" className="option" aria-pressed={dest === 'inapp'} onClick={() => setDest('inapp')}>
          In-app wallet
        </button>
        <button type="button" className="option" aria-pressed={dest === 'external'} onClick={() => setDest('external')}>
          External wallet
        </button>
      </div>

      {isBuy && dest === 'external' && (
        <>
          <label htmlFor="addr" className="field-label" style={{ marginTop: 12 }}>
            Your wallet address ({net})
          </label>
          <input id="addr" className="input input--lg" placeholder="Paste address" />
        </>
      )}

      {!isBuy && (
        <>
          <p className="trade__label">Payout to</p>
          <div className="trade__payout">
            <Icon name="bank" color="var(--muted)" />
            <span>Bank transfer · EUR account ···· 4410</span>
            <a href="#">Change</a>
          </div>
        </>
      )}

      <div className="offer">
        <div className="offer__head">
          <span>Best offer · Transak</span>
          <a href="#">Compare 3 offers</a>
        </div>
        <dl className="offer__fees">
          <dt>Partner fee</dt>
          <dd>9.50 USD</dd>
          <dt>Platform fee</dt>
          <dd>2.50 USD</dd>
          <dt>Network fee</dt>
          <dd>0.10 USD</dd>
        </dl>
      </div>

      <a href="#" className="trade__cta">
        {isBuy ? 'Continue to payment' : 'Continue to sell'}
      </a>
      <p className="trade__fine">Price held for 0:42. The partner runs the payment and identity check.</p>
    </section>
  );
}
