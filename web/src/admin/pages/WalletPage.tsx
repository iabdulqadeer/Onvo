import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, Card, KvRow, Pill } from '../../components/ui';

const ASSETS = [
  { name: 'USDT (TRC20)', hot: '38,200.00', cold: '412,000.00', owed: '446,880.00', pct: '76%', note: '76% of 50,000', low: false },
  { name: 'USDT (ERC20)', hot: '12,400.00', cold: '96,000.00', owed: '107,950.00', pct: '62%', note: '62% of 20,000', low: false },
  { name: 'USDC (ERC20)', hot: '9,450.00', cold: '140,000.00', owed: '148,720.00', pct: '19%', note: 'Low: top up from cold', low: true },
  { name: 'BTC', hot: '0.8400', cold: '11.2000', owed: '11.9810', pct: '56%', note: '56% of 1.5', low: false },
];

const RECON = [
  { k: 'Wallets vs ledger', v: 'Balanced', cls: 'text-success' },
  { k: 'Partner reports vs orders', v: '1 gap', cls: 'text-warn' },
  { k: 'Unmatched deposits', v: 'None', cls: 'text-success' },
];

const PENDING = [
  { id: 'w1', user: 'l.novak@example.com', amount: '8,500.00 USDT', to: 'TBx2…Q9aZ', lowRisk: true, when: '12 min ago' },
  { id: 'w2', user: 'm.dube@example.com', amount: '0.2500 BTC', to: 'bc1q…7mkd', lowRisk: false, when: '26 min ago' },
  { id: 'w3', user: 'p.reyes@example.com', amount: '5,000.00 USDC', to: '0x91…c0F3', lowRisk: true, when: '41 min ago' },
];

type Decision = 'approved' | 'rejected';

export function WalletPage() {
  const [decided, setDecided] = useState<Record<string, Decision>>({});

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Wallet operations</h1>
        <button type="button" className="btn btn--secondary">
          Run reconciliation
        </button>
        <button type="button" className="btn btn--primary">
          Request hot wallet top-up
        </button>
      </div>

      <div className="split">
        <Card head="bar" title="Balances" labelledBy="bals" className="split__main">
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 640 }}>
              <thead>
                <tr>
                  <th scope="col">Asset</th>
                  <th scope="col" className="r">Hot wallet</th>
                  <th scope="col" className="r">Cold storage</th>
                  <th scope="col" className="r">Owed to users</th>
                  <th scope="col">Hot vs daily limit</th>
                </tr>
              </thead>
              <tbody>
                {ASSETS.map((a) => (
                  <tr key={a.name}>
                    <td style={{ fontWeight: 600 }}>{a.name}</td>
                    <td className="r num">{a.hot}</td>
                    <td className="r num">{a.cold}</td>
                    <td className="r num">{a.owed}</td>
                    <td style={{ minWidth: 160 }}>
                      <Bar pct={a.pct} low={a.low} />
                      <span className={a.low ? 'text-warn' : 'text-muted'} style={{ display: 'block', marginTop: 4, fontSize: 12.5 }}>
                        {a.note}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title="Last reconciliation"
          sub="Today 06:00 · on-chain balances vs ledger, partner reports vs orders"
          labelledBy="recon"
          className="split__side"
        >
          {RECON.map((r) => (
            <KvRow key={r.k} k={r.k} v={r.v} vClass={r.cls} />
          ))}
          <a href="#" style={{ display: 'inline-block', marginTop: 8, padding: '6px 0', fontSize: 14, fontWeight: 600 }}>
            Open report
          </a>
        </Card>
      </div>

      <Card
        head="bar"
        title="Withdrawals waiting for approval"
        sub="Above the manual approval amount. Approving signs and sends from the hot wallet."
        labelledBy="pending"
        className="mt-20"
      >
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 820 }}>
            <thead>
              <tr>
                <th scope="col">User</th>
                <th scope="col" className="r">Amount</th>
                <th scope="col">To address</th>
                <th scope="col">Screening</th>
                <th scope="col">Requested</th>
                <th scope="col" className="r">Decision</th>
              </tr>
            </thead>
            <tbody>
              {PENDING.map((w) => {
                const d = decided[w.id];
                return (
                  <tr key={w.id}>
                    <td>
                      <Link to={`/admin/users/${w.user.split('@')[0]}`} className="strong">
                        {w.user}
                      </Link>
                    </td>
                    <td className="r num" style={{ fontWeight: 600 }}>
                      {w.amount}
                    </td>
                    <td className="mono">{w.to}</td>
                    <td>
                      <Pill tone={w.lowRisk ? 'success' : 'warn'}>{w.lowRisk ? 'Low risk' : 'Medium risk'}</Pill>
                    </td>
                    <td className="muted">{w.when}</td>
                    <td className="r" style={{ whiteSpace: 'nowrap' }}>
                      {d ? (
                        <span style={{ fontWeight: 600 }} className={d === 'approved' ? 'text-success' : 'text-danger'}>
                          {d === 'approved' ? 'Approved · sending' : 'Rejected'}
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="btn btn--danger-text btn--sm"
                            style={{ marginRight: 6 }}
                            onClick={() => setDecided({ ...decided, [w.id]: 'rejected' })}
                          >
                            Reject
                          </button>
                          <button type="button" className="btn btn--primary btn--sm" onClick={() => setDecided({ ...decided, [w.id]: 'approved' })}>
                            Approve
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
