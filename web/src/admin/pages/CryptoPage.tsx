import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api/client';
import { ago, num } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import { useNow } from '../../api/useDebounced';
import { ErrorNote } from '../../components/states';
import { Card, ChoiceGroup, Pill, Switch } from '../../components/ui';
import { useStaff } from '../staffAuth';

interface CustodySettings {
  enabled: boolean;
  networkType: 'test' | 'main';
  vaultId: string;
  feePriority: 'slow' | 'standard' | 'fast';
  tronFeeOptimization: boolean;
  withdrawalSource: 'user_wallet' | 'hot_wallet';
  hotAccountId: string;
}
interface Integration {
  settings: CustodySettings;
  state: { enabled: boolean; switchedOn: boolean; provider: string | null; live: boolean; configured: boolean; networkType: string };
  configured: boolean;
  secrets: { apiKey: boolean; apiSecret: boolean; passphrase: boolean; webhookSecret: boolean; signingKey: boolean };
  signingKey: { algorithm: 'ed25519' | 'p-256'; fingerprint: string; publicKeyPem: string } | null;
  signingRequiredFrom: string;
  baseUrl: string;
  webhookUrl: string;
  webhookEvents: string[];
  lastWebhook: { event: string; provider: string; at: string; error: string | null } | null;
  failedWebhooks: number;
  wallets: { context: string; count: number }[];
  hotWallet: { context: string; accountId: string; addresses: Record<string, string> } | null;
  priceSource: string;
}
interface Asset {
  code: string;
  coin: string;
  network: string;
  label: string;
  name: string;
  tradable: boolean;
  blockchain: string;
  enabled: boolean;
  walletsEnabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  swapEnabled: boolean;
  minWithdrawal: string;
  withdrawalFee: string;
  providerAssetIdMain: string | null;
  providerAssetIdTest: string | null;
  usd: number;
}
interface Features {
  wallets: boolean;
  deposits: boolean;
  withdrawals: boolean;
  swap: boolean;
  businessProfiles: boolean;
}
interface SwapSettings {
  feePercent: number;
  minUsd: number;
  maxUsd: number;
  quoteTtlSeconds: number;
}
interface SwapRow {
  id: string;
  fromCoin: string;
  toCoin: string;
  fromLabel: string;
  toLabel: string;
  fromAmount: string;
  toAmount: string;
  feeAmount: string;
  usdValue: string;
  priceSource: string;
  executedAt: string | null;
  createdAt: string;
  user: { id: string; name: string; email: string };
}

type Tab = 'integration' | 'assets' | 'features' | 'swaps';

export function CryptoPage() {
  const [tab, setTab] = useState<Tab>('integration');
  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Crypto</h1>
      </div>
      <p className="page-desc">The Vaultody custody integration, which coins and networks customers can use, and swaps. Switches apply to customers at once.</p>
      <ChoiceGroup
        label="Section"
        variant="segmented"
        className="mt-20"
        value={tab}
        onChange={setTab}
        choices={[
          { id: 'integration', label: 'Integration' },
          { id: 'assets', label: 'Coins and networks' },
          { id: 'features', label: 'Features and swap' },
          { id: 'swaps', label: 'Swaps' },
        ]}
      />
      {tab === 'integration' && <IntegrationTab />}
      {tab === 'assets' && <AssetsTab />}
      {tab === 'features' && <FeaturesTab />}
      {tab === 'swaps' && <SwapsTab />}
    </>
  );
}

/** Key-pair request signing: required by Vaultody from 1 January 2027. */
function SigningCard({ data }: { data: Integration }) {
  const [copied, setCopied] = useState(false);
  const key = data.signingKey;
  const daysLeft = Math.ceil((new Date(`${data.signingRequiredFrom}T00:00:00Z`).getTime() - Date.now()) / 86_400_000);
  return (
    <Card head="bar" title="Request signing" sub="A key pair signs every Vaultody request" labelledBy="signing">
      <div className="card__body">
        <div className="kv-row">
          <span>Signing key</span>
          {key ? <Pill tone="success">{key.algorithm === 'ed25519' ? 'Ed25519' : 'ECDSA P-256'}</Pill> : <Pill tone={daysLeft > 0 ? 'warn' : 'danger'}>Not set</Pill>}
        </div>
        {key ? (
          <>
            <p className="field-label">Fingerprint (must match the Dashboard)</p>
            <p className="mono address-box__text">{key.fingerprint}</p>
            <p className="field-label">Public key to paste in Vaultody (Developers → API Keys → Request signing)</p>
            <pre className="mono address-box__text" style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{key.publicKeyPem}</pre>
            <div className="btn-row">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(key.publicKeyPem);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? 'Copied' : 'Copy public key'}
              </button>
            </div>
            <p className="cell-sub">Test connection checks that this key is registered and approved on the API key.</p>
          </>
        ) : (
          <p className={daysLeft > 0 ? 'warn-note' : 'error-note'}>
            {daysLeft > 0
              ? `Vaultody refuses API keys without a signing key from 1 January 2027 (${daysLeft} days). `
              : 'Vaultody now refuses API keys without a signing key. '}
            Generate an Ed25519 key with <span className="mono">openssl genpkey -algorithm ed25519 -out private.pem</span>, set VAULTODY_SIGNING_KEY_FILE (or VAULTODY_SIGNING_KEY) on the server, restart, then paste the public key shown here into the Dashboard.
          </p>
        )}
      </div>
    </Card>
  );
}

function IntegrationTab() {
  const { can } = useStaff();
  const edit = can('integrations.manage');
  const now = useNow(5000);
  const { data, error, reload } = useQuery<Integration>('/admin/v1/integrations/vaultody', { as: 'staff', liveOn: ['integration.updated', 'custody.webhook'] });
  const [s, setS] = useState<CustodySettings | null>(null);
  const [saved, setSaved] = useState(false);
  const [test, setTest] = useState<{
    ok: boolean;
    message: string;
    vaultName?: string;
    vaults?: { id: string; name: string }[];
    signing?: { ok: boolean; message: string; fingerprint: string | null; registered: { fingerprint: string; algorithm: string; status: string }[] };
  } | null>(null);
  const [sync, setSync] = useState<{ found: number; missing: string[] } | null>(null);
  useEffect(() => {
    if (data && !s) setS(data.settings);
  }, [data, s]);

  const save = useAction(async () => {
    await request('/admin/v1/integrations/vaultody', { as: 'staff', method: 'PUT', body: s });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
    await reload();
  });
  const runTest = useAction(async () => setTest((await request<{ status: typeof test }>('/admin/v1/integrations/vaultody/test', { as: 'staff', method: 'POST' })).status));
  const runSync = useAction(async () => setSync(await request('/admin/v1/integrations/vaultody/sync', { as: 'staff', method: 'POST' })));
  const set = (p: Partial<CustodySettings>) => setS((x) => x && { ...x, ...p });
  const dirty = !!s && !!data && JSON.stringify(s) !== JSON.stringify(data.settings);

  return (
    <div className="grid-auto mt-20">
      <div className="stack">
        <Card head="bar" title="Vaultody" sub="Wallets, deposit addresses and withdrawals" labelledBy="vault">
          <div className="card__body">
            <ErrorNote error={error ?? save.error} />
            {data && (
              <>
                <div className="kv-row">
                  <span>Status</span>
                  {data.state.enabled ? (
                    <Pill tone={data.state.live ? 'success' : 'info'}>{data.state.live ? 'Live: Vaultody' : 'On: simulator'}</Pill>
                  ) : (
                    <Pill tone="neutral">{data.state.switchedOn ? 'Not configured' : 'Off'}</Pill>
                  )}
                </div>
                <div className="kv-row">
                  <span>API keys</span>
                  <span>
                    {(['apiKey', 'apiSecret', 'passphrase', 'webhookSecret'] as const).map((k) => (
                      <Pill key={k} tone={data.secrets[k] ? 'success' : 'warn'} size="xs">
                        {{ apiKey: 'Key', apiSecret: 'Secret', passphrase: 'Passphrase', webhookSecret: 'Webhook secret' }[k]} {data.secrets[k] ? 'set' : 'missing'}
                      </Pill>
                    ))}
                  </span>
                </div>
                {!data.configured && (
                  <p className="notice">
                    Keys are read from the server environment (VAULTODY_API_KEY, VAULTODY_API_SECRET, VAULTODY_PASSPHRASE, VAULTODY_WEBHOOK_SECRET), never stored here. Without them, development servers use the
                    built-in simulator and production servers keep wallets off.
                  </p>
                )}
                <div className="kv-row">
                  <span>Prices</span>
                  <span>{data.priceSource === 'vaultody' ? 'Vaultody asset prices' : 'Simulated feed'}</span>
                </div>
                <div className="kv-row">
                  <span>Last webhook</span>
                  <span>{data.lastWebhook ? `${data.lastWebhook.event} · ${ago(data.lastWebhook.at, now)}` : 'None yet'}</span>
                </div>
                {data.failedWebhooks > 0 && <p className="error-note">{data.failedWebhooks} webhook events failed to process. The provider retries them.</p>}
              </>
            )}
            {s && (
              <div className="form-grid mt-20">
                <div className="kv-row">
                  <span>Wallets switched on</span>
                  <Switch on={s.enabled} label="Wallets switched on" onChange={(v) => edit && set({ enabled: v })} />
                </div>
                <label className="field-label">
                  Networks
                  <select className="select" disabled={!edit} value={s.networkType} onChange={(e) => set({ networkType: e.target.value as CustodySettings['networkType'] })}>
                    <option value="test">Test networks (Nile, Sepolia, BSC testnet, Bitcoin testnet)</option>
                    <option value="main">Main networks (real coins)</option>
                  </select>
                </label>
                <label className="field-label">
                  Vault ID <span className="cell-sub">(empty: the first Vault of this network type)</span>
                  <input className="input mono" disabled={!edit} value={s.vaultId} onChange={(e) => set({ vaultId: e.target.value.trim() })} />
                </label>
                <label className="field-label">
                  Withdrawals are sent from
                  <select className="select" disabled={!edit} value={s.withdrawalSource} onChange={(e) => set({ withdrawalSource: e.target.value as CustodySettings['withdrawalSource'] })}>
                    <option value="hot_wallet">The platform hot wallet (recommended)</option>
                    <option value="user_wallet">Each customer's own wallet address</option>
                  </select>
                </label>
                <p className="cell-sub">
                  Swaps and in-app credits move balances on Onvo's ledger, not coins on-chain, so a customer's address can hold less than their balance. The hot wallet always can pay; keep it funded with
                  coins and gas.
                </p>
                {s.withdrawalSource === 'hot_wallet' && (
                  <label className="field-label">
                    Hot wallet Vault Account ID <span className="cell-sub">(empty: created on first withdrawal)</span>
                    <input className="input mono" disabled={!edit} value={s.hotAccountId} onChange={(e) => set({ hotAccountId: e.target.value.trim() })} />
                  </label>
                )}
                <label className="field-label">
                  Fee priority
                  <select className="select" disabled={!edit} value={s.feePriority} onChange={(e) => set({ feePriority: e.target.value as CustodySettings['feePriority'] })}>
                    <option value="slow">Slow (cheapest)</option>
                    <option value="standard">Standard</option>
                    <option value="fast">Fast</option>
                  </select>
                </label>
                <div className="kv-row">
                  <span>Tron energy optimisation</span>
                  <Switch on={s.tronFeeOptimization} label="Tron energy optimisation" onChange={(v) => edit && set({ tronFeeOptimization: v })} />
                </div>
                {s.networkType !== data?.settings.networkType && (
                  <p className="warn-note">Changing networks starts new wallets for every profile. Wallets made on the other networks stay in the Vault but are no longer shown.</p>
                )}
                {edit && (
                  <div className="btn-row">
                    <button type="button" className="btn btn--primary" disabled={!dirty || save.busy} onClick={() => void save.run()}>
                      Save
                    </button>
                    {saved && <span className="ok-note" style={{ margin: 0 }}>Saved</span>}
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>
      </div>
      <div className="stack">
        <Card head="bar" title="Connection" labelledBy="conn">
          <div className="card__body">
            <p className="cell-sub">Test lists the Vaults the keys can see. Sync looks up each coin's Vaultody asset ID and refreshes USD prices.</p>
            {edit && (
              <div className="btn-row" style={{ marginTop: 8 }}>
                <button type="button" className="btn btn--secondary" disabled={runTest.busy} onClick={() => void runTest.run()}>
                  Test connection
                </button>
                <button type="button" className="btn btn--secondary" disabled={runSync.busy} onClick={() => void runSync.run()}>
                  Sync assets and prices
                </button>
              </div>
            )}
            {test && (
              <p className={test.ok ? 'ok-note' : 'error-note'}>
                {test.message}
                {test.vaults?.length ? ` Vaults: ${test.vaults.map((v) => v.name).join(', ')}.` : ''}
              </p>
            )}
            {test?.signing && test.signing.registered.length > 0 && (
              <div className="summary-box">
                <p className="field-label">Signing keys on this API key</p>
                {test.signing.registered.map((k) => (
                  <div key={k.fingerprint} className="kv-row">
                    <span className="mono address-box__text">{k.fingerprint}</span>
                    <span>
                      <Pill tone={k.status === 'active' ? 'success' : 'warn'} size="xs">{k.status}</Pill>{' '}
                      {k.fingerprint === test.signing!.fingerprint ? <Pill tone="info" size="xs">this server</Pill> : <Pill tone="danger" size="xs">not this server</Pill>}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {sync && (
              <p className={sync.missing.length ? 'warn-note' : 'ok-note'}>
                Found {sync.found} assets.{sync.missing.length ? ` Not available: ${sync.missing.join(', ')}.` : ''}
              </p>
            )}
            <ErrorNote error={runTest.error ?? runSync.error} />
          </div>
        </Card>
        {data && <SigningCard data={data} />}
        {data && (
          <Card head="bar" title="Webhooks" sub="Set these in the Vaultody dashboard" labelledBy="hooks">
            <div className="card__body">
              <p className="field-label">Callback URL</p>
              <p className="mono address-box__text">{data.webhookUrl}</p>
              <p className="field-label">Events</p>
              <p className="cell-sub">{data.webhookEvents.join(', ')}</p>
              <p className="cell-sub">Outgoing transfers also need an approval policy on the Vault, or they wait at "awaiting approval".</p>
            </div>
          </Card>
        )}
        {data && (
          <Card head="bar" title="Wallets" labelledBy="wcount">
            <div className="card__body">
              {data.wallets.length === 0 && <p className="cell-sub">No wallets yet.</p>}
              {data.wallets.map((w) => (
                <div key={w.context} className="kv-row">
                  <span className="mono">{w.context}</span>
                  <span>{w.count}</span>
                </div>
              ))}
              {data.hotWallet && (
                <>
                  <p className="field-label mt-20">Hot wallet · {data.hotWallet.accountId}</p>
                  {Object.entries(data.hotWallet.addresses).map(([k, v]) => (
                    <div key={k} className="kv-row">
                      <span>{k}</span>
                      <span className="mono">{v}</span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

const FLAGS: [keyof Asset & `${string}Enabled` | 'enabled', string][] = [
  ['enabled', 'On'],
  ['walletsEnabled', 'New wallets'],
  ['depositsEnabled', 'Deposits'],
  ['withdrawalsEnabled', 'Withdrawals'],
  ['swapEnabled', 'Swap'],
];

function AssetsTab() {
  const { can } = useStaff();
  const edit = can('integrations.manage');
  const { data, error, setData } = useQuery<{ assets: Asset[] }>('/admin/v1/crypto-assets', { as: 'staff', liveOn: ['crypto.updated'] });
  const patch = useAction(async (code: string, body: Partial<Record<string, boolean | number>>) => {
    setData((d) => d && { assets: d.assets.map((a) => (a.code === code ? { ...a, ...body } : a)) });
    const r = await request<{ asset: Asset }>(`/admin/v1/crypto-assets/${code}`, { as: 'staff', method: 'PATCH', body });
    setData((d) => d && { assets: d.assets.map((a) => (a.code === code ? r.asset : a)) });
  });
  return (
    <Card head="bar" title="Coins and networks" sub="Turn a coin off to hide it everywhere, or pause one action" labelledBy="assets" className="mt-20">
      <ErrorNote error={error ?? patch.error} />
      <div className="table-wrap">
        <table className="table" style={{ minWidth: 980 }}>
          <thead>
            <tr>
              <th scope="col">Coin</th>
              {FLAGS.map(([, l]) => (
                <th key={l} scope="col">
                  {l}
                </th>
              ))}
              <th scope="col" className="r">
                Min. withdrawal
              </th>
              <th scope="col" className="r">
                Withdrawal fee
              </th>
              <th scope="col">Vaultody asset ID</th>
            </tr>
          </thead>
          <tbody>
            {data?.assets.map((a) => (
              <tr key={a.code}>
                <td>
                  <span style={{ display: 'block', fontWeight: 600 }}>{a.label}</span>
                  <span className="cell-sub">
                    {a.name} · ${num(a.usd, a.usd < 10 ? 4 : 2)}
                    {a.tradable ? '' : ' · wallets and swap only'}
                  </span>
                </td>
                {FLAGS.map(([k, l]) => (
                  <td key={k}>
                    <Switch on={a[k] as boolean} label={`${l}: ${a.label}`} onChange={(v) => edit && void patch.run(a.code, { [k]: v })} />
                  </td>
                ))}
                {(['minWithdrawal', 'withdrawalFee'] as const).map((k) => (
                  <td key={k} className="r">
                    <input
                      key={`${a.code}-${a[k]}`}
                      aria-label={`${k === 'minWithdrawal' ? 'Minimum withdrawal' : 'Withdrawal fee'} for ${a.label}`}
                      className="input"
                      inputMode="decimal"
                      defaultValue={a[k]}
                      disabled={!edit}
                      style={{ width: 110, minHeight: 36, margin: 0, padding: '0 8px', borderRadius: 8, textAlign: 'right' }}
                      onBlur={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v >= 0 && v !== Number(a[k])) void patch.run(a.code, { [k]: v });
                      }}
                    />
                  </td>
                ))}
                <td className="mono cell-sub">{a.providerAssetIdTest || a.providerAssetIdMain || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

const FEATURE_LABELS: [keyof Features, string, string][] = [
  ['wallets', 'Wallets', 'Customers can create labelled wallets'],
  ['deposits', 'Deposits', 'Show deposit addresses and credit incoming coins'],
  ['withdrawals', 'Withdrawals', 'Customers can send coins out of their wallets'],
  ['swap', 'Swap', 'Change one coin for another inside the wallet'],
  ['businessProfiles', 'Business profiles', 'Customers can apply for a business profile'],
];

function FeaturesTab() {
  const { can } = useStaff();
  const edit = can('integrations.manage');
  const { data, error, setData } = useQuery<{ features: Features; swap: SwapSettings }>('/admin/v1/features', { as: 'staff', liveOn: ['features.updated'] });
  const [swap, setSwap] = useState<SwapSettings | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (data && !swap) setSwap(data.swap);
  }, [data, swap]);
  const toggle = useAction(async (k: keyof Features, v: boolean) => {
    const features = { ...data!.features, [k]: v };
    setData((d) => d && { ...d, features });
    await request('/admin/v1/features', { as: 'staff', method: 'PUT', body: features });
  });
  const saveSwap = useAction(async () => {
    await request('/admin/v1/swap-settings', { as: 'staff', method: 'PUT', body: swap });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  });
  return (
    <div className="grid-auto mt-20">
      <Card head="bar" title="Features" labelledBy="feat">
        <div className="card__body">
          <ErrorNote error={error ?? toggle.error} />
          {data &&
            FEATURE_LABELS.map(([k, l, d]) => (
              <div key={k} className="kv-row">
                <span>
                  <span style={{ display: 'block', fontWeight: 600 }}>{l}</span>
                  <span className="cell-sub">{d}</span>
                </span>
                <Switch on={data.features[k]} label={l} onChange={(v) => edit && void toggle.run(k, v)} />
              </div>
            ))}
        </div>
      </Card>
      <Card head="bar" title="Swap" sub="Priced from Vaultody USD prices; settled on Onvo's ledger" labelledBy="swapset">
        <div className="card__body">
          {swap && (
            <div className="form-grid">
              {(
                [
                  ['feePercent', 'Fee, %'],
                  ['minUsd', 'Smallest swap, USD'],
                  ['maxUsd', 'Largest swap, USD'],
                  ['quoteTtlSeconds', 'Quote holds for, seconds'],
                ] as const
              ).map(([k, l]) => (
                <label key={k} className="field-label">
                  {l}
                  <input className="input" inputMode="decimal" disabled={!edit} value={swap[k]} onChange={(e) => setSwap({ ...swap, [k]: e.target.value as unknown as number })} />
                </label>
              ))}
              <p className="cell-sub">Swaps pay out of the treasury's hot balance of the target coin (Wallet operations). A swap that needs more than is there is refused.</p>
              {edit && (
                <div className="btn-row">
                  <button type="button" className="btn btn--primary" disabled={saveSwap.busy} onClick={() => void saveSwap.run()}>
                    Save swap settings
                  </button>
                  {saved && <span className="ok-note" style={{ margin: 0 }}>Saved</span>}
                </div>
              )}
              <ErrorNote error={saveSwap.error} />
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

function SwapsTab() {
  const now = useNow(10000);
  const { data, error } = useQuery<{ swaps: SwapRow[]; last24h: { count: number; usd: string; feesUsd: string } }>('/admin/v1/swaps', { as: 'staff', liveOn: ['swap.completed'] });
  return (
    <>
      {data && (
        <div className="kpis mt-20">
          <div className="kpi">
            <p className="kpi__label">Swaps, 24 h</p>
            <p className="kpi__value">{data.last24h.count}</p>
          </div>
          <div className="kpi">
            <p className="kpi__label">Volume, 24 h</p>
            <p className="kpi__value">${num(data.last24h.usd)}</p>
          </div>
          <div className="kpi">
            <p className="kpi__label">Fees, 24 h</p>
            <p className="kpi__value">${num(data.last24h.feesUsd)}</p>
          </div>
        </div>
      )}
      <Exposure />
      <Card head="bar" title="Swaps" labelledBy="swaps" className="mt-20">
        <ErrorNote error={error} />
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 820 }}>
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Customer</th>
                <th scope="col">From</th>
                <th scope="col">To</th>
                <th scope="col" className="r">
                  Value
                </th>
                <th scope="col" className="r">
                  Fee
                </th>
              </tr>
            </thead>
            <tbody>
              {data?.swaps.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
                    No swaps yet.
                  </td>
                </tr>
              )}
              {data?.swaps.map((s) => (
                <tr key={s.id}>
                  <td>{ago(s.executedAt ?? s.createdAt, now)}</td>
                  <td>
                    <Link to={`/admin/users/${s.user.id}`}>{s.user.name}</Link>
                    <span className="cell-sub" style={{ display: 'block' }}>
                      {s.user.email}
                    </span>
                  </td>
                  <td>
                    {s.fromAmount} {s.fromCoin}
                    <span className="cell-sub" style={{ display: 'block' }}>
                      {s.fromLabel}
                    </span>
                  </td>
                  <td>
                    {s.toAmount} {s.toCoin}
                    <span className="cell-sub" style={{ display: 'block' }}>
                      {s.toLabel}
                    </span>
                  </td>
                  <td className="r num">${num(s.usdValue)}</td>
                  <td className="r num">
                    {s.feeAmount} {s.fromCoin}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}

interface ExposureRow {
  asset: string;
  label: string;
  customersHold: string;
  treasuryHolds: string;
  hot: string;
  coverage: number | null;
  swapNet7d: string;
  swapNet7dUsd: string;
  surplusUsd: string;
  short: boolean;
}

/** Where swaps have left the treasury long or short, so staff can rebalance in time. */
function Exposure() {
  const { data, error } = useQuery<{ assets: ExposureRow[]; swaps7d: number }>('/admin/v1/swaps/exposure', { as: 'staff', liveOn: ['swap.completed'] });
  return (
    <Card head="bar" title="Swap exposure" sub="Customer balances against treasury holdings, and the net swap flow over 7 days. Rebalance any coin that runs short." labelledBy="expo" className="mt-20">
      <ErrorNote error={error} />
      <div className="table-wrap">
        <table className="table" style={{ minWidth: 820 }}>
          <thead>
            <tr>
              <th scope="col">Asset</th>
              <th scope="col" className="r">Customers hold</th>
              <th scope="col" className="r">Treasury holds</th>
              <th scope="col" className="r">Coverage</th>
              <th scope="col" className="r">Swaps, 7 d</th>
              <th scope="col" className="r">Surplus</th>
            </tr>
          </thead>
          <tbody>
            {data?.assets.map((r) => (
              <tr key={r.asset}>
                <td>{r.label}</td>
                <td className="r num">{num(r.customersHold)}</td>
                <td className="r num">{num(r.treasuryHolds)}</td>
                <td className={`r num ${r.short ? 'text-danger' : ''}`} style={{ fontWeight: 600 }}>
                  {r.coverage === null ? '—' : `${Math.round(r.coverage * 100)}%`}
                </td>
                <td className="r num">
                  {Number(r.swapNet7d) > 0 ? '+' : ''}
                  {num(r.swapNet7d)} <span className="cell-sub">(${num(r.swapNet7dUsd)})</span>
                </td>
                <td className={`r num ${r.short ? 'text-danger' : ''}`}>${num(r.surplusUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
