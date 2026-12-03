import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api/client';
import { ago, amt, num } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import type { Transfer, WalletInfo } from '../../api/types';
import { ErrorNote, LiveBadge } from '../../components/states';
import { Card, Pill } from '../../components/ui';
import { AddressBox, depositHint, QrCode, SendModal } from '../cryptoUi';
import { useProfiles } from '../profiles';
import { SiteFooter, SiteHeader } from '../SiteHeader';
import { useUser } from '../userAuth';

type WTransfer = Transfer & { internal?: boolean; confirmations?: number | null; providerStatus?: string | null; failedReason?: string | null; explorerUrl?: string | null };

const STATUS: Record<string, { label: string; tone: 'success' | 'info' | 'warn' | 'danger' | 'neutral' }> = {
  COMPLETED: { label: 'Completed', tone: 'success' },
  PROCESSING: { label: 'Processing', tone: 'info' },
  SENT: { label: 'On the network', tone: 'info' },
  PENDING_APPROVAL: { label: 'In review', tone: 'warn' },
  HELD: { label: 'In review', tone: 'warn' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  FAILED: { label: 'Failed', tone: 'danger' },
};

export function WalletDetailPage() {
  const { walletId } = useParams();
  const { me } = useUser();
  const { meta, current } = useProfiles();
  const q = useQuery<{ wallet: WalletInfo; transfers: WTransfer[] }>(`/v1/wallets/${walletId}`, {
    as: 'user',
    liveOn: ['balances.updated', 'transfer.updated', 'wallet.updated', 'swap.completed'],
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const rename = useAction(async () => {
    await request(`/v1/wallets/${walletId}`, { as: 'user', method: 'PATCH', body: { label: editing } });
    setEditing(null);
    await q.reload();
  });
  if (!me) return null;
  const w = q.data?.wallet;
  const flags = meta?.crypto.assets.find((a) => a.code === w?.asset);
  const canSend = !!meta?.crypto.features.withdrawals && flags?.withdrawals !== false && current?.status === 'ACTIVE' && Number(w?.balance ?? 0) > 0;
  const canReceive = !!meta?.crypto.features.deposits && flags?.deposits !== false;

  return (
    <div className="site">
      <SiteHeader />
      <main className="container page">
        <p className="cell-sub">
          <Link to="/wallet">← Wallet</Link>
        </p>
        <ErrorNote error={q.error} />
        {w && (
          <>
            <div className="wallet-head">
              {editing === null ? (
                <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <h1 className="page__title" style={{ margin: 0 }}>
                    {w.label}
                  </h1>
                  <button type="button" className="link-btn" onClick={() => setEditing(w.label)}>
                    Rename
                  </button>
                  <LiveBadge as="user" />
                </div>
              ) : (
                <form
                  className="inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void rename.run();
                  }}
                >
                  <input className="input" aria-label="Wallet label" maxLength={40} autoFocus value={editing} onChange={(e) => setEditing(e.target.value)} />
                  <button className="btn btn--primary btn--sm" disabled={rename.busy || !editing.trim()}>
                    Save
                  </button>
                  <button type="button" className="btn btn--secondary btn--sm" onClick={() => setEditing(null)}>
                    Cancel
                  </button>
                </form>
              )}
            </div>
            <p className="page__lead">
              {w.name} · {w.assetLabel}
              {w.testnet && ' · test network'}
            </p>
            <ErrorNote error={rename.error} />

            <div className="wallet-grid">
              <div className="stack">
                <Card title="Balance" labelledBy="wbal">
                  <p className="offer-card__get" style={{ margin: '4px 0 4px', fontSize: 34 }} aria-live="polite">
                    {amt(w.balance)} {w.coin}
                  </p>
                  <p className="cell-sub">≈ ${num(w.usd)}</p>
                  <div className="btn-row">
                    <Link to="/" className="btn btn--primary btn--md">
                      Buy {w.coin}
                    </Link>
                    {meta?.crypto.features.swap && flags?.swap !== false && (
                      <Link to={`/swap?from=${w.asset}`} className="btn btn--secondary btn--md">
                        Swap
                      </Link>
                    )}
                    {meta?.crypto.features.withdrawals && (
                      <button type="button" className="btn btn--secondary btn--md" disabled={!canSend} onClick={() => setSending(true)}>
                        Send
                      </button>
                    )}
                  </div>
                </Card>
                <Card title="History" labelledBy="whist">
                  {q.data!.transfers.length === 0 && <p className="empty">No transfers in this wallet yet.</p>}
                  {q.data!.transfers.map((t) => {
                    const s = STATUS[t.status] ?? { label: t.status, tone: 'neutral' as const };
                    return (
                      <div key={t.id} className="activity-row">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600 }}>
                            {t.direction === 'IN' ? 'Received' : 'Sent'}
                            {t.internal ? ' (Onvo)' : ''}
                          </div>
                          <div className="cell-sub">
                            {t.direction === 'OUT' ? `To ${t.label || `${t.address.slice(0, 6)}…${t.address.slice(-4)}`}` : t.status === 'PROCESSING' && t.providerStatus ? `${t.providerStatus} confirmations` : 'Deposit'} · {ago(t.createdAt)}
                            {t.explorerUrl && (
                              <>
                                {' · '}
                                <a href={t.explorerUrl} target="_blank" rel="noreferrer">
                                  Explorer
                                </a>
                              </>
                            )}
                          </div>
                          {t.failedReason && <div className="cell-sub">{t.failedReason}</div>}
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 600 }}>
                            {t.direction === 'IN' ? '+' : '−'}
                            {amt(t.amount)} {t.coin}
                          </div>
                          <Pill tone={s.tone} size="xs">
                            {s.label}
                          </Pill>
                        </div>
                      </div>
                    );
                  })}
                </Card>
              </div>
              <div className="stack">
                <Card title="Receive" labelledBy="wrecv">
                  {canReceive ? (
                    <div className="receive receive--stack">
                      <QrCode value={w.address} />
                      <p className="cell-sub">{depositHint(w)}</p>
                      <AddressBox address={w.address} />
                      <p className="cell-sub">In-app buys of {w.assetLabel} are delivered to this address.</p>
                    </div>
                  ) : (
                    <p className="warn-note">Deposits of {w.assetLabel} are paused right now. Do not send coins to this wallet until they reopen.</p>
                  )}
                </Card>
              </div>
            </div>
          </>
        )}
      </main>
      <SiteFooter />
      {sending && w && (
        <SendModal sources={[{ asset: w.asset, coin: w.coin, network: w.network, label: w.label, amount: w.balance }]} me={me} initialAsset={w.asset} onClose={() => setSending(false)} />
      )}
    </div>
  );
}
