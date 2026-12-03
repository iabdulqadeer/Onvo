import { useState } from 'react';
import { request } from '../../api/client';
import { useAction, useQuery } from '../../api/hooks';
import { ErrorNote, Modal } from '../../components/states';
import { Card } from '../../components/ui';
import { useStaff } from '../staffAuth';

/** Example partner fee used by the preview, per the design. */
const PARTNER_FEE_RATE = 0.019;

interface Rule {
  id: string;
  country: string | null;
  countryName: string;
  method: string | null;
  coins: string[];
  side: 'BUY' | 'SELL';
  percent: string;
  minUsd: string;
  base: boolean;
}

const COUNTRIES: [string, string][] = [
  ['', 'All countries'], ['BR', 'Brazil'], ['DE', 'Germany'], ['FR', 'France'], ['GB', 'United Kingdom'], ['GH', 'Ghana'], ['KE', 'Kenya'],
  ['NG', 'Nigeria'], ['NL', 'Netherlands'], ['PH', 'Philippines'], ['ES', 'Spain'], ['US', 'United States'], ['ZA', 'South Africa'],
];
const METHODS = ['', 'Card', 'Bank transfer', 'Apple Pay', 'Google Pay', 'PIX', 'PayPal', 'Open banking'];

export function FeesPage() {
  const { can } = useStaff();
  const edit = can('config.edit');
  const { data, error, reload } = useQuery<{ rules: Rule[] }>('/admin/v1/fees', { as: 'staff', liveOn: ['fees.updated'] });
  const [editing, setEditing] = useState<Rule | 'new' | null>(null);
  const [amt, setAmt] = useState('500');
  const [pct, setPct] = useState('0.5');
  const amount = parseFloat(amt) || 0;
  const partnerFee = amount * PARTNER_FEE_RATE;
  const platformFee = (amount * (parseFloat(pct) || 0)) / 100;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Fees</h1>
        {edit && (
          <button type="button" className="btn btn--primary" onClick={() => setEditing('new')}>
            Add fee rule
          </button>
        )}
      </div>
      <p className="page-desc">Our platform fee, added on top of the partner's quote. The most specific matching rule wins.</p>
      <ErrorNote error={error} />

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
                {data?.rules.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: r.base ? 600 : 400 }}>{r.countryName}</td>
                    <td>{r.method ?? 'Any'}</td>
                    <td>{r.coins.length ? r.coins.join(', ') : 'Any'}</td>
                    <td>{r.side === 'BUY' ? 'Buy' : 'Sell'}</td>
                    <td className="r num" style={{ fontWeight: 600 }}>
                      {r.percent}%
                    </td>
                    <td className="r num">{r.minUsd} USD</td>
                    <td className="r">
                      {edit && (
                        <button type="button" className="link-btn" onClick={() => setEditing(r)}>
                          Edit
                        </button>
                      )}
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
              {Math.max(0, amount - partnerFee - platformFee).toFixed(2)} USDT
            </dd>
          </dl>
          <p style={{ marginTop: 12, fontSize: 12.5, lineHeight: 1.5 }} className="muted">
            Network fees come from each partner's quote and are not shown here.
          </p>
        </Card>
      </div>

      {editing && <RuleModal rule={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}

function RuleModal({ rule, onClose, onSaved }: { rule: Rule | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({
    country: rule?.country ?? '',
    method: rule?.method ?? '',
    coins: rule?.coins ?? [],
    side: rule?.side ?? 'BUY',
    percent: rule?.percent ?? '0.50',
    minUsd: rule?.minUsd ?? '1.00',
  });
  const save = useAction(async () => {
    const body = { country: f.country || null, method: f.method || null, coins: f.coins, side: f.side, percent: Number(f.percent), minUsd: Number(f.minUsd) };
    if (rule) await request(`/admin/v1/fees/${rule.id}`, { as: 'staff', method: 'PATCH', body: rule.base ? { percent: body.percent, minUsd: body.minUsd } : body });
    else await request('/admin/v1/fees', { as: 'staff', body });
    await onSaved();
    onClose();
  });
  const del = useAction(async () => {
    await request(`/admin/v1/fees/${rule!.id}`, { as: 'staff', method: 'DELETE' });
    await onSaved();
    onClose();
  });
  const locked = !!rule?.base;
  return (
    <Modal
      title={rule ? 'Edit fee rule' : 'Add fee rule'}
      onClose={onClose}
      actions={
        <>
          {rule && !rule.base && (
            <button type="button" className="btn btn--danger-text btn--md" style={{ marginRight: 'auto' }} disabled={del.busy} onClick={() => void del.run()}>
              Delete
            </button>
          )}
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy} onClick={() => void save.run()}>
            Save rule
          </button>
        </>
      }
    >
      {locked && (
        <p style={{ marginTop: 8, fontSize: 13.5 }} className="muted">
          This is the base rule for {f.side === 'BUY' ? 'buys' : 'sells'}. Only the fee and minimum can change.
        </p>
      )}
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div>
          <label htmlFor="fr-c" className="field-label">Country</label>
          <select id="fr-c" className="select" disabled={locked} value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>
            {COUNTRIES.map(([c, n]) => (
              <option key={c} value={c}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="fr-m" className="field-label">Payment method</label>
          <select id="fr-m" className="select" disabled={locked} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {m || 'Any'}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="fr-s" className="field-label">Direction</label>
          <select id="fr-s" className="select" disabled={locked} value={f.side} onChange={(e) => setF({ ...f, side: e.target.value as 'BUY' | 'SELL' })}>
            <option value="BUY">Buy</option>
            <option value="SELL">Sell</option>
          </select>
        </div>
        <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="field-label">Coins (none = any)</legend>
          <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
            {['USDT', 'USDC', 'BTC'].map((c) => (
              <label key={c} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 14 }}>
                <input
                  type="checkbox"
                  className="checkbox"
                  disabled={locked}
                  checked={f.coins.includes(c)}
                  onChange={(e) => setF({ ...f, coins: e.target.checked ? [...f.coins, c] : f.coins.filter((x) => x !== c) })}
                />
                {c}
              </label>
            ))}
          </div>
        </fieldset>
        <div>
          <label htmlFor="fr-p" className="field-label">Fee, %</label>
          <input id="fr-p" className="input" inputMode="decimal" value={f.percent} onChange={(e) => setF({ ...f, percent: e.target.value })} />
        </div>
        <div>
          <label htmlFor="fr-min" className="field-label">Minimum, USD</label>
          <input id="fr-min" className="input" inputMode="decimal" value={f.minUsd} onChange={(e) => setF({ ...f, minUsd: e.target.value })} />
        </div>
      </div>
      <ErrorNote error={save.error ?? del.error} />
    </Modal>
  );
}
