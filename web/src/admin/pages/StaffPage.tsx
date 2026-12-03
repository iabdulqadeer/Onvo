import { useState } from 'react';
import { request } from '../../api/client';
import { ago } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import { ErrorNote, Modal } from '../../components/states';
import { Card, Pill } from '../../components/ui';
import { useStaff } from '../staffAuth';

interface StaffRow {
  id: string;
  name: string;
  email: string;
  role: string;
  roleLabel: string;
  twoFactor: string | null;
  lastActiveAt: string | null;
  status: 'INVITED' | 'ACTIVE' | 'DISABLED';
}
interface Data {
  staff: StaffRow[];
  roles: { id: string; label: string }[];
  permissions: { id: string; label: string; roles: string[] }[];
  pendingChanges: { id: string; role: string; roleLabel: string; permission: string; permissionLabel: string; grant: boolean; requestedBy: string; requestedById: string }[];
}

const STATUS: Record<StaffRow['status'], ['success' | 'neutral' | 'danger', string]> = {
  ACTIVE: ['success', 'Active'],
  INVITED: ['neutral', 'Invited'],
  DISABLED: ['danger', 'Disabled'],
};

export function StaffPage() {
  const { can, me } = useStaff();
  const manage = can('staff.manage');
  const { data, error, reload } = useQuery<Data>('/admin/v1/staff', { as: 'staff', liveOn: ['staff.updated'] });
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<StaffRow | null>(null);

  const request_ = useAction(async (role: string, permission: string, grant: boolean) => {
    await request('/admin/v1/permissions/changes', { as: 'staff', body: { role, permission, grant } });
    await reload();
  });
  const decide = useAction(async (id: string, d: 'approve' | 'reject') => {
    await request(`/admin/v1/permissions/changes/${id}/${d}`, { as: 'staff', body: {} });
    await reload();
  });

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Staff and roles</h1>
        {manage && (
          <button type="button" className="btn btn--primary" onClick={() => setInviting(true)}>
            Invite staff member
          </button>
        )}
      </div>
      <ErrorNote error={error ?? request_.error ?? decide.error} />

      <Card head="bar" title="Staff" labelledBy="people" className="mt-20">
        <div className="table-wrap">
          <table className="table table--dense" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">2FA</th>
                <th scope="col">Last active</th>
                <th scope="col">Status</th>
                <th scope="col" className="r">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data?.staff.map((s) => (
                <tr key={s.id}>
                  <td>
                    <span style={{ display: 'block', fontWeight: 600 }}>{s.status === 'INVITED' ? 'New invite' : s.name}</span>
                    <span className="cell-sub">{s.email}</span>
                  </td>
                  <td>{s.roleLabel}</td>
                  <td style={{ fontWeight: 500 }} className={s.twoFactor ? 'text-success' : 'text-warn'}>
                    {s.twoFactor ?? 'Not set up'}
                  </td>
                  <td style={{ color: 'var(--ink-2)' }}>{ago(s.lastActiveAt)}</td>
                  <td>
                    <Pill tone={STATUS[s.status][0]}>{STATUS[s.status][1]}</Pill>
                  </td>
                  <td className="r">
                    {manage && s.id !== me?.staff.id && (
                      <button type="button" className="link-btn" onClick={() => setEditing(s)}>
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

      {!!data?.pendingChanges.length && (
        <Card head="bar" title="Changes waiting for a second admin" labelledBy="pending-perm" className="mt-20">
          {data.pendingChanges.map((c) => (
            <div key={c.id} className="list-row" style={{ padding: '10px 16px' }}>
              <span className="list-row__main">
                <span className="list-row__title">
                  {c.grant ? 'Grant' : 'Remove'} “{c.permissionLabel}” {c.grant ? 'to' : 'from'} {c.roleLabel}
                </span>
                <span className="list-row__sub">Requested by {c.requestedBy}</span>
              </span>
              {manage && (
                <span style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn btn--danger-text btn--sm" disabled={decide.busy} onClick={() => void decide.run(c.id, 'reject')}>
                    Reject
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    disabled={decide.busy || c.requestedById === me?.staff.id}
                    title={c.requestedById === me?.staff.id ? 'Another admin must approve your change' : undefined}
                    onClick={() => void decide.run(c.id, 'approve')}
                  >
                    Approve
                  </button>
                </span>
              )}
            </div>
          ))}
        </Card>
      )}

      <Card head="bar" title="What each role can do" sub="Changes need a second admin to approve." labelledBy="perms" className="mt-20">
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th scope="col">Permission</th>
                {data?.roles.map((r) => (
                  <th key={r.id} scope="col" className="c">
                    {r.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.permissions.map((p) => (
                <tr key={p.id}>
                  <th scope="row" style={{ padding: '10px 16px', color: 'var(--ink)', fontSize: 14, fontWeight: 500 }}>
                    {p.label}
                  </th>
                  {data.roles.map((r) => {
                    const on = p.roles.includes(r.id);
                    const pending = data.pendingChanges.some((c) => c.role === r.id && c.permission === p.id);
                    return (
                      <td key={r.id} className="c" style={{ padding: '10px 8px' }}>
                        <input
                          type="checkbox"
                          className="checkbox"
                          checked={pending ? !on : on}
                          disabled={!manage || pending || request_.busy}
                          style={pending ? { outline: '2px dashed var(--low)', outlineOffset: 2 } : undefined}
                          aria-label={`${p.label} · ${r.label}${pending ? ' (waiting for approval)' : ''}`}
                          onChange={() => void request_.run(r.id, p.id, !on)}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {inviting && data && <InviteModal roles={data.roles} onClose={() => setInviting(false)} onSaved={reload} />}
      {editing && data && <EditModal row={editing} roles={data.roles} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}

function InviteModal({ roles, onClose, onSaved }: { roles: Data['roles']; onClose: () => void; onSaved: () => Promise<void> }) {
  const [f, setF] = useState({ name: '', email: '', role: 'SUPPORT' });
  const [token, setToken] = useState<string | null>(null);
  const save = useAction(async () => {
    const r = await request<{ inviteToken?: string }>('/admin/v1/staff', { as: 'staff', body: f });
    await onSaved();
    if (r.inviteToken) setToken(r.inviteToken);
    else onClose();
  });
  return (
    <Modal
      title="Invite staff member"
      onClose={onClose}
      actions={
        token ? (
          <button type="button" className="btn btn--primary btn--md" onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn--primary btn--md" disabled={save.busy || !f.email || f.name.length < 2} onClick={() => void save.run()}>
              Send invite
            </button>
          </>
        )
      }
    >
      {token ? (
        <p className="ok-note">
          Invite sent to {f.email}. In development the invite code is shown here too: <span className="mono">{token}</span>
          <br />
          They accept at <span className="mono">/admin/accept-invite</span>.
        </p>
      ) : (
        <div className="form-grid">
          <div>
            <label htmlFor="iv-n" className="field-label">Name</label>
            <input id="iv-n" className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="iv-e" className="field-label">Work email</label>
            <input id="iv-e" type="email" className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </div>
          <div>
            <label htmlFor="iv-r" className="field-label">Role</label>
            <select id="iv-r" className="select" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      <ErrorNote error={save.error} />
    </Modal>
  );
}

function EditModal({ row, roles, onClose, onSaved }: { row: StaffRow; roles: Data['roles']; onClose: () => void; onSaved: () => Promise<void> }) {
  const [role, setRole] = useState(row.role);
  const save = useAction(async (body: object) => {
    await request(`/admin/v1/staff/${row.id}`, { as: 'staff', method: 'PATCH', body });
    await onSaved();
    onClose();
  });
  const reset = useAction(async () => {
    await request(`/admin/v1/staff/${row.id}/reset-2fa`, { as: 'staff', body: {} });
    await onSaved();
    onClose();
  });
  return (
    <Modal
      title={`Edit ${row.name}`}
      onClose={onClose}
      actions={
        <>
          {row.status !== 'INVITED' && (
            <button
              type="button"
              className={`btn ${row.status === 'DISABLED' ? 'btn--secondary' : 'btn--danger-text'} btn--md`}
              style={{ marginRight: 'auto' }}
              disabled={save.busy}
              onClick={() => void save.run({ status: row.status === 'DISABLED' ? 'ACTIVE' : 'DISABLED' })}
            >
              {row.status === 'DISABLED' ? 'Re-enable' : 'Disable access'}
            </button>
          )}
          <button type="button" className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary btn--md" disabled={save.busy || role === row.role} onClick={() => void save.run({ role })}>
            Save role
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div>
          <label htmlFor="ed-r" className="field-label">Role</label>
          <select id="ed-r" className="select" value={role} onChange={(e) => setRole(e.target.value)}>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        {row.twoFactor && (
          <button type="button" className="btn btn--secondary btn--md" disabled={reset.busy} onClick={() => void reset.run()}>
            Reset 2FA (signs them out)
          </button>
        )}
      </div>
      <ErrorNote error={save.error ?? reset.error} />
    </Modal>
  );
}
