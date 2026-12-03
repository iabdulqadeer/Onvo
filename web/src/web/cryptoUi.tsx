import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { ApiError, request } from '../api/client';
import { ago, amt, num } from '../api/format';
import { useAction, useQuery } from '../api/hooks';
import type { CreatableAsset, Me, Profile, WalletInfo } from '../api/types';
import { useDebounced } from '../api/useDebounced';
import { ErrorNote, Modal } from '../components/states';
import { OtpInput, Pill } from '../components/ui';
import { useProfiles } from './profiles';

/** QR code of an address, drawn locally (the address never leaves the page). */
export function QrCode({ value, size = 168 }: { value: string; size?: number }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { margin: 1, width: size * 2, errorCorrectionLevel: 'M' })
      .then((u) => live && setSrc(u))
      .catch(() => live && setSrc(undefined));
    return () => {
      live = false;
    };
  }, [value, size]);
  return src ? <img src={src} width={size} height={size} alt={`QR code of ${value}`} className="qr" /> : <div className="qr qr--empty" style={{ width: size, height: size }} />;
}

export function AddressBox({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="address-box">
      <p className="mono address-box__text">{address}</p>
      <button
        type="button"
        className="btn btn--secondary btn--sm"
        onClick={async () => {
          await navigator.clipboard?.writeText(address);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? 'Copied' : 'Copy address'}
      </button>
    </div>
  );
}

/** What the coin on a wallet may be: tokens ride on a chain whose coin pays fees. */
export function depositHint(w: Pick<WalletInfo, 'coin' | 'network' | 'assetLabel' | 'testnet' | 'chainNetwork'>) {
  const net = w.coin === 'BTC' ? 'the Bitcoin network' : w.network === 'TRC20' ? 'Tron (TRC-20)' : w.network === 'ERC20' ? 'Ethereum (ERC-20)' : 'BNB Smart Chain (BEP-20)';
  return `Only send ${w.coin} on ${net} to this address.${w.testnet ? ` This is a test network address (${w.chainNetwork}): do not send real coins.` : ''}`;
}

export function CreateWalletModal({ creatable, onClose, onCreated }: { creatable: CreatableAsset[]; onClose: () => void; onCreated: (w: WalletInfo) => void }) {
  const [asset, setAsset] = useState(creatable[0]?.asset ?? '');
  const [label, setLabel] = useState('');
  const create = useAction(async () => {
    const r = await request<{ wallet: WalletInfo }>('/v1/wallets', { as: 'user', body: { asset, label: label.trim() || undefined } });
    onCreated(r.wallet);
  });
  return (
    <Modal
      title="New wallet"
      onClose={onClose}
      actions={
        <>
          <button className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary btn--md" disabled={create.busy || !asset} onClick={() => void create.run()}>
            {create.busy ? 'Creating…' : 'Create wallet'}
          </button>
        </>
      }
    >
      {creatable.length === 0 ? (
        <p>You already have a wallet for every coin and network that is available.</p>
      ) : (
        <div className="form-grid">
          <label className="field-label">
            Coin and network
            <select className="select" value={asset} onChange={(e) => setAsset(e.target.value)} style={{ width: '100%' }}>
              {creatable.map((c) => (
                <option key={c.asset} value={c.asset}>
                  {c.name} · {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field-label">
            Label <span className="cell-sub">(optional)</span>
            <input className="input" maxLength={40} placeholder="e.g. Savings, Supplier payments" value={label} onChange={(e) => setLabel(e.target.value)} />
          </label>
          <p className="cell-sub">You can have one wallet per coin and network in each profile. The address is yours to receive coins and in-app buys.</p>
          <ErrorNote error={create.error} />
        </div>
      )}
    </Modal>
  );
}

const BUSINESS_TYPES = ['Sole trader', 'Limited company', 'Partnership', 'Non-profit', 'Online shop', 'Agency', 'Import and export', 'Other'];

export function BusinessModal({ onClose }: { onClose: () => void }) {
  const { reload, select } = useProfiles();
  const meta = useQuery<{ countries: { code: string; name: string }[] }>('/v1/meta');
  const [f, setF] = useState({ businessName: '', registrationNumber: '', businessCountry: '', businessType: BUSINESS_TYPES[1]!, website: '' });
  const [done, setDone] = useState<Profile | null>(null);
  const save = useAction(async () => {
    const r = await request<{ profile: Profile }>('/v1/profiles/business', { as: 'user', body: { ...f, website: f.website.trim() || undefined } });
    await reload();
    setDone(r.profile);
  });
  if (done) {
    return (
      <Modal
        title="Business profile sent"
        onClose={onClose}
        actions={
          <button
            className="btn btn--primary btn--md"
            onClick={() => {
              select(done.id);
              onClose();
            }}
          >
            Open business profile
          </button>
        }
      >
        <p>
          We are checking <strong>{done.businessName}</strong>. This usually takes a business day. You can switch to it now; wallets, buys and swaps open once it is approved.
        </p>
      </Modal>
    );
  }
  const ok = f.businessName.trim().length >= 2 && f.registrationNumber.trim().length >= 2 && f.businessCountry;
  return (
    <Modal
      title="Add a business profile"
      onClose={onClose}
      actions={
        <>
          <button className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary btn--md" disabled={save.busy || !ok} onClick={() => void save.run()}>
            Send for review
          </button>
        </>
      }
    >
      <div className="form-grid">
        <p className="cell-sub">A business profile has its own wallets, balances and history, separate from your personal ones.</p>
        <label className="field-label">
          Registered business name
          <input className="input" value={f.businessName} onChange={(e) => setF({ ...f, businessName: e.target.value })} />
        </label>
        <label className="field-label">
          Registration number
          <input className="input" value={f.registrationNumber} onChange={(e) => setF({ ...f, registrationNumber: e.target.value })} />
        </label>
        <label className="field-label">
          Country of registration
          <select className="select" value={f.businessCountry} onChange={(e) => setF({ ...f, businessCountry: e.target.value })} style={{ width: '100%' }}>
            <option value="">Select…</option>
            {meta.data?.countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field-label">
          Type of business
          <select className="select" value={f.businessType} onChange={(e) => setF({ ...f, businessType: e.target.value })} style={{ width: '100%' }}>
            {BUSINESS_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label className="field-label">
          Website <span className="cell-sub">(optional)</span>
          <input className="input" inputMode="url" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
        </label>
        <ErrorNote error={save.error} />
      </div>
    </Modal>
  );
}

/** Notice for a business profile that cannot move money yet. */
export function ProfileNotice({ profile }: { profile: Profile | null }) {
  if (!profile || profile.status === 'ACTIVE') return null;
  return (
    <p className={profile.status === 'REJECTED' ? 'error-note' : 'warn-note'} role="status">
      {profile.status === 'PENDING_REVIEW'
        ? `${profile.businessName} is being reviewed. Wallets, buys and swaps open once it is approved.`
        : `${profile.businessName} was not approved${profile.reviewNote ? `: ${profile.reviewNote}` : '.'} Contact support if you think this is wrong.`}
    </p>
  );
}

interface Entry {
  id: string;
  label: string;
  network: string;
  address: string;
  locked: boolean;
  unlocksAt: string;
}

interface Estimate {
  amount: string;
  fee: string;
  total: string;
  available: string;
  enough: boolean;
  internal: boolean;
  network: { fee: string; unit: string; paidBy: string } | null;
  warning: string | null;
}

export interface SendSource {
  asset: string;
  coin: string;
  network: string;
  label: string;
  amount: string;
}

/** Send from the profile's wallet to a saved address, with a fee estimate and 2FA. */
export function SendModal({ sources, me, initialAsset, onClose }: { sources: SendSource[]; me: Me; initialAsset?: string; onClose: () => void }) {
  const book = useQuery<{ entries: Entry[] }>('/v1/address-book', { as: 'user' });
  const [asset, setAsset] = useState(initialAsset && sources.some((s) => s.asset === initialAsset) ? initialAsset : (sources[0]?.asset ?? ''));
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [code, setCode] = useState('');
  const [adding, setAdding] = useState({ label: '', address: '' });
  const [result, setResult] = useState<string | null>(null);
  const src = sources.find((b) => b.asset === asset);
  const network = src?.network ?? '';
  const entries = book.data?.entries.filter((e) => e.network === network) ?? [];

  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [estErr, setEstErr] = useState<unknown>();
  const estKey = useDebounced(JSON.stringify([asset, to, amount]), 350);
  useEffect(() => {
    setEstimate(null);
    setEstErr(undefined);
    if (!asset || !to || !(Number(amount) > 0)) return;
    let live = true;
    request<{ estimate: Estimate }>('/v1/withdrawals/estimate', { as: 'user', body: { asset, addressBookId: to, amount: Number(amount) } })
      .then((r) => live && setEstimate(r.estimate))
      .catch((e) => live && setEstErr(e));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estKey]);

  const send = useAction(async () => {
    const r = await request<{ transfer: { status: string; internal?: boolean } }>('/v1/transfers', { as: 'user', body: { asset, addressBookId: to, amount: Number(amount), code } });
    setResult(
      r.transfer.internal
        ? 'Done. The coins arrived in the other Onvo wallet straight away, with no network fee.'
        : r.transfer.status === 'PENDING_APPROVAL' || r.transfer.status === 'HELD'
          ? 'Sent for review. Large or new transfers are checked by our team first.'
          : 'Sending. You can follow it in Activity.',
    );
  });
  const add = useAction(async () => {
    const r = await request<{ entry: Entry }>('/v1/address-book', { as: 'user', body: { ...adding, network } });
    setAdding({ label: '', address: '' });
    await book.reload();
    setTo(r.entry.id);
  });

  if (!me.twoFactorEnabled) {
    return (
      <Modal title="Send" onClose={onClose} actions={<button className="btn btn--primary btn--md" onClick={onClose}>OK</button>}>
        <p>Turn on 2FA first. Every send from the wallet needs a 2FA code.</p>
      </Modal>
    );
  }
  const selected = entries.find((e) => e.id === to);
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
            <button className="btn btn--primary btn--md" disabled={send.busy || !to || !(Number(amount) > 0) || code.length < 6 || estimate?.enough === false} onClick={() => void send.run()}>
              {send.busy ? 'Sending…' : 'Send'}
            </button>
          </>
        )
      }
    >
      {result ? (
        <p className="ok-note">{result}</p>
      ) : sources.length === 0 ? (
        <p>There is nothing to send in this profile yet.</p>
      ) : (
        <div className="form-grid">
          <label className="field-label">
            From
            <select
              className="select"
              value={asset}
              onChange={(e) => {
                setAsset(e.target.value);
                setTo('');
              }}
              style={{ width: '100%' }}
            >
              {sources.map((b) => (
                <option key={b.asset} value={b.asset}>
                  {b.label} · {amt(b.amount)} available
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
            <div className="inline-form">
              <input className="input" placeholder="Label" aria-label="Label" value={adding.label} onChange={(e) => setAdding({ ...adding, label: e.target.value })} style={{ width: 110 }} />
              <input className="input" placeholder="Address" aria-label="Address" value={adding.address} onChange={(e) => setAdding({ ...adding, address: e.target.value.trim() })} style={{ flex: 1, minWidth: 0 }} />
              <button type="button" className="btn btn--secondary btn--sm" disabled={add.busy || !adding.address} onClick={() => void add.run()}>
                Save
              </button>
            </div>
            <p className="cell-sub">New addresses can be used after 24 hours, to protect you if your account is taken over.</p>
            <ErrorNote error={add.error} />
          </details>
          <label className="field-label">
            Amount
            <div className="inline-form" style={{ marginTop: 4 }}>
              <input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} style={{ flex: 1, minWidth: 0 }} />
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => src && setAmount(src.amount)}>
                Max
              </button>
            </div>
          </label>
          {estimate && (
            <div className="summary-box" aria-live="polite">
              <div className="kv-row">
                <span>They receive</span>
                <span>
                  {estimate.amount} {src?.coin}
                </span>
              </div>
              <div className="kv-row">
                <span>Fee</span>
                <span>{estimate.internal ? 'Free (Onvo wallet)' : `${estimate.fee} ${src?.coin}`}</span>
              </div>
              <div className="kv-row">
                <span>Total from your wallet</span>
                <strong>
                  {estimate.total} {src?.coin}
                </strong>
              </div>
              {estimate.network && (
                <p className="cell-sub">
                  Network fee ≈ {estimate.network.fee} {estimate.network.unit}, paid by {estimate.network.paidBy}.
                </p>
              )}
              {!estimate.enough && <p className="error-note">Not enough {src?.coin}: you have {estimate.available}.</p>}
              {estimate.warning && <p className="warn-note">{estimate.warning}</p>}
            </div>
          )}
          {selected && <p className="cell-sub mono">To {selected.address}</p>}
          <ErrorNote error={estErr instanceof ApiError && estErr.status !== 0 ? estErr : null} />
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

export function WalletRow({ w }: { w: WalletInfo }) {
  return (
    <>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{w.label}</div>
        <div className="cell-sub">
          {w.assetLabel} · <span className="mono">{w.address.slice(0, 6)}…{w.address.slice(-4)}</span>
          {w.testnet && (
            <>
              {' '}
              <Pill tone="info" size="xs">
                Testnet
              </Pill>
            </>
          )}
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontWeight: 600 }}>
          {amt(w.balance)} {w.coin}
        </div>
        <div className="cell-sub">≈ ${num(w.usd)}</div>
      </div>
    </>
  );
}
