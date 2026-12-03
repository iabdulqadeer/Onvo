import { useState } from 'react';
import { Card } from '../../components/ui';

/** Example partner fee used by the preview, per the design. */
const PARTNER_FEE_RATE = 0.019;

const RULES = [
  { country: 'All countries', method: 'Any', coin: 'Any', dir: 'Buy', fee: '0.50%', min: '1.00 USD', base: true },
  { country: 'All countries', method: 'Any', coin: 'Any', dir: 'Sell', fee: '0.50%', min: '1.00 USD', base: true },
  { country: 'All countries', method: 'Bank transfer', coin: 'USDT, USDC', dir: 'Buy', fee: '0.30%', min: '1.00 USD', base: false },
  { country: 'Germany', method: 'Card', coin: 'Any', dir: 'Buy', fee: '0.60%', min: '1.50 USD', base: false },
  { country: 'Nigeria', method: 'Any', coin: 'USDT', dir: 'Sell', fee: '0.40%', min: '0.50 USD', base: false },
  { country: 'Brazil', method: 'PIX', coin: 'Any', dir: 'Buy', fee: '0.40%', min: '0.50 USD', base: false },
];

export function FeesPage() {
  const [amt, setAmt] = useState('500');
  const [pct, setPct] = useState('0.5');
  const amount = parseFloat(amt) || 0;
  const partnerFee = amount * PARTNER_FEE_RATE;
  const platformFee = (amount * (parseFloat(pct) || 0)) / 100;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Fees</h1>
        <button type="button" className="btn btn--primary">
          Add fee rule
        </button>
      </div>
      <p className="page-desc">Our platform fee, added on top of the partner's quote. The most specific matching rule wins.</p>

      <div className="split">
        <Card head="bar" title="Fee rules" labelledBy="frules" className="split__main">
          <div className="table-wrap">
            <table className="table table--dense" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th scope="col">Country</th>
                  <th scope="col">Payment method</th>
                  <th scope="col">Coin</th>
                  <th scope="col">Direction</th>
                  <th scope="col" className="r">Fee</th>
                  <th scope="col" className="r">Minimum</th>
                  <th scope="col" className="r">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {RULES.map((r) => (
                  <tr key={`${r.country}-${r.method}-${r.coin}-${r.dir}`}>
                    <td style={{ fontWeight: r.base ? 600 : 400 }}>{r.country}</td>
                    <td>{r.method}</td>
                    <td>{r.coin}</td>
                    <td>{r.dir}</td>
                    <td className="r num" style={{ fontWeight: 600 }}>
                      {r.fee}
                    </td>
                    <td className="r num">{r.min}</td>
                    <td className="r">
                      <a href="#" style={{ fontWeight: 600, fontSize: 13, padding: '8px 0' }}>
                        Edit
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Preview a quote" sub="See what a user pays under a fee." labelledBy="preview" className="split__side">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginTop: 4 }}>
            <div>
              <label htmlFor="pv-amt" className="field-label">
                Order, USD
              </label>
              <input id="pv-amt" className="input" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} />
            </div>
            <div>
              <label htmlFor="pv-fee" className="field-label">
                Platform fee, %
              </label>
              <input id="pv-fee" className="input" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} />
            </div>
          </div>
          <dl style={{ margin: '14px 0 0', display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px 12px', fontSize: 14 }}>
            <dt className="muted">Partner fee (example 1.9%)</dt>
            <dd className="num" style={{ margin: 0, textAlign: 'right' }}>
              {partnerFee.toFixed(2)} USD
            </dd>
            <dt className="muted">Platform fee</dt>
            <dd className="num" style={{ margin: 0, textAlign: 'right' }}>
              {platformFee.toFixed(2)} USD
            </dd>
            <dt style={{ fontWeight: 600, paddingTop: 8, borderTop: '1px solid var(--line-soft)' }}>User receives</dt>
            <dd className="num" style={{ margin: 0, paddingTop: 8, borderTop: '1px solid var(--line-soft)', textAlign: 'right', fontWeight: 600 }}>
              {(amount - partnerFee - platformFee).toFixed(2)} USDT
            </dd>
          </dl>
          <p style={{ marginTop: 12, fontSize: 12.5, lineHeight: 1.5 }} className="muted">
            Network fees come from each partner's quote and are not shown here.
          </p>
        </Card>
      </div>
    </>
  );
}
