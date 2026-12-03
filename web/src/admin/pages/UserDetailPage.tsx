import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { request } from '../../api/client';
import { ago, initials, int, monthYear, num, shortDate, STATUS_LABEL } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import type { Order } from '../../api/types';
import { Empty, ErrorNote, Modal } from '../../components/states';
import { Bar, Card, KvRow, Pill } from '../../components/ui';
import { useStaff } from '../staffAuth';

type Tab = 'overview' | 'orders' | 'security';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'orders', label: 'Orders' },
  { id: 'security', label: 'Security' },
];

interface Detail {
  user: { id: string; handle: string; name: string; email: string; countryName: string; createdAt: string; status: 'ACTIVE' | 'FROZEN'; twoFactorEnabled: boolean; kyc: string };
  kyc: { level: string; vendor: string | null; document: string | null; reviewedAt: string | null; reason: string | null };
  limits: { key: 'buyDaily' | 'sellDaily' | 'withdrawDaily'; label: string; used: string; limit: string }[];
  balances: { asset: string; label: string; amount: string }[];
  profiles: {
    id: string;
    type: 'PERSONAL' | 'BUSINESS';
    name: string;
    status: 'ACTIVE' | 'PENDING_REVIEW' | 'REJECTED';
    custodyAccountId: string | null;
    balances: { asset: string; label: string; amount: string }[];
    wallets: { id: string; asset: string; label: string; assetLabel: string; address: string; context: string }[];
  }[];
  orders: Order[];
  sessions: { id: string; deviceName: string; ip: string; location: string; lastSeenAt: string }[];
  addresses: { id: string; label: string; network: string; short: string }[];
}

export function UserDetailPage() {
  const { userId = '' } = useParams();
  const { can } = useStaff();
  const [tab, setTab] = useState<Tab>('overview');
  const [limitsOpen, setLimitsOpen] = useState(false);
  const [confirm2fa, setConfirm2fa] = useState(false);
  const { data, error, reload } = useQuery<Detail>(`/admin/v1/users/${userId}`, { as: 'staff', liveOn: ['user.updated', 'order.updated', 'transfer.updated'] });
  const path = `/admin/v1/users/${userId}`;

  const freeze = useAction(async () => {
    await request(`${path}/${data!.user.status === 'FROZEN' ? 'unfreeze' : 'freeze'}`, { as: 'staff', body: {} });
    await reload();
  });
  const reset2fa = useAction(async () => {
    await request(`${path}/reset-2fa`, { as: 'staff', body: {} });
    setConfirm2fa(false);
    await reload();
  });
  const signOut = useAction(async (sid: string) => {
    await request(`${path}/sessions/${sid}`, { as: 'staff', method: 'DELETE' });
    await reload();
  });

  if (error) return <ErrorNote error={error} />;
  const u = data?.user;
  const frozen = u?.status === 'FROZEN';
  const mayFreeze = can('users.freeze');

  return (
    <>
      <nav aria-label="Breadcrumb" className="breadcrumb">
        <Link to="/admin/users">Users</Link> / {u?.name || u?.email || userId}
      </nav>
      <div className="page-head page-head--tight">
        <span aria-hidden="true" className="avatar">
          {u ? initials(u.name, u.email) : ''}
        </span>
        <div style={{ flex: '1 1 240px' }}>
          <h1 className="page-title" style={{ fontSize: 26 }}>
            {u?.name || u?.email || '…'}
          </h1>
          {u && (
            <p style={{ marginTop: 2, fontSize: 13 }} className="muted">
              {u.email} · {u.countryName} · joined {monthYear(u.createdAt)}
            </p>
          )}
        </div>
        {u && (
          <Pill tone={frozen ? 'danger' : 'success'} size="lg">
            {frozen ? 'Frozen' : 'Active'}
          </Pill>
        )}
        {mayFreeze && u && (
          <>
            <button type="button" className="btn btn--secondary" style={{ minHeight: 42, padding: '0 14px' }} disabled={!u.twoFactorEnabled} onClick={() => setConfirm2fa(true)}>
              Reset 2FA
            </button>
            <button type="button" className="btn btn--secondary" style={{ minHeight: 42, padding: '0 14px' }} onClick={() => setLimitsOpen(true)}>
              Change limits
            </button>
            <button
              type="button"
              className={`btn ${frozen ? 'btn--secondary' : 'btn--danger'}`}
              style={{ minHeight: 42, padding: '0 14px' }}
              disabled={freeze.busy}
              onClick={() => void freeze.run()}
            >
              {frozen ? 'Unfreeze account' : 'Freeze account'}
            </button>
          </>
        )}
      </div>
      <ErrorNote error={freeze.error ?? signOut.error} />

      <div role="tablist" aria-label="User sections" className="tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="tab" onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && data && (
        <div className="grid-auto" style={{ ['--min' as string]: '300px' }}>
          <Card title="Identity (KYC)" labelledBy="kyc">
            {[
              ['Level', data.kyc.level],
              ['Verified by', data.kyc.vendor ?? '—'],
              ['Document', data.kyc.document ?? '—'],
              ['Reviewed', data.kyc.reviewedAt ? new Date(data.kyc.reviewedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'],
              ...(data.kyc.reason ? [['Reason', data.kyc.reason]] : []),
            ].map(([k, v]) => (
              <div key={k} className="kv-row">
                <span className="muted">{k}</span>
                <span style={{ fontWeight: 500, textAlign: 'right' }}>{v}</span>
              </div>
            ))}
          </Card>
          <Card title="Limits" labelledBy="limits">
            {data.limits.map((l) => {
              const pct = Number(l.limit) ? Math.min(100, Math.round((Number(l.used) / Number(l.limit)) * 100)) : 0;
              return (
                <div key={l.key} style={{ padding: '9px 0', borderTop: '1px solid var(--line-soft)', fontSize: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="muted">{l.label}</span>
                    <span className="num">
                      {int(l.used)} / {int(l.limit)} USD
                    </span>
                  </div>
                  <span style={{ display: 'block', marginTop: 6 }}>
                    <Bar pct={`${pct}%`} />
                  </span>
                </div>
              );
            })}
          </Card>
          <Card title="In-app wallet" labelledBy="bal">
            {data.balances.map((b) => (
              <KvRow key={b.asset} k={b.label} v={<span className="num">{num(b.amount, b.asset === 'BTC' ? 5 : 2)}</span>} />
            ))}
            <p style={{ marginTop: 8, fontSize: 12.5 }} className="muted">
              All profiles together, from the ledger, updated live.
            </p>
          </Card>
          {data.profiles.map((p) => (
            <Card
              key={p.id}
              title={
                <>
                  {p.type === 'BUSINESS' ? `Business: ${p.name}` : 'Personal profile'}{' '}
                  {p.status !== 'ACTIVE' && (
                    <Pill tone={p.status === 'REJECTED' ? 'danger' : 'warn'} size="xs">
                      {p.status === 'REJECTED' ? 'Rejected' : 'In review'}
                    </Pill>
                  )}
                </>
              }
              sub={p.custodyAccountId ? `Vault Account ${p.custodyAccountId}` : 'No Vault Account yet'}
              labelledBy={`prof-${p.id}`}
            >
              {p.balances.length === 0 && <p className="muted">No balance.</p>}
              {p.balances.map((b) => (
                <KvRow key={b.asset} k={b.label} v={<span className="num">{b.amount}</span>} />
              ))}
              {p.wallets.length > 0 && (
                <>
                  <p className="field-label" style={{ marginTop: 12 }}>
                    Wallets
                  </p>
                  {p.wallets.map((w) => (
                    <KvRow
                      key={w.id}
                      k={`${w.label} · ${w.assetLabel}`}
                      v={
                        <span className="mono" title={`${w.address} (${w.context})`}>
                          {w.address.slice(0, 8)}…{w.address.slice(-6)}
                        </span>
                      }
                    />
                  ))}
                </>
              )}
            </Card>
          ))}
        </div>
      )}

      {tab === 'orders' && data && (
        <section aria-label="Orders" className="card mt-20 table-wrap">
          <table className="table table--dense" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Type</th>
                <th scope="col" className="r">Amount</th>
                <th scope="col">Partner</th>
                <th scope="col">Status</th>
                <th scope="col" className="r">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link to={`/admin/orders/${o.id}`} className="strong">
                      {o.id}
                    </Link>
                  </td>
                  <td>{o.side === 'BUY' ? 'Buy' : 'Sell'}</td>
                  <td className="r num">{o.side === 'BUY' ? `${num(o.fiatAmount)} ${o.fiatCurrency}` : `${num(o.cryptoAmount)} ${o.coin}`}</td>
                  <td>{o.partnerName}</td>
                  <td>{STATUS_LABEL[o.status]}</td>
                  <td className="r muted">{shortDate(o.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.orders.length && <Empty>No orders yet.</Empty>}
        </section>
      )}

      {tab === 'security' && data && (
        <div className="grid-auto" style={{ ['--min' as string]: '300px' }}>
          <Card title="Devices and sessions" labelledBy="dev">
            {data.sessions.map((d) => (
              <div key={d.id} className="list-row">
                <span className="list-row__main">
                  <span style={{ display: 'block', fontWeight: 500 }}>{d.deviceName}</span>
                  <span className="list-row__sub">
                    {[d.location || d.ip, ago(d.lastSeenAt) === 'Now' ? 'active now' : ago(d.lastSeenAt)].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {mayFreeze && (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    style={{ minHeight: 34, padding: '0 10px', fontSize: 12.5 }}
                    disabled={signOut.busy}
                    onClick={() => void signOut.run(d.id)}
                  >
                    Sign out
                  </button>
                )}
              </div>
            ))}
            {!data.sessions.length && <p className="muted" style={{ padding: '8px 0', fontSize: 14 }}>No active sessions.</p>}
          </Card>
          <Card title="Saved withdrawal addresses" labelledBy="addr">
            {data.addresses.map((a) => (
              <div key={a.id} style={{ padding: '10px 0', borderTop: '1px solid var(--line-soft)', fontSize: 14 }}>
                <span style={{ display: 'block', fontWeight: 500 }}>{a.label}</span>
                <span className="mono muted" style={{ display: 'block', marginTop: 2 }}>
                  {a.short} · {a.network}
                </span>
              </div>
            ))}
            {!data.addresses.length && <p className="muted" style={{ padding: '8px 0', fontSize: 14 }}>None saved.</p>}
          </Card>
        </div>
      )}

      {limitsOpen && data && <LimitsModal path={path} limits={data.limits} onClose={() => setLimitsOpen(false)} onSaved={reload} />}
      {confirm2fa && u && (
        <Modal
          title="Reset 2FA?"
          onClose={() => setConfirm2fa(false)}
          actions={
            <>
              <button type="button" className="btn btn--secondary btn--md" onClick={() => setConfirm2fa(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn--danger btn--md" disabled={reset2fa.busy} onClick={() => void reset2fa.run()}>
                Reset 2FA
              </button>
            </>
          }
        >
          <p style={{ marginTop: 10, fontSize: 14, lineHeight: 1.5 }} className="muted">
            {u.email} will need to set up 2FA again. Withdrawals pause for 24 hours. Only do this after confirming their identity.
          </p>
          <ErrorNote error={reset2fa.error} />
        </Modal>
      )}
    </>
  );
}

function LimitsModal({ path, limits, onClose, onSaved }: { path: string; limits: Detail['limits']; onClose: () => void; onSaved: () => Promise<void> }) {
  const [vals, setVals] = useState(() => Object.fromEntries(limits.map((l) => [l.key, String(Math.round(Number(l.limit)))])));
  const save = useAction(async () => {
    await request(`${path}/limits`, { as: 'staff', method: 'PATCH', body: Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, Number(v)])) });
    await onSaved();
    onClose();
  });
  return (
    <Modal
      title="Change daily limits"
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy} onClick={() => void save.run()}>
            Save limits
          </button>
        </>
      }
    >
      <div className="form-grid">
        {limits.map((l) => (
          <div key={l.key}>
            <label htmlFor={`lim-${l.key}`} className="field-label">
              {l.label}, USD
            </label>
            <input id={`lim-${l.key}`} className="input" inputMode="numeric" value={vals[l.key]} onChange={(e) => setVals({ ...vals, [l.key]: e.target.value.replace(/[^\d]/g, '') })} />
          </div>
        ))}
      </div>
      <ErrorNote error={save.error} />
    </Modal>
  );
}
