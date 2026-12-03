import { useState } from 'react';
import { Card, Pill, Switch } from '../../components/ui';
import { DEFAULT_PAUSED, PARTNERS } from '../../data/admin';

const OVERRIDES = [
  { country: 'Brazil', rule: 'Prefer partners that offer PIX' },
  { country: 'United Kingdom', rule: 'Block Ramp' },
  { country: 'Nigeria', rule: 'Transak only' },
];

export function PartnersPage() {
  const [paused, setPaused] = useState(DEFAULT_PAUSED);

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Partners and routing</h1>
        <button type="button" className="btn btn--primary">
          Add partner
        </button>
      </div>
      <p className="page-desc">
        Turn partners on or off and choose how the router ranks their offers. Changes apply to new quotes at once.
      </p>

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
              {PARTNERS.map((p) => {
                const on = !paused[p.id];
                return (
                  <tr key={p.id}>
                    <td>
                      <span style={{ display: 'block', fontWeight: 600 }}>{p.name}</span>
                      <span className="cell-sub">{p.via}</span>
                    </td>
                    <td>{p.dirs}</td>
                    <td className={`r num ${p.rate < 85 ? 'text-danger' : ''}`} style={{ fontWeight: 600 }}>
                      {p.rate}%
                    </td>
                    <td style={{ color: 'var(--ink-2)' }}>{p.hook}</td>
                    <td className="r">
                      <label htmlFor={`w-${p.id}`} className="sr-only">
                        Weight for {p.name}
                      </label>
                      <input
                        id={`w-${p.id}`}
                        defaultValue={p.weight}
                        inputMode="numeric"
                        className="input"
                        style={{ width: 64, minHeight: 36, margin: 0, padding: '0 8px', borderRadius: 8, textAlign: 'right' }}
                      />
                    </td>
                    <td>
                      <Pill tone={p.live ? 'success' : 'warn'}>{p.live ? 'Live' : 'Sandbox'}</Pill>
                    </td>
                    <td className="r">
                      <Switch on={on} label={`Route orders to ${p.name}`} onChange={(v) => setPaused({ ...paused, [p.id]: !v })} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid-auto">
        <Card title="Routing rules" labelledBy="rules">
          <label htmlFor="rank" className="field-label" style={{ marginTop: 8 }}>
            Rank offers by
          </label>
          <select id="rank" className="select">
            <option>Amount the user receives</option>
            <option>Amount received, weighted by success rate</option>
            <option>Our margin, within the limit below</option>
          </select>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12, marginTop: 14 }}>
            <div>
              <label htmlFor="minrate" className="field-label">
                Hide partners below
              </label>
              <input id="minrate" className="input" defaultValue="85% success" />
            </div>
            <div>
              <label htmlFor="gap" className="field-label">
                Max price gap for margin
              </label>
              <input id="gap" className="input" defaultValue="0.5%" />
            </div>
          </div>
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" className="checkbox" defaultChecked />
            Send returning users to the partner they verified with
          </label>
          <button type="button" className="btn btn--primary" style={{ marginTop: 16, minHeight: 42 }}>
            Save rules
          </button>
        </Card>

        <Card title="Country overrides" sub="Force or block a partner for one country." labelledBy="cover">
          {OVERRIDES.map((o) => (
            <div key={o.country} className="kv-row" style={{ padding: '10px 0' }}>
              <span style={{ fontWeight: 500 }}>{o.country}</span>
              <span style={{ color: 'var(--ink-2)' }}>{o.rule}</span>
            </div>
          ))}
          <button type="button" className="btn btn--secondary btn--md" style={{ marginTop: 10 }}>
            Add override
          </button>
        </Card>
      </div>
    </>
  );
}
