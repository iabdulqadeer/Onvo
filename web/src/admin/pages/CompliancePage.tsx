import { useState } from 'react';
import { Card, type Tone } from '../../components/ui';

type Severity = 'High' | 'Medium' | 'Low';
const SEV_TONE: Record<Severity, Tone> = { High: 'danger', Medium: 'warn', Low: 'neutral' };

const ALERTS: {
  id: string;
  sev: Severity;
  kind: string;
  title: string;
  subject: string;
  age: string;
  owner: string;
  source: string;
  what: string;
}[] = [
  { id: 'a1', sev: 'High', kind: 'Wallet screening', title: 'High-risk withdrawal address', subject: 'R-20391 · m.dube@example.com', age: '26 min ago', owner: 'Unassigned', source: '[SCREENING VENDOR]', what: 'The destination address is linked to a high-risk service. The withdrawal is held until someone decides.' },
  { id: 'a2', sev: 'Medium', kind: 'Travel Rule', title: 'Reply pending from receiving exchange', subject: 'R-20377 · l.novak@example.com', age: '1 h ago', owner: 'Ade K.', source: '[TRAVEL RULE PROVIDER]', what: 'We sent sender details to the receiving exchange. No reply yet, so the transfer has not been released.' },
  { id: 'a3', sev: 'Medium', kind: 'Unusual activity', title: 'Five sells in one hour, new device', subject: 'k.chen@example.com', age: '2 h ago', owner: 'Unassigned', source: 'Internal rule', what: 'Several sells from a device first seen today. Check the device and the payout account before clearing.' },
  { id: 'a4', sev: 'Low', kind: 'KYC', title: 'Name on payout account does not match', subject: 's.ivanova@example.com', age: '3 h ago', owner: 'Ade K.', source: 'Partner report', what: 'The bank account name differs from the verified identity. Ask the user for proof of ownership.' },
  { id: 'a5', sev: 'Low', kind: 'Sanctions', title: 'Possible name match, auto-cleared', subject: 't.silva@example.com', age: '5 h ago', owner: 'System', source: '[KYC VENDOR]', what: 'Matched on name only; date of birth and country differ. Confirm the auto-clear.' },
];

const BLOCKED = ['Pakistan', 'North Korea', 'Iran', 'Syria', 'Cuba', '[MORE FROM COUNSEL]'];

const TRAVEL = [
  { k: 'R-20377 · outgoing', sub: 'To another exchange', v: 'Waiting', cls: 'text-warn' },
  { k: 'R-20352 · incoming', sub: 'From another exchange', v: 'Accepted', cls: 'text-success' },
  { k: 'R-20311 · outgoing', sub: 'To a private wallet', v: 'Not required', cls: 'text-muted' },
];

export function CompliancePage() {
  const [picked, setPicked] = useState('a1');
  const sel = ALERTS.find((a) => a.id === picked) ?? ALERTS[0];

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Compliance</h1>
        <button type="button" className="btn btn--secondary">
          Export for regulator
        </button>
      </div>

      <div className="split">
        <section aria-labelledby="queue" className="card split__main" style={{ flexBasis: 520 }}>
          <h2 id="queue" className="card__title card__head" style={{ borderBottom: 0 }}>
            Open alerts <span style={{ fontWeight: 500 }} className="muted">· {ALERTS.length}</span>
          </h2>
          <ul role="listbox" aria-label="Alerts" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {ALERTS.map((a) => (
              <li key={a.id} role="option" aria-selected={a.id === picked}>
                <button type="button" className="alert-item" aria-selected={a.id === picked} onClick={() => setPicked(a.id)}>
                  <span className={`sev tone-${SEV_TONE[a.sev]}`}>{a.sev}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="list-row__title" style={{ fontSize: 14 }}>
                      {a.title}
                    </span>
                    <span className="list-row__sub">
                      {a.subject} · {a.age}
                    </span>
                  </span>
                  <span className="muted" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
                    {a.owner}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="detail" className="card card--pad split__side" style={{ flexBasis: 340 }}>
          <p style={{ fontSize: 12.5, fontWeight: 600 }} className="muted">
            {sel.kind}
          </p>
          <h2 id="detail" style={{ marginTop: 4, fontSize: 18, fontWeight: 600 }}>
            {sel.title}
          </h2>
          <p style={{ marginTop: 8, fontSize: 14, lineHeight: 1.55, color: 'var(--ink-2)' }}>{sel.what}</p>
          <dl className="dl-grid">
            <dt>Subject</dt>
            <dd>{sel.subject}</dd>
            <dt>Source</dt>
            <dd>{sel.source}</dd>
            <dt>Opened</dt>
            <dd>{sel.age}</dd>
          </dl>
          <label htmlFor="case" className="field-label field-label--sm" style={{ marginTop: 14 }}>
            Case note (required to close)
          </label>
          <textarea id="case" key={sel.id} rows={3} className="textarea" />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            <button type="button" className="btn btn--primary btn--md">
              Clear alert
            </button>
            <button type="button" className="btn btn--secondary btn--md">
              Escalate
            </button>
            <button type="button" className="btn btn--danger-outline btn--md">
              Freeze user
            </button>
            <button type="button" className="btn btn--secondary btn--md">
              Prepare report
            </button>
          </div>
        </section>
      </div>

      <div className="grid-auto">
        <Card title="Blocked countries" sub="Sign-up, quotes and logins from these countries are refused." labelledBy="blocked">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
            {BLOCKED.map((b) => (
              <span key={b} className="tag">
                {b}
              </span>
            ))}
          </div>
          <button type="button" className="btn btn--secondary btn--md" style={{ marginTop: 12 }}>
            Edit list
          </button>
        </Card>
        <Card title="Travel Rule messages" labelledBy="tr">
          {TRAVEL.map((t) => (
            <div key={t.k} className="kv-row">
              <span>
                <span style={{ display: 'block', fontWeight: 500 }}>{t.k}</span>
                <span className="list-row__sub">{t.sub}</span>
              </span>
              <span style={{ fontWeight: 600 }} className={t.cls}>
                {t.v}
              </span>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}
