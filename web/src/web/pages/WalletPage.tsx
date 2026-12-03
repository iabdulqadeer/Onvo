import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { request } from '../../api/client';
import { ago, amt, num } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import type { ActivityItem, CreatableAsset, Me, WalletInfo } from '../../api/types';
import { ErrorNote, LiveBadge, Modal } from '../../components/states';
import { Card, OtpInput, Pill } from '../../components/ui';
import { AddressBox, BusinessModal, CreateWalletModal, depositHint, ProfileNotice, QrCode, SendModal, WalletRow } from '../cryptoUi';
import { ProfileSwitcher, useProfiles } from '../profiles';
import { SiteFooter, SiteHeader } from '../SiteHeader';
import { CUSTOMER_TONE } from '../tone';
import { useUser } from '../userAuth';

interface Balance {
  asset: string;
  coin: string;
  network: string;
  label: string;
  amount: string;
  usd: string;
}
interface Wallet {
  balances: Balance[];
  totalUsd: string;
}
interface PayoutAccount {
  id: string;
  label: string;
  detail: string;
  method: string;
  currency: string;
}

const KYC_LABEL: Record<Me['kycStatus'], string> = {
  NOT_STARTED: 'Not verified',
  PENDING: 'Checking…',
  LEVEL1: 'Verified · Level 1',
  LEVEL2: 'Verified · Level 2',
  REJECTED: 'Not approved',
};

export function WalletPage() {
  const { me } = useUser();
  const { current, meta } = useProfiles();
  const navigate = useNavigate();
  const live = ['balances.updated', 'order.updated', 'transfer.updated', 'swap.completed', 'wallet.updated'];
  const wallet = useQuery<Wallet>('/v1/wallet', { as: 'user', liveOn: live });
  const wallets = useQuery<{ wallets: WalletInfo[]; creatable: CreatableAsset[] }>('/v1/wallets', { as: 'user', liveOn: live });
  const [filter, setFilter] = useState<'all' | 'buys' | 'sells' | 'transfers' | 'swaps'>('all');
  const activity = useQuery<{ items: ActivityItem[] }>(`/v1/activity?filter=${filter}`, { as: 'user', liveOn: ['order.updated', 'transfer.updated', 'swap.completed'] });
  const [modal, setModal] = useState<null | 'send' | 'receive' | '2fa' | 'payout' | 'create' | 'business'>(null);
  if (!me) return null;
  const verified = me.kycStatus === 'LEVEL1' || me.kycStatus === 'LEVEL2';
  const f = meta?.crypto.features;
  const active = current?.status === 'ACTIVE';
  const held = wallet.data?.balances.filter((b) => Number(b.amount) > 0) ?? [];
  const sendable = held.filter((b) => meta?.crypto.assets.find((a) => a.code === b.asset)?.withdrawals !== false);
  const list = wallets.data?.wallets ?? [];

  return (
    <div className="site">
      <SiteHeader />
      <main className="container page">
        <div className="wallet-head">
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <h1 className="page__title" style={{ margin: 0 }}>
              Wallet
            </h1>
            <LiveBadge as="user" />
          </div>
          <ProfileSwitcher onApply={verified ? () => setModal('business') : undefined} />
        </div>
        <p className="page__lead">
          {current?.type === 'BUSINESS' ? `${current.businessName}: business wallets, kept apart from your personal ones.` : `Hi ${me.name || me.email}. Balances and orders update as they happen.`}
        </p>
        <ProfileNotice profile={current} />

        <div className="wallet-grid">
          <div className="stack">
            <Card title="Balance" labelledBy="bal">
              <p className="offer-card__get" style={{ margin: '4px 0 16px', fontSize: 34 }} aria-live="polite">
                ${num(wallet.data?.totalUsd ?? 0)}
              </p>
              <ErrorNote error={wallet.error} />
              <div className="balance-grid">
                {(held.length ? held : (wallet.data?.balances.slice(0, 3) ?? [])).map((b) => (
                  <div key={b.asset} className="balance">
                    <div className="cell-sub">{b.label}</div>
                    <div className="balance__amt">
                      {amt(b.amount)} {b.coin}
                    </div>
                    <div className="cell-sub">≈ ${num(b.usd)}</div>
                  </div>
                ))}
              </div>
              <div className="btn-row">
                <Link to="/" className="btn btn--primary btn--md">
                  Buy
                </Link>
                <Link to="/?mode=sell" className="btn btn--secondary btn--md">
                  Sell
                </Link>
                {f?.swap && (
                  <Link to="/swap" className="btn btn--secondary btn--md">
                    Swap
                  </Link>
                )}
                {f?.withdrawals && (
                  <button type="button" className="btn btn--secondary btn--md" onClick={() => setModal('send')} disabled={!sendable.length || !active}>
                    Send
                  </button>
                )}
                {f?.deposits && (
                  <button type="button" className="btn btn--secondary btn--md" onClick={() => setModal('receive')} disabled={!active}>
                    Receive
                  </button>
                )}
              </div>
            </Card>

            {f?.wallets && (
              <Card title="Wallets" sub="One wallet per coin and network. Label them the way you like." labelledBy="wallets">
                <ErrorNote error={wallets.error} />
                {wallets.data && list.length === 0 && <p className="empty">No wallets yet. Create one to get an address for receiving coins and in-app buys.</p>}
                {list.map((w) => (
                  <Link key={w.id} to={`/wallets/${w.id}`} className="activity-row">
                    <WalletRow w={w} />
                  </Link>
                ))}
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  style={{ marginTop: 12 }}
                  disabled={!verified || !active || !wallets.data?.creatable.length}
                  onClick={() => setModal('create')}
                >
                  New wallet
                </button>
                {!verified && <p className="cell-sub">Verify your identity to create wallets.</p>}
              </Card>
            )}

            <Card title="Activity" labelledBy="act">
              <div className="segmented" role="group" aria-label="Filter activity" style={{ margin: '8px 0 8px', width: 'fit-content' }}>
                {(['all', 'buys', 'sells', 'transfers', ...(f?.swap ? (['swaps'] as const) : [])] as const).map((x) => (
                  <button key={x} type="button" className="segmented__btn" aria-pressed={filter === x} onClick={() => setFilter(x)}>
                    {x[0]!.toUpperCase() + x.slice(1)}
                  </button>
                ))}
              </div>
              <ErrorNote error={activity.error} />
              {activity.data?.items.length === 0 && <p className="empty">Nothing here yet. Your first order will show up here.</p>}
              {activity.data?.items.map((a) => {
                const body = (
                  <>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>{a.title}</div>
                      <div className="cell-sub">
                        {a.kind === 'swap' ? a.fiat : a.network} · {ago(a.at)}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontWeight: 600 }}>
                        {a.signedAmount} {a.coin}
                      </div>
                      <Pill tone={CUSTOMER_TONE[a.tone]} size="xs">
                        {a.status}
                      </Pill>
                    </div>
                  </>
                );
                return a.ref === 'order' ? (
                  <Link key={a.id} to={`/orders/${a.id}`} className="activity-row">
                    {body}
                  </Link>
                ) : (
                  <div key={a.id} className="activity-row">
                    {body}
                  </div>
                );
              })}
            </Card>
          </div>

          <div className="stack">
            <AccountCard me={me} onTwoFactor={() => setModal('2fa')} />
            <PayoutCard onAdd={() => setModal('payout')} />
            {meta?.simulated && verified && active && f?.deposits && list.length > 0 && <DevDeposit wallets={list} />}
          </div>
        </div>
      </main>
      <SiteFooter />
      {modal === 'send' && <SendModal sources={sendable} me={me} onClose={() => setModal(null)} />}
      {modal === 'receive' && (
        <ReceiveModal
          wallets={list}
          canCreate={!!wallets.data?.creatable.length && verified}
          onCreate={() => setModal('create')}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'create' && wallets.data && (
        <CreateWalletModal
          creatable={wallets.data.creatable}
          onClose={() => setModal(null)}
          onCreated={(w) => {
            setModal(null);
            void wallets.reload();
            navigate(`/wallets/${w.id}`);
          }}
        />
      )}
      {modal === 'business' && <BusinessModal onClose={() => setModal(null)} />}
      {modal === '2fa' && <TwoFactorModal me={me} onClose={() => setModal(null)} />}
      {modal === 'payout' && <PayoutModal onClose={() => setModal(null)} />}
    </div>
  );
}

function AccountCard({ me, onTwoFactor }: { me: Me; onTwoFactor: () => void }) {
  const kyc = useAction(async () => {
    const r = await request<{ url?: string }>('/v1/me/kyc', { as: 'user', method: 'POST' });
    // Hosted identity check (Sumsub): continue on the provider's page; it sends the customer back here.
    if (r.url) window.location.assign(r.url);
    return r;
  });
  const tone = me.kycStatus === 'REJECTED' ? 'danger' : me.kycStatus === 'PENDING' ? 'warn' : me.kycStatus === 'NOT_STARTED' ? 'neutral' : 'success';
  return (
    <Card title="Account" labelledBy="acct">
      <div className="kv-row">
        <span>Identity</span>
        <Pill tone={tone}>{KYC_LABEL[me.kycStatus]}</Pill>
      </div>
      {(me.kycStatus === 'NOT_STARTED' || me.kycStatus === 'LEVEL1') && (
        <button type="button" className="btn btn--secondary btn--sm" style={{ marginTop: 8 }} disabled={kyc.busy} onClick={() => void kyc.run()}>
          {me.kycStatus === 'LEVEL1' ? 'Raise your limits (Level 2)' : 'Verify identity'}
        </button>
      )}
      {me.kycStatus === 'PENDING' && (
        <>
          <p className="cell-sub">We'll update this page as soon as the check is done. Not finished yet?</p>
          <button type="button" className="btn btn--secondary btn--sm" style={{ marginTop: 4 }} disabled={kyc.busy} onClick={() => void kyc.run()}>
            Continue verification
          </button>
        </>
      )}
      <ErrorNote error={kyc.error} style={{ marginTop: 8 }} />
      <div className="kv-row" style={{ marginTop: 8 }}>
        <span>Two-factor (2FA)</span>
        <Pill tone={me.twoFactorEnabled ? 'success' : 'warn'}>{me.twoFactorEnabled ? 'On' : 'Off'}</Pill>
      </div>
      <button type="button" className="btn btn--secondary btn--sm" style={{ marginTop: 8 }} onClick={onTwoFactor}>
        {me.twoFactorEnabled ? 'Turn off 2FA' : 'Turn on 2FA'}
      </button>
      <div className="kv-row" style={{ marginTop: 8 }}>
        <span>Country</span>
        <span>{me.countryName}</span>
      </div>
      {me.status === 'FROZEN' && <p className="error-note">Your account is paused. Contact support.</p>}
    </Card>
  );
}

function PayoutCard({ onAdd }: { onAdd: () => void }) {
  const q = useQuery<{ accounts: PayoutAccount[] }>('/v1/me/payout-accounts', { as: 'user', liveOn: ['payout.updated'] });
  return (
    <Card title="Payout accounts" labelledBy="payout">
      <div id="payout" />
      {q.data?.accounts.length === 0 && <p className="cell-sub">Add a bank account or card to sell crypto.</p>}
      {q.data?.accounts.map((a) => (
        <div key={a.id} className="kv-row">
          <span>{a.label}</span>
          <span className="cell-sub">
            {a.detail} · {a.currency}
          </span>
        </div>
      ))}
      <button type="button" className="btn btn--secondary btn--sm" style={{ marginTop: 8 }} onClick={onAdd}>
        Add account
      </button>
    </Card>
  );
}

function DevDeposit({ wallets }: { wallets: WalletInfo[] }) {
  const [asset, setAsset] = useState(wallets[0]!.asset);
  const [amount, setAmount] = useState('250');
  const [ok, setOk] = useState(false);
  const dep = useAction(async () => {
    setOk(false);
    await request('/v1/dev/deposit', { as: 'user', body: { asset, amount: Number(amount) } });
    setOk(true);
  });
  return (
    <Card title="Demo: receive coins" sub="Simulator only. An outside wallet sends coins to one of your wallets." labelledBy="dev">
      <div className="inline-form">
        <select className="select" aria-label="Wallet" value={asset} onChange={(e) => setAsset(e.target.value)} style={{ minWidth: 0, flex: 1 }}>
          {wallets.map((w) => (
            <option key={w.asset} value={w.asset}>
              {w.label} ({w.assetLabel})
            </option>
          ))}
        </select>
        <input className="input" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 90 }} />
        <button type="button" className="btn btn--secondary btn--sm" disabled={dep.busy} onClick={() => void dep.run()}>
          Send
        </button>
      </div>
      {ok && <p className="ok-note">On its way. It appears after network confirmations.</p>}
      <ErrorNote error={dep.error} style={{ marginTop: 8 }} />
    </Card>
  );
}

function ReceiveModal({ wallets, canCreate, onCreate, onClose }: { wallets: WalletInfo[]; canCreate: boolean; onCreate: () => void; onClose: () => void }) {
  const [id, setId] = useState(wallets[0]?.id ?? '');
  const w = wallets.find((x) => x.id === id);
  return (
    <Modal title="Receive" onClose={onClose} actions={<button className="btn btn--primary btn--md" onClick={onClose}>Done</button>}>
      {wallets.length === 0 ? (
        <>
          <p>Create a wallet first: each wallet has its own address.</p>
          {canCreate && (
            <button type="button" className="btn btn--secondary btn--sm" onClick={onCreate}>
              New wallet
            </button>
          )}
        </>
      ) : (
        <div className="form-grid">
          <label className="field-label">
            Wallet
            <select className="select" value={id} onChange={(e) => setId(e.target.value)} style={{ width: '100%' }}>
              {wallets.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label} · {x.assetLabel}
                </option>
              ))}
            </select>
          </label>
          {w && (
            <div className="receive">
              <QrCode value={w.address} />
              <div style={{ minWidth: 0 }}>
                <p className="cell-sub">{depositHint(w)}</p>
                <AddressBox address={w.address} />
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function TwoFactorModal({ me, onClose }: { me: Me; onClose: () => void }) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState<string[] | null>(null);
  const begin = useAction(async () => setSetup(await request('/v1/me/2fa/setup', { as: 'user', method: 'POST' })));
  const enable = useAction(async () => setBackup((await request<{ backupCodes: string[] }>('/v1/me/2fa/enable', { as: 'user', body: { code } })).backupCodes));
  const disable = useAction(async () => {
    await request('/v1/me/2fa/disable', { as: 'user', body: { code } });
    onClose();
  });

  if (me.twoFactorEnabled && !backup) {
    return (
      <Modal
        title="Turn off 2FA"
        onClose={onClose}
        actions={
          <>
            <button className="btn btn--secondary btn--md" onClick={onClose}>
              Keep it on
            </button>
            <button className="btn btn--danger btn--md" disabled={disable.busy || code.length < 6} onClick={() => void disable.run()}>
              Turn off
            </button>
          </>
        }
      >
        <p>Sending from the wallet is paused for 24 hours after 2FA is turned off.</p>
        <OtpInput label="Current 2FA code" value={code} onChange={setCode} />
        <ErrorNote error={disable.error} style={{ marginTop: 12 }} />
      </Modal>
    );
  }
  if (backup) {
    return (
      <Modal title="Save your backup codes" onClose={onClose} actions={<button className="btn btn--primary btn--md" onClick={onClose}>I saved them</button>}>
        <p>2FA is on. Each code works once if you lose your phone. They won't be shown again.</p>
        <p className="mono" style={{ columns: 2, padding: 12, background: 'var(--fill)', borderRadius: 10 }}>
          {backup.map((c) => (
            <span key={c} style={{ display: 'block' }}>
              {c}
            </span>
          ))}
        </p>
      </Modal>
    );
  }
  return (
    <Modal
      title="Turn on 2FA"
      onClose={onClose}
      actions={
        setup ? (
          <button className="btn btn--primary btn--md" disabled={enable.busy || code.length < 6} onClick={() => void enable.run()}>
            Turn on
          </button>
        ) : (
          <button className="btn btn--primary btn--md" disabled={begin.busy} onClick={() => void begin.run()}>
            Start
          </button>
        )
      }
    >
      {!setup ? (
        <p>Use an authenticator app (Google Authenticator, 1Password, Authy). You'll need a code each time you sign in or send coins.</p>
      ) : (
        <>
          <p>Add this key to your authenticator app, then enter the 6-digit code it shows.</p>
          <p className="mono" style={{ padding: 12, background: 'var(--fill)', borderRadius: 10 }}>
            {setup.secret}
          </p>
          <p className="cell-sub">
            On a phone? <a href={setup.otpauthUrl}>Open in your authenticator app</a>
          </p>
          <OtpInput label="Authenticator code" value={code} onChange={setCode} />
        </>
      )}
      <ErrorNote error={begin.error ?? enable.error} style={{ marginTop: 12 }} />
    </Modal>
  );
}

function PayoutModal({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState({ method: 'bank', label: '', number: '', currency: 'USD' });
  const save = useAction(async () => {
    await request('/v1/me/payout-accounts', { as: 'user', body: f });
    onClose();
  });
  return (
    <Modal
      title="Add payout account"
      onClose={onClose}
      actions={
        <>
          <button className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary btn--md" disabled={save.busy} onClick={() => void save.run()}>
            Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div className="segmented" role="group" aria-label="Type" style={{ width: 'fit-content' }}>
          {['bank', 'card'].map((m) => (
            <button key={m} type="button" className="segmented__btn" aria-pressed={f.method === m} onClick={() => setF({ ...f, method: m })}>
              {m === 'bank' ? 'Bank account' : 'Card'}
            </button>
          ))}
        </div>
        <label className="field-label">
          Name
          <input className="input" placeholder={f.method === 'bank' ? 'e.g. Chase checking' : 'e.g. Visa debit'} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
        </label>
        <label className="field-label">
          {f.method === 'bank' ? 'Account number or IBAN' : 'Card number'}
          <input className="input" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} />
        </label>
        <label className="field-label">
          Currency
          <select className="select" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>
            {['USD', 'EUR', 'GBP', 'NGN', 'BRL', 'PHP', 'ZAR', 'GHS'].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <ErrorNote error={save.error} />
      </div>
    </Modal>
  );
}
