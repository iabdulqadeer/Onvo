import { useState } from 'react';
import { Link } from 'react-router-dom';
import { request } from '../../api/client';
import { ago } from '../../api/format';
import { useAction, useQuery } from '../../api/hooks';
import { useNow } from '../../api/useDebounced';
import { ErrorNote, Modal } from '../../components/states';
import { Card, ChoiceGroup, Pill } from '../../components/ui';
import { useStaff } from '../staffAuth';

interface BizProfile {
  id: string;
  name: string;
  businessName: string;
  registrationNumber: string;
  businessCountryName: string | null;
  businessType: string;
  website: string | null;
  status: 'PENDING_REVIEW' | 'ACTIVE' | 'REJECTED';
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
  user: { id: string; name: string; email: string; kycStatus: string };
}

type Filter = 'PENDING_REVIEW' | 'ACTIVE' | 'REJECTED' | 'all';
const TONE = { PENDING_REVIEW: 'warn', ACTIVE: 'success', REJECTED: 'danger' } as const;
const LABEL = { PENDING_REVIEW: 'In review', ACTIVE: 'Approved', REJECTED: 'Rejected' } as const;

export function BusinessPage() {
  const { can } = useStaff();
  const review = can('business.review');
  const now = useNow(10000);
  const [filter, setFilter] = useState<Filter>('PENDING_REVIEW');
  const { data, error, reload } = useQuery<{ profiles: BizProfile[]; pending: number }>(`/admin/v1/business-profiles?status=${filter}`, { as: 'staff', liveOn: ['business.updated'] });
  const [deciding, setDeciding] = useState<{ p: BizProfile; approve: boolean } | null>(null);

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">Business profiles</h1>
      </div>
      <p className="page-desc">Customers apply for a business profile with its own wallets and balances. Check the registration before approving; nothing moves until you do.</p>
      <ChoiceGroup
        label="Status"
        variant="chips"
        className="mt-20"
        value={filter}
        onChange={setFilter}
        choices={[
          { id: 'PENDING_REVIEW', label: 'In review' },
          { id: 'ACTIVE', label: 'Approved' },
          { id: 'REJECTED', label: 'Rejected' },
          { id: 'all', label: 'All' },
        ]}
      />
      <Card head="bar" title="Applications" labelledBy="biz" className="mt-20">
        <ErrorNote error={error} />
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 860 }}>
            <thead>
              <tr>
                <th scope="col">Business</th>
                <th scope="col">Owner</th>
                <th scope="col">Registration</th>
                <th scope="col">Applied</th>
                <th scope="col">Status</th>
                <th scope="col" className="r">
                  Decision
                </th>
              </tr>
            </thead>
            <tbody>
              {data?.profiles.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty">
                    Nothing here.
                  </td>
                </tr>
              )}
              {data?.profiles.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span style={{ display: 'block', fontWeight: 600 }}>{p.businessName}</span>
                    <span className="cell-sub">
                      {p.businessType}
                      {p.website ? ` · ${p.website}` : ''}
                    </span>
                  </td>
                  <td>
                    <Link to={`/admin/users/${p.user.id}`}>{p.user.name}</Link>
                    <span className="cell-sub" style={{ display: 'block' }}>
                      {p.user.email}
                    </span>
                  </td>
                  <td>
                    <span className="mono">{p.registrationNumber}</span>
                    <span className="cell-sub" style={{ display: 'block' }}>
                      {p.businessCountryName}
                    </span>
                  </td>
                  <td>{ago(p.createdAt, now)}</td>
                  <td>
                    <Pill tone={TONE[p.status]}>{LABEL[p.status]}</Pill>
                    {p.reviewNote && (
                      <span className="cell-sub" style={{ display: 'block' }}>
                        {p.reviewNote}
                      </span>
                    )}
                  </td>
                  <td className="r">
                    {review && p.status !== 'ACTIVE' && (
                      <button type="button" className="btn btn--secondary btn--sm" onClick={() => setDeciding({ p, approve: true })}>
                        Approve
                      </button>
                    )}{' '}
                    {review && p.status !== 'REJECTED' && (
                      <button type="button" className="btn btn--danger btn--sm" onClick={() => setDeciding({ p, approve: false })}>
                        Reject
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {deciding && <Decide {...deciding} onClose={() => setDeciding(null)} onDone={reload} />}
    </>
  );
}

function Decide({ p, approve, onClose, onDone }: { p: BizProfile; approve: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const [note, setNote] = useState('');
  const go = useAction(async () => {
    await request(`/admin/v1/business-profiles/${p.id}/${approve ? 'approve' : 'reject'}`, { as: 'staff', body: { note: note.trim() || undefined } });
    await onDone();
    onClose();
  });
  return (
    <Modal
      title={`${approve ? 'Approve' : 'Reject'} ${p.businessName}`}
      onClose={onClose}
      actions={
        <>
          <button className="btn btn--secondary btn--md" onClick={onClose}>
            Cancel
          </button>
          <button className={`btn btn--${approve ? 'primary' : 'danger'} btn--md`} disabled={go.busy || (!approve && note.trim().length < 3)} onClick={() => void go.run()}>
            {approve ? 'Approve' : 'Reject'}
          </button>
        </>
      }
    >
      <p>
        {approve
          ? `${p.user.name} can then use wallets, buys and swaps in this business profile.`
          : `${p.user.name} sees your reason. Their personal profile is not affected.`}
      </p>
      <label className="field-label">
        {approve ? 'Note (optional)' : 'Reason'}
        <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <ErrorNote error={go.error} />
    </Modal>
  );
}
