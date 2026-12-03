import { useEffect, useState } from 'react';
import { download, request } from '../../api/client';
import { ago } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import { useNow } from '../../api/useDebounced';
import { Empty, ErrorNote, Modal } from '../../components/states';
import { Card, type Tone } from '../../components/ui';
import { useStaff } from '../staffAuth';

type Severity = 'HIGH' | 'MEDIUM' | 'LOW';
const SEV: Record<Severity, [Tone, string]> = { HIGH: ['danger', 'High'], MEDIUM: ['warn', 'Medium'], LOW: ['neutral', 'Low'] };

interface Alert {
  id: string;
  ref: string;
  severity: Severity;
  kind: string;
  title: string;
  description: string;
  subject: string;
  source: string;
  status: string;
  owner: string;
  userId: string | null;
  createdAt: string;
}
interface Data {
  alerts: Alert[];
  blocked: { code: string; name: string }[];
  blockedAddresses: { address: string; reason: string }[];
  screeningVendor: string;
  travel: { id: string; ref: string; direction: string; counterparty: string; status: string }[];
}

const TRAVEL: Record<string, [string, string]> = {
  waiting: ['Waiting', 'text-warn'],
  accepted: ['Accepted', 'text-success'],
  not_required: ['Not required', 'text-muted'],
  rejected: ['Rejected', 'text-danger'],
};

const ALL_COUNTRIES: [string, string][] = [
  ['CU', 'Cuba'], ['IR', 'Iran'], ['KP', 'North Korea'], ['PK', 'Pakistan'], ['SY', 'Syria'], ['TR', 'Turkey'], ['EG', 'Egypt'], ['VN', 'Vietnam'], ['IN', 'India'], ['ID', 'Indonesia'],
];

export function CompliancePage() {
  const { can } = useStaff();
  const now = useNow();
  const { data, error, reload } = useQuery<Data>('/admin/v1/compliance', { as: 'staff', liveOn: ['alert.created', 'alert.updated', 'compliance.updated'] });
  const [picked, setPicked] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(false);
  const [editingAddresses, setEditingAddresses] = useState(false);
  const sel = data?.alerts.find((a) => a.id === picked) ?? data?.alerts[0];
  useEffect(() => setNote(''), [sel?.id]);

  const act = useAction(async (action: 'clear' | 'escalate' | 'report' | 'freeze-user') => {
    await request(`/admin/v1/alerts/${sel!.id}/${action}`, { as: 'staff', body: action === 'freeze-user' ? {} : { note } });
    if (action !== 'freeze-user') setNote('');
    await reload();
  });
  const exp = useAction(() => download('/admin/v1/compliance/export', 'compliance-alerts.csv'));
  const mayClear = can('compliance.clear');

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Compliance</h1>
        {can('reports.export') && (
          <button type="button" className="btn btn--secondary" disabled={exp.busy} onClick={() => void exp.run()}>
            Export for regulator
          </button>
        )}
      </div>
      <ErrorNote error={error ?? exp.error} />

      <div className="split">
        <section aria-labelledby="queue" className="card split__main" style={{ flexBasis: 520 }}>
          <h2 id="queue" className="card__title card__head" style={{ borderBottom: 0 }}>
            Open alerts <span style={{ fontWeight: 500 }} className="muted">· {data?.alerts.length ?? '…'}</span>
          </h2>
          <ul role="listbox" aria-label="Alerts" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {data?.alerts.map((a) => (
              <li key={a.id} role="option" aria-selected={a.id === sel?.id}>
                <button type="button" className="alert-item" aria-selected={a.id === sel?.id} onClick={() => setPicked(a.id)}>
                  <span className={`sev tone-${SEV[a.severity][0]}`}>{SEV[a.severity][1]}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="list-row__title" style={{ fontSize: 14 }}>
                      {a.title}
                    </span>
                    <span className="list-row__sub">
                      {a.subject} · {ago(a.createdAt, now)}
                    </span>
                  </span>
                  <span className="muted" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>
                    {a.status === 'ESCALATED' ? 'Escalated' : a.owner}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {data && !data.alerts.length && <Empty>No open alerts.</Empty>}
        </section>

        {sel && (
          <section aria-labelledby="detail" className="card card--pad split__side" style={{ flexBasis: 340 }}>
            <p style={{ fontSize: 12.5, fontWeight: 600 }} className="muted">
              {sel.kind} · {sel.ref}
            </p>
            <h2 id="detail" style={{ marginTop: 4, fontSize: 18, fontWeight: 600 }}>
              {sel.title}
            </h2>
            <p style={{ marginTop: 8, fontSize: 14, lineHeight: 1.55, color: 'var(--ink-2)' }}>{sel.description}</p>
            <dl className="dl-grid">
              <dt>Subject</dt>
              <dd>{sel.subject}</dd>
              <dt>Source</dt>
              <dd>{sel.source}</dd>
              <dt>Opened</dt>
              <dd>{ago(sel.createdAt, now)}</dd>
            </dl>
            {mayClear ? (
              <>
                <label htmlFor="case" className="field-label field-label--sm" style={{ marginTop: 14 }}>
                  Case note (required to close)
                </label>
                <textarea id="case" rows={3} className="textarea" value={note} onChange={(e) => setNote(e.target.value)} />
                <ErrorNote error={act.error} />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                  <button type="button" className="btn btn--primary btn--md" disabled={act.busy || note.trim().length < 3} onClick={() => void act.run('clear')}>
                    Clear alert
                  </button>
                  <button type="button" className="btn btn--secondary btn--md" disabled={act.busy || sel.status === 'ESCALATED'} onClick={() => void act.run('escalate')}>
                    Escalate
                  </button>
                  {can('users.freeze') && sel.userId && (
                    <button type="button" className="btn btn--danger-outline btn--md" disabled={act.busy} onClick={() => void act.run('freeze-user')}>
                      Freeze user
                    </button>
                  )}
                  <button type="button" className="btn btn--secondary btn--md" disabled={act.busy || note.trim().length < 3} onClick={() => void act.run('report')}>
                    Prepare report
                  </button>
                </div>
              </>
            ) : (
              <p className="muted" style={{ marginTop: 14, fontSize: 13.5 }}>
                Compliance staff review and close alerts.
              </p>
            )}
          </section>
        )}
      </div>

      <div className="grid-auto">
        <Card title="Blocked countries" sub="Sign-up, quotes and logins from these countries are refused." labelledBy="blocked">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
            {data?.blocked.map((b) => (
              <span key={b.code} className="tag">
                {b.name}
              </span>
            ))}
          </div>
          {mayClear && (
            <button type="button" className="btn btn--secondary btn--md" style={{ marginTop: 12 }} onClick={() => setEditing(true)}>
              Edit list
            </button>
          )}
        </Card>
        <Card title="Blocked addresses" sub={`No buy is delivered to, and no withdrawal is sent to, these addresses. Screening: ${data?.screeningVendor ?? ''}.`} labelledBy="baddr">
          {data && data.blockedAddresses.length === 0 && <p className="cell-sub">No addresses yet.</p>}
          {data?.blockedAddresses.slice(0, 8).map((b) => (
            <div key={b.address} className="kv-row">
              <code style={{ fontSize: 12.5, wordBreak: 'break-all' }}>{b.address}</code>
              <span className="cell-sub">{b.reason}</span>
            </div>
          ))}
          {data && data.blockedAddresses.length > 8 && <p className="cell-sub">and {data.blockedAddresses.length - 8} more</p>}
          {mayClear && (
            <button type="button" className="btn btn--secondary btn--md" style={{ marginTop: 12 }} onClick={() => setEditingAddresses(true)}>
              Edit addresses
            </button>
          )}
        </Card>
        <Card title="Travel Rule messages" labelledBy="tr">
          {data?.travel.map((t) => (
            <div key={t.id} className="kv-row">
              <span>
                <span style={{ display: 'block', fontWeight: 500 }}>
                  {t.ref} · {t.direction}
                </span>
                <span className="list-row__sub">{t.counterparty}</span>
              </span>
              <span style={{ fontWeight: 600 }} className={TRAVEL[t.status]?.[1]}>
                {TRAVEL[t.status]?.[0] ?? t.status}
              </span>
            </div>
          ))}
        </Card>
      </div>

      {editingAddresses && data && <AddressesModal current={data.blockedAddresses} onClose={() => setEditingAddresses(false)} onSaved={reload} />}
      {editing && data && <BlockedModal current={data.blocked.map((b) => b.code)} onClose={() => setEditing(false)} onSaved={reload} />}
    </>
  );
}

function BlockedModal({ current, onClose, onSaved }: { current: string[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [codes, setCodes] = useState(current);
  const save = useAction(async () => {
    await request('/admin/v1/blocked-countries', { as: 'staff', method: 'PUT', body: { codes } });
    await onSaved();
    onClose();
  });
  return (
    <Modal
      title="Blocked countries"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy} onClick={() => void save.run()}>
            Save list
          </button>
        </>
      }
    >
      <div className="form-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
        {ALL_COUNTRIES.map(([c, n]) => (
          <label key={c} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
            <input type="checkbox" className="checkbox" checked={codes.includes(c)} onChange={(e) => setCodes(e.target.checked ? [...codes, c] : codes.filter((x) => x !== c))} />
            {n}
          </label>
        ))}
      </div>
      <ErrorNote error={save.error} />
    </Modal>
  );
}

function AddressesModal({ current, onClose, onSaved }: { current: { address: string; reason: string }[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [text, setText] = useState(current.map((b) => `${b.address}, ${b.reason}`).join('\n'));
  const entries = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(',');
      return i < 0 ? { address: l, reason: 'Blocked by compliance' } : { address: l.slice(0, i).trim(), reason: l.slice(i + 1).trim() || 'Blocked by compliance' };
    });
  const save = useAction(async () => {
    await request('/admin/v1/blocked-addresses', { as: 'staff', method: 'PUT', body: { entries } });
    await onSaved();
    onClose();
  });
  return (
    <Modal
      title="Blocked addresses"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy} onClick={() => void save.run()}>
            Save {entries.length} {entries.length === 1 ? 'address' : 'addresses'}
          </button>
        </>
      }
    >
      <label htmlFor="baddr-text" className="field-label" style={{ marginTop: 8 }}>
        One per line: address, reason
      </label>
      <textarea id="baddr-text" className="input" rows={10} style={{ fontFamily: 'var(--font-mono, monospace)', fontSize: 13 }} value={text} onChange={(e) => setText(e.target.value)} />
      <ErrorNote error={save.error} />
    </Modal>
  );
}
