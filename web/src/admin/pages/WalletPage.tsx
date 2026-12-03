import { useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api/client';
import { ago, dayTime, num, short } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import type { Transfer } from '../../api/types';
import { useNow } from '../../api/useDebounced';
import { Empty, ErrorNote, Modal } from '../../components/states';
import { Bar, Card, KvRow, Pill } from '../../components/ui';
import { useStaff } from '../staffAuth';

interface Asset {
  asset: string;
  label: string;
  hot: string;
  cold: string;
  owed: string;
  dailyLimit: string;
  pct: number;
  low: boolean;
}
interface Data {
  assets: Asset[];
  pending: Transfer[];
  reconciliation: { ranAt: string; ranBy: string; results: { k: string; v: string; tone: string }[] } | null;
  manualApprovalUsd: number;
}

const RISK = { LOW: ['success', 'Low risk'], MEDIUM: ['warn', 'Medium risk'], HIGH: ['danger', 'High risk'] } as const;

export function WalletPage() {
  const { can } = useStaff();
  const now = useNow();
  const { data, error, reload } = useQuery<Data>('/admin/v1/wallet', { as: 'staff', liveOn: ['transfer.updated', 'wallet.updated', 'stats.changed'] });
  const [topUp, setTopUp] = useState(false);
  const recon = useAction(async () => {
    await request('/admin/v1/wallet/reconcile', { as: 'staff', body: {} });
    await reload();
  });
  const decide = useAction(async (id: string, d: 'approve' | 'reject') => {
    await request(`/admin/v1/withdrawals/${id}/${d}`, { as: 'staff', body: {} });
    await reload();
  });
  const approve = can('withdrawals.approve');

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Wallet operations</h1>
        {can('reports.export') && (
          <button type="button" className="btn btn--secondary" disabled={recon.busy} onClick={() => void recon.run()}>
            {recon.busy ? 'Reconciling…' : 'Run reconciliation'}
          </button>
        )}
        {approve && (
          <button type="button" className="btn btn--primary" onClick={() => setTopUp(true)}>
            Request hot wallet top-up
          </button>
        )}
      </div>
      <ErrorNote error={error ?? recon.error ?? decide.error} />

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
                {data?.assets.map((a) => {
                  const dp = a.asset === 'BTC' ? 4 : 2;
                  return (
                    <tr key={a.asset}>
                      <td style={{ fontWeight: 600 }}>{a.label}</td>
                      <td className="r num">{num(a.hot, dp)}</td>
                      <td className="r num">{num(a.cold, dp)}</td>
                      <td className="r num">{num(a.owed, dp)}</td>
                      <td style={{ minWidth: 160 }}>
                        <Bar pct={`${Math.min(100, a.pct)}%`} low={a.low} />
                        <span className={a.low ? 'text-warn' : 'text-muted'} style={{ display: 'block', marginTop: 4, fontSize: 12.5 }}>
                          {a.low ? 'Low: top up from cold' : `${a.pct}% of ${num(a.dailyLimit, a.asset === 'BTC' ? 1 : 0)}`}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <Card
          title="Last reconciliation"
          sub={data?.reconciliation ? `${dayTime(data.reconciliation.ranAt)} · ${data.reconciliation.ranBy} · on-chain balances vs ledger, partner reports vs orders` : 'Not run yet'}
          labelledBy="recon"
          className="split__side"
        >
          {data?.reconciliation?.results.map((r) => (
            <KvRow key={r.k} k={r.k} v={r.v} vClass={`text-${r.tone}`} />
          ))}
        </Card>
      </div>

      <Card
        head="bar"
        title="Withdrawals waiting for approval"
        sub={`Above ${data ? num(data.manualApprovalUsd, 0) : '…'} USD, medium-risk or held by screening. Approving signs and sends from the hot wallet.`}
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
              {data?.pending.map((w) => (
                <tr key={w.id}>
                  <td>
                    <Link to={`/admin/users/${w.user!.email.split('@')[0]}`} className="strong">
                      {w.user!.email}
                    </Link>
                  </td>
                  <td className="r num" style={{ fontWeight: 600 }}>
                    {num(w.amount, w.coin === 'BTC' ? 4 : 2)} {w.coin}
                  </td>
                  <td className="mono">{short(w.address)}</td>
                  <td>
                    <Pill tone={RISK[w.risk][0]}>{RISK[w.risk][1]}</Pill>
                  </td>
                  <td className="muted">{ago(w.createdAt, now)}</td>
                  <td className="r" style={{ whiteSpace: 'nowrap' }}>
                    {approve ? (
                      <>
                        <button type="button" className="btn btn--danger-text btn--sm" style={{ marginRight: 6 }} disabled={decide.busy} onClick={() => void decide.run(w.id, 'reject')}>
                          Reject
                        </button>
                        <button type="button" className="btn btn--primary btn--sm" disabled={decide.busy} onClick={() => void decide.run(w.id, 'approve')}>
                          Approve
                        </button>
                      </>
                    ) : (
                      <span className="muted">Finance approves</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data && !data.pending.length && <Empty>Nothing waiting. New requests appear here as they come in.</Empty>}
        </div>
      </Card>

      {topUp && data && <TopUp assets={data.assets} onClose={() => setTopUp(false)} onSaved={reload} />}
    </>
  );
}

function TopUp({ assets, onClose, onSaved }: { assets: Asset[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const low = assets.find((a) => a.low) ?? assets[0]!;
  const [asset, setAsset] = useState(low.asset);
  const a = assets.find((x) => x.asset === asset)!;
  const [amount, setAmount] = useState(() => String(Math.max(0, Math.round(Number(low.dailyLimit) * 0.6 - Number(low.hot)))));
  const save = useAction(async () => {
    await request('/admin/v1/wallet/top-up', { as: 'staff', body: { asset, amount: Number(amount) } });
    await onSaved();
    onClose();
  });
  return (
    <Modal
      title="Top up the hot wallet"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy || !(Number(amount) > 0)} onClick={() => void save.run()}>
            Move from cold storage
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div>
          <label htmlFor="tu-a" className="field-label">Asset</label>
          <select id="tu-a" className="select" value={asset} onChange={(e) => setAsset(e.target.value)}>
            {assets.map((x) => (
              <option key={x.asset} value={x.asset}>
                {x.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tu-n" className="field-label">Amount</label>
          <input id="tu-n" className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Hot {num(a.hot, 2)} · cold {num(a.cold, 2)} · daily limit {num(a.dailyLimit, 2)}
        </p>
      </div>
      <ErrorNote error={save.error} />
    </Modal>
  );
}
