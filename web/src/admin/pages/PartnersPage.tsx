import { useEffect, useState } from 'react';
import { request } from '../../api/client';
import { ago } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import { useNow } from '../../api/useDebounced';
import { ErrorNote, Modal } from '../../components/states';
import { Card, Pill, Switch } from '../../components/ui';
import { useStaff } from '../staffAuth';

interface Partner {
  id: string;
  name: string;
  via: string;
  supportsBuy: boolean;
  supportsSell: boolean;
  methods: string[];
  weight: number;
  enabled: boolean;
  mode: 'LIVE' | 'SANDBOX';
  successRate: number;
  lastWebhookAt: string | null;
  integration: 'simulator' | 'live' | 'unavailable';
  webhookUrl: string;
  assetCodes: Record<string, string>;
}
interface Routing {
  rankBy: 'receive' | 'weighted' | 'margin';
  minSuccess: number;
  maxMarginGap: number;
  stickyPartner: boolean;
}
interface Data {
  partners: Partner[];
  overrides: { id: string; country: string; countryName: string; label: string }[];
  routing: Routing;
}

const COUNTRY_OPTIONS: [string, string][] = [
  ['BR', 'Brazil'], ['DE', 'Germany'], ['FR', 'France'], ['GB', 'United Kingdom'], ['GH', 'Ghana'], ['KE', 'Kenya'],
  ['NG', 'Nigeria'], ['NL', 'Netherlands'], ['PH', 'Philippines'], ['ES', 'Spain'], ['US', 'United States'], ['ZA', 'South Africa'],
];

export function PartnersPage() {
  const { can } = useStaff();
  const edit = can('config.edit');
  const now = useNow(5000);
  const { data, error, reload, setData } = useQuery<Data>('/admin/v1/partners', { as: 'staff', liveOn: ['partner.updated', 'stats.changed'] });
  const [rules, setRules] = useState<Routing | null>(null);
  const [adding, setAdding] = useState(false);
  const [overriding, setOverriding] = useState(false);
  const [codesFor, setCodesFor] = useState<Partner | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (data && !rules) setRules(data.routing);
  }, [data, rules]);

  const patch = useAction(async (id: string, body: Partial<Partner>) => {
    setData((d) => d && { ...d, partners: d.partners.map((p) => (p.id === id ? { ...p, ...body } : p)) });
    await request(`/admin/v1/partners/${id}`, { as: 'staff', method: 'PATCH', body });
  });
  const saveRules = useAction(async () => {
    await request('/admin/v1/routing', { as: 'staff', method: 'PUT', body: rules });
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  });
  const removeOverride = useAction(async (id: string) => {
    await request(`/admin/v1/routing/overrides/${id}`, { as: 'staff', method: 'DELETE' });
    await reload();
  });

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Partners and routing</h1>
        {edit && (
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}>
            Add partner
          </button>
        )}
      </div>
      <p className="page-desc">Turn partners on or off and choose how the router ranks their offers. Changes apply to new quotes at once.</p>
      <ErrorNote error={error ?? patch.error ?? removeOverride.error} />

      <Card head="bar" title="Partners" labelledBy="plist" className="mt-20">
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 900 }}>
            <thead>
              <tr>
                <th scope="col">Partner</th>
                <th scope="col">Buy / sell</th>
                <th scope="col" className="r">Success, 24 h</th>
                <th scope="col">Last webhook</th>
                <th scope="col" className="r">Weight</th>
                <th scope="col">Mode</th>
                <th scope="col" className="r">Routing</th>
              </tr>
            </thead>
            <tbody>
              {data?.partners.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span style={{ display: 'block', fontWeight: 600 }}>{p.name}</span>
                    <span className="cell-sub">{p.via}</span>
                    <span style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      <Pill tone={p.integration === 'live' ? 'success' : p.integration === 'unavailable' ? 'danger' : 'neutral'}>
                        {p.integration === 'live' ? 'Connected' : p.integration === 'unavailable' ? 'No keys / integration' : 'Simulator'}
                      </Pill>
                      {p.integration !== 'simulator' && (
                        <button type="button" className="link-btn" onClick={() => setCodesFor(p)}>
                          Asset codes
                        </button>
                      )}
                    </span>
                  </td>
                  <td>{[p.supportsBuy && 'Buy', p.supportsSell && 'sell'].filter(Boolean).join(', ').replace(/^sell/, 'Sell')}</td>
                  <td className={`r num ${p.successRate < 85 ? 'text-danger' : ''}`} style={{ fontWeight: 600 }}>
                    {p.successRate}%
                  </td>
                  <td style={{ color: 'var(--ink-2)' }}>{ago(p.lastWebhookAt, now)}</td>
                  <td className="r">
                    <label htmlFor={`w-${p.id}`} className="sr-only">
                      Weight for {p.name}
                    </label>
                    <input
                      id={`w-${p.id}`}
                      key={`${p.id}-${p.weight}`}
                      defaultValue={p.weight}
                      inputMode="numeric"
                      className="input"
                      disabled={!edit}
                      style={{ width: 64, minHeight: 36, margin: 0, padding: '0 8px', borderRadius: 8, textAlign: 'right' }}
                      onBlur={(e) => {
                        const w = Number(e.target.value);
                        if (Number.isInteger(w) && w >= 0 && w <= 100 && w !== p.weight) void patch.run(p.id, { weight: w });
                      }}
                    />
                  </td>
                  <td>
                    {edit ? (
                      <button
                        type="button"
                        className="link-btn"
                        title="Switch mode"
                        onClick={() => void patch.run(p.id, { mode: p.mode === 'LIVE' ? 'SANDBOX' : 'LIVE' })}
                      >
                        <Pill tone={p.mode === 'LIVE' ? 'success' : 'warn'}>{p.mode === 'LIVE' ? 'Live' : 'Sandbox'}</Pill>
                      </button>
                    ) : (
                      <Pill tone={p.mode === 'LIVE' ? 'success' : 'warn'}>{p.mode === 'LIVE' ? 'Live' : 'Sandbox'}</Pill>
                    )}
                  </td>
                  <td className="r">
                    {edit ? <Switch on={p.enabled} label={`Route orders to ${p.name}`} onChange={(v) => void patch.run(p.id, { enabled: v })} /> : p.enabled ? 'On' : 'Off'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {data?.partners.some((p) => p.integration !== 'simulator') && (
        <Card title="Webhook addresses" sub="Paste each address into the partner's dashboard (webhook / callback URL)." labelledBy="hooks" className="mt-20">
          {data.partners
            .filter((p) => p.integration !== 'simulator' && p.id !== 'ramp')
            .map((p) => (
              <div key={p.id} className="kv-row">
                <span>{p.name}</span>
                <code style={{ fontSize: 12.5, wordBreak: 'break-all' }}>{p.webhookUrl}</code>
              </div>
            ))}
          <p className="cell-sub" style={{ marginTop: 8 }}>Ramp needs no setting: each checkout carries its own webhook address. Sumsub: {data.partners[0]?.webhookUrl.replace(/partners\/.*$/, 'kyc/sumsub')}</p>
        </Card>
      )}

      <div className="grid-auto">
        <Card title="Routing rules" labelledBy="rules">
          {rules && (
            <>
              <label htmlFor="rank" className="field-label" style={{ marginTop: 8 }}>
                Rank offers by
              </label>
              <select id="rank" className="select" disabled={!edit} value={rules.rankBy} onChange={(e) => setRules({ ...rules, rankBy: e.target.value as Routing['rankBy'] })}>
                <option value="receive">Amount the user receives</option>
                <option value="weighted">Amount received, weighted by success rate</option>
                <option value="margin">Our margin, within the limit below</option>
              </select>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginTop: 14 }}>
                <div>
                  <label htmlFor="minrate" className="field-label">
                    Hide partners below, % success
                  </label>
                  <input id="minrate" className="input" inputMode="numeric" disabled={!edit} value={rules.minSuccess} onChange={(e) => setRules({ ...rules, minSuccess: Number(e.target.value.replace(/[^\d]/g, '')) })} />
                </div>
                <div>
                  <label htmlFor="gap" className="field-label">
                    Max price gap for margin, %
                  </label>
                  <input id="gap" className="input" inputMode="decimal" disabled={!edit} value={rules.maxMarginGap} onChange={(e) => setRules({ ...rules, maxMarginGap: Number(e.target.value) || 0 })} />
                </div>
              </div>
              <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, fontSize: 14, cursor: 'pointer' }}>
                <input type="checkbox" className="checkbox" disabled={!edit} checked={rules.stickyPartner} onChange={(e) => setRules({ ...rules, stickyPartner: e.target.checked })} />
                Send returning users to the partner they verified with
              </label>
              <ErrorNote error={saveRules.error} />
              {edit && (
                <button type="button" className="btn btn--primary" style={{ marginTop: 16, minHeight: 42 }} disabled={saveRules.busy} onClick={() => void saveRules.run()}>
                  {saved ? 'Saved' : 'Save rules'}
                </button>
              )}
            </>
          )}
        </Card>

        <Card title="Country overrides" sub="Force or block a partner for one country." labelledBy="cover">
          {data?.overrides.map((o) => (
            <div key={o.id} className="kv-row" style={{ padding: '10px 0' }}>
              <span style={{ fontWeight: 500 }}>{o.countryName}</span>
              <span style={{ color: 'var(--ink-2)', display: 'flex', gap: 12, alignItems: 'center' }}>
                {o.label}
                {edit && (
                  <button type="button" className="link-btn" style={{ color: 'var(--danger-fg)' }} onClick={() => void removeOverride.run(o.id)} aria-label={`Remove override for ${o.countryName}`}>
                    Remove
                  </button>
                )}
              </span>
            </div>
          ))}
          {edit && (
            <button type="button" className="btn btn--secondary btn--md" style={{ marginTop: 10 }} onClick={() => setOverriding(true)}>
              Add override
            </button>
          )}
        </Card>
      </div>

      {codesFor && <AssetCodes partner={codesFor} onClose={() => setCodesFor(null)} onSaved={reload} />}
      {adding && <AddPartner onClose={() => setAdding(false)} onSaved={reload} />}
      {overriding && data && <AddOverride partners={data.partners} onClose={() => setOverriding(false)} onSaved={reload} />}
    </>
  );
}

function AddPartner({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({ name: '', via: 'Direct API', methods: 'Card', feePct: '2.0', buy: true, sell: true });
  const save = useAction(async () => {
    await request('/admin/v1/partners', {
      as: 'staff',
      body: {
        id: f.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
        name: f.name,
        via: f.via,
        methods: f.methods.split(',').map((m) => m.trim()).filter(Boolean),
        feeRate: Number(f.feePct) / 100,
        supportsBuy: f.buy,
        supportsSell: f.sell,
      },
    });
    await onSaved();
    onClose();
  });
  return (
    <Modal
      title="Add partner"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy || f.name.trim().length < 2} onClick={() => void save.run()}>
            Add in sandbox
          </button>
        </>
      }
    >
      <p style={{ marginTop: 8, fontSize: 13.5 }} className="muted">
        New partners start in sandbox with routing off. Connect their API keys before switching to live.
      </p>
      <div className="form-grid">
        <div>
          <label htmlFor="np-name" className="field-label">Name</label>
          <input id="np-name" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div>
          <label htmlFor="np-via" className="field-label">Connection</label>
          <input id="np-via" className="input" value={f.via} onChange={(e) => setF({ ...f, via: e.target.value })} />
        </div>
        <div>
          <label htmlFor="np-methods" className="field-label">Payment methods, comma separated</label>
          <input id="np-methods" className="input" value={f.methods} onChange={(e) => setF({ ...f, methods: e.target.value })} />
        </div>
        <div>
          <label htmlFor="np-fee" className="field-label">Partner fee, %</label>
          <input id="np-fee" className="input" inputMode="decimal" value={f.feePct} onChange={(e) => setF({ ...f, feePct: e.target.value })} />
        </div>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14 }}>
          <input type="checkbox" className="checkbox" checked={f.buy} onChange={(e) => setF({ ...f, buy: e.target.checked })} /> Supports buy
        </label>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14 }}>
          <input type="checkbox" className="checkbox" checked={f.sell} onChange={(e) => setF({ ...f, sell: e.target.checked })} /> Supports sell
        </label>
      </div>
      <ErrorNote error={save.error} />
    </Modal>
  );
}

function AddOverride({ partners, onClose, onSaved }: { partners: Partner[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [country, setCountry] = useState('BR');
  const [kind, setKind] = useState<'prefer_method' | 'block' | 'only'>('block');
  const [partnerId, setPartnerId] = useState(partners[0]?.id ?? '');
  const [method, setMethod] = useState('PIX');
  const save = useAction(async () => {
    await request('/admin/v1/routing/overrides', { as: 'staff', body: { country, kind, partnerId: kind === 'prefer_method' ? undefined : partnerId, method: kind === 'prefer_method' ? method : undefined } });
    await onSaved();
    onClose();
  });
  return (
    <Modal
      title="Add country override"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy} onClick={() => void save.run()}>
            Add override
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div>
          <label htmlFor="ov-c" className="field-label">Country</label>
          <select id="ov-c" className="select" value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRY_OPTIONS.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="ov-k" className="field-label">Rule</label>
          <select id="ov-k" className="select" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="block">Block a partner</option>
            <option value="only">Use only one partner</option>
            <option value="prefer_method">Prefer partners with a payment method</option>
          </select>
        </div>
        {kind === 'prefer_method' ? (
          <div>
            <label htmlFor="ov-m" className="field-label">Payment method</label>
            <input id="ov-m" className="input" value={method} onChange={(e) => setMethod(e.target.value)} />
          </div>
        ) : (
          <div>
            <label htmlFor="ov-p" className="field-label">Partner</label>
            <select id="ov-p" className="select" value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <ErrorNote error={save.error} />
    </Modal>
  );
}

const ASSETS = ['USDT_TRC20', 'USDT_ERC20', 'USDT_BEP20', 'USDC_TRC20', 'USDC_ERC20', 'USDC_BEP20', 'BTC'];
const CODE_HINT: Record<string, string> = {
  transak: 'SYMBOL:network, as Transak lists it (for example USDT:tron).',
  moonpay: 'The currency code shown in your MoonPay Dashboard (for example usdt_trx).',
  ramp: 'CHAIN_SYMBOL, as Ramp lists it (for example ETH_USDT).',
};

function AssetCodes({ partner, onClose, onSaved }: { partner: Partner; onClose: () => void; onSaved: () => Promise<void> }) {
  const [codes, setCodes] = useState<Record<string, string>>(() => Object.fromEntries(ASSETS.map((a) => [a, partner.assetCodes[a] ?? ''])));
  const save = useAction(async () => {
    await request(`/admin/v1/partners/${partner.id}/asset-codes`, { as: 'staff', method: 'PUT', body: { codes } });
    await onSaved();
    onClose();
  });
  return (
    <Modal
      title={`${partner.name} asset codes`}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy} onClick={() => void save.run()}>
            Save codes
          </button>
        </>
      }
    >
      <p style={{ marginTop: 8, fontSize: 13.5 }} className="muted">
        {CODE_HINT[partner.id] ?? 'How this partner names each asset.'} Leave a field empty to stop offering that asset through {partner.name}.
      </p>
      <div className="form-grid">
        {ASSETS.map((a) => (
          <div key={a}>
            <label htmlFor={`code-${a}`} className="field-label">
              {a.replace('_', ' (') + (a.includes('_') ? ')' : '')}
            </label>
            <input id={`code-${a}`} className="input" value={codes[a]} onChange={(e) => setCodes({ ...codes, [a]: e.target.value })} />
          </div>
        ))}
      </div>
      <ErrorNote error={save.error} />
    </Modal>
  );
}
