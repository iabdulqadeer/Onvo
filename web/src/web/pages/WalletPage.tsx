import { useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api/client';
import { ago, num } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import type { ActivityItem, Me } from '../../api/types';
import { ErrorNote, LiveBadge, Modal } from '../../components/states';
import { Card, OtpInput, Pill } from '../../components/ui';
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
interface Entry {
  id: string;
  label: string;
  network: string;
  address: string;
  locked: boolean;
  unlocksAt: string;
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
  const wallet = useQuery<Wallet>('/v1/wallet', { as: 'user', liveOn: ['balances.updated', 'order.updated', 'transfer.updated'] });
  const [filter, setFilter] = useState<'all' | 'buys' | 'sells' | 'transfers'>('all');
  const activity = useQuery<{ items: ActivityItem[] }>(`/v1/activity?filter=${filter}`, { as: 'user', liveOn: ['order.updated', 'transfer.updated'] });
  const meta = useQuery<{ simulated: boolean }>('/v1/meta');
  const [modal, setModal] = useState<null | 'send' | 'receive' | '2fa' | 'payout'>(null);
  if (!me) return null;
  const verified = me.kycStatus === 'LEVEL1' || me.kycStatus === 'LEVEL2';
  const held = wallet.data?.balances.filter((b) => Number(b.amount) > 0) ?? [];

  return (
    <div className="site">
      <SiteHeader />
      <main className="container page">
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <h1 className="page__title" style={{ margin: 0 }}>
            Wallet
          </h1>
          <LiveBadge as="user" />
        </div>
        <p className="page__lead">Hi {me.name || me.email}. Balances and orders update as they happen.</p>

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
                      {b.amount} {b.coin}
                    </div>
                    <div className="cell-sub">≈ ${num(b.usd)}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                <Link to="/" className="btn btn--primary btn--md">
                  Buy
                </Link>
                <Link to="/?mode=sell" className="btn btn--secondary btn--md">
                  Sell
                </Link>
                <button type="button" className="btn btn--secondary btn--md" onClick={() => setModal('send')} disabled={!held.length}>
                  Send
                </button>
                <button type="button" className="btn btn--secondary btn--md" onClick={() => setModal('receive')}>
                  Receive
                </button>
              </div>
            </Card>

            <Card title="Activity" labelledBy="act">
              <div className="segmented" role="group" aria-label="Filter activity" style={{ margin: '8px 0 8px', width: 'fit-content' }}>
                {(['all', 'buys', 'sells', 'transfers'] as const).map((f) => (
                  <button key={f} type="button" className="segmented__btn" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                    {f[0]!.toUpperCase() + f.slice(1)}
                  </button>
                ))}
              </div>
              <ErrorNote error={activity.error} />
              {activity.data?.items.length === 0 && <p className="empty">Nothing here yet. Your first order will show up here.</p>}
              {activity.data?.items.map((a) => {
                const body = (
                  <>
                    <div>
                      <div style={{ fontWeight: 600 }}>{a.title}</div>
                      <div className="cell-sub">
                        {a.network} · {ago(a.at)}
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
            {meta.data?.simulated && verified && <DevDeposit />}
          </div>
        </div>
      </main>
      <SiteFooter />
      {modal === 'send' && <SendModal balances={held} me={me} onClose={() => setModal(null)} />}
      {modal === 'receive' && <ReceiveModal verified={verified} onClose={() => setModal(null)} />}
      {modal === '2fa' && <TwoFactorModal me={me} onClose={() => setModal(null)} />}
      {modal === 'payout' && <PayoutModal onClose={() => setModal(null)} />}
    </div>
  );
}

function AccountCard({ me, onTwoFactor }: { me: Me; onTwoFactor: () => void }) {
  const kyc = useAction(() => request('/v1/me/kyc', { as: 'user', method: 'POST' }));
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
      {me.kycStatus === 'PENDING' && <p className="cell-sub">This usually takes a minute. We'll update this page when it's done.</p>}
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

function DevDeposit() {
  const [asset, setAsset] = useState('USDT_TRC20');
  const [amount, setAmount] = useState('250');
  const [ok, setOk] = useState(false);
  const dep = useAction(async () => {
    setOk(false);
    await request('/v1/dev/deposit', { as: 'user', body: { asset, amount: Number(amount) } });
    setOk(true);
  });
  return (
    <Card title="Demo: receive coins" sub="Simulator only. Pretends an outside wallet sent you coins." labelledBy="dev">
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <select className="select" aria-label="Asset" value={asset} onChange={(e) => setAsset(e.target.value)}>
          {['USDT_TRC20', 'USDT_ERC20', 'USDC_ERC20', 'USDC_BEP20', 'BTC'].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <input className="input" aria-label="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 100 }} />
        <button type="button" className="btn btn--secondary btn--sm" disabled={dep.busy} onClick={() => void dep.run()}>
          Send
        </button>
      </div>
      {ok && <p className="ok-note">On its way. It appears after network confirmations.</p>}
      <ErrorNote error={dep.error} style={{ marginTop: 8 }} />
    </Card>
  );
}

function SendModal({ balances, me, onClose }: { balances: Balance[]; me: Me; onClose: () => void }) {
  const book = useQuery<{ entries: Entry[] }>('/v1/address-book', { as: 'user' });
  const [asset, setAsset] = useState(balances[0]?.asset ?? '');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [code, setCode] = useState('');
  const [adding, setAdding] = useState({ label: '', address: '' });
  const [result, setResult] = useState<string | null>(null);
  const bal = balances.find((b) => b.asset === asset);
  const network = bal?.network ?? '';
  const entries = book.data?.entries.filter((e) => e.network === network) ?? [];
  const send = useAction(async () => {
    const r = await request<{ transfer: { status: string } }>('/v1/transfers', { as: 'user', body: { asset, addressBookId: to, amount: Number(amount), code } });
    setResult(r.transfer.status === 'PENDING_APPROVAL' ? 'Sent for review. Large or new transfers are checked by our team first.' : 'Sending. You can follow it in Activity.');
  });
  const add = useAction(async () => {
    await request('/v1/address-book', { as: 'user', body: { ...adding, network } });
    setAdding({ label: '', address: '' });
    await book.reload();
  });

  if (!me.twoFactorEnabled) {
    return (
      <Modal title="Send" onClose={onClose} actions={<button className="btn btn--primary btn--md" onClick={onClose}>OK</button>}>
        <p>Turn on 2FA first. Every send from the wallet needs a 2FA code.</p>
      </Modal>
    );
  }
  return (
    <Modal
      title="Send"
      onClose={onClose}
      actions={
        result ? (
          <button className="btn btn--primary btn--md" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button className="btn btn--secondary btn--md" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn--primary btn--md" disabled={send.busy || !to || !(Number(amount) > 0) || code.length < 6} onClick={() => void send.run()}>
              Send
            </button>
          </>
        )
      }
    >
      {result ? (
        <p className="ok-note">{result}</p>
      ) : (
        <div className="form-grid">
          <label className="field-label">
            Coin
            <select className="select" value={asset} onChange={(e) => setAsset(e.target.value)} style={{ width: '100%' }}>
              {balances.map((b) => (
                <option key={b.asset} value={b.asset}>
                  {b.label} · {b.amount} available
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            To (saved address)
            <select className="select" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: '100%' }}>
              <option value="">Select…</option>
              {entries.map((e) => (
                <option key={e.id} value={e.id} disabled={e.locked}>
                  {e.label || 'Address'} · {e.address.slice(0, 6)}…{e.address.slice(-4)}
                  {e.locked ? ` (usable ${ago(e.unlocksAt).replace(' ago', '')})` : ''}
                </option>
              ))}
            </select>
          </label>
          <details>
            <summary className="link-btn" style={{ padding: 0 }}>
              Save a new {network} address
            </summary>
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input className="input" placeholder="Label" aria-label="Label" value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })} style={{ width: 110 }} />
              <input className="input" placeholder="Address" aria-label="Address" value={adding.address} onChange={(e) => setAdding({ ...adding, address: e.target.value.trim() })} style={{ flex: 1 }} />
              <button type="button" className="btn btn--secondary btn--sm" disabled={add.busy || !adding.address} onClick={() => void add.run()}>
                Save
              </button>
            </div>
            <p className="cell-sub">New addresses can be used after 24 hours, to protect you if your account is taken over.</p>
            <ErrorNote error={add.error} />
          </details>
          <label className="field-label">
            Amount
            <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
          </label>
          <div>
            <p className="field-label">2FA code</p>
            <OtpInput label="2FA code" value={code} onChange={setCode} />
          </div>
          <ErrorNote error={send.error} />
        </div>
      )}
    </Modal>
  );
}

function ReceiveModal({ verified, onClose }: { verified: boolean; onClose: () => void }) {
  const [network, setNetwork] = useState('TRC20');
  const q = useQuery<{ address: string }>(verified ? `/v1/wallet/deposit-address?network=${network}` : null, { as: 'user' });
  return (
    <Modal title="Receive" onClose={onClose} actions={<button className="btn btn--primary btn--md" onClick={onClose}>Done</button>}>
      {!verified ? (
        <p>Verify your identity to receive coins in the wallet.</p>
      ) : (
        <>
          <div className="segmented" role="group" aria-label="Network" style={{ width: 'fit-content', marginBottom: 12 }}>
            {['TRC20', 'ERC20', 'BEP20', 'BTC'].map((n) => (
              <button key={n} type="button" className="segmented__btn" aria-pressed={network === n} onClick={() => setNetwork(n)}>
                {n}
              </button>
            ))}
          </div>
          <p className="cell-sub">Only send {network === 'BTC' ? 'BTC' : `USDT or USDC on ${network}`} to this address.</p>
          <p className="mono" style={{ padding: 12, background: 'var(--fill)', borderRadius: 10 }}>
            {q.data?.address ?? 'Loading…'}
          </p>
          {q.data && (
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => navigator.clipboard?.writeText(q.data!.address)}>
              Copy address
            </button>
          )}
          <ErrorNote error={q.error} />
        </>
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
