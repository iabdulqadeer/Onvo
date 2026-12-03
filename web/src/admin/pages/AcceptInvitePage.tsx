import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { request } from '../../api/client';
import { useAction } from '../../api/hooks';
import { ErrorNote } from '../../components/states';
import { BRAND } from '../../brand';

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('token') ?? '');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const accept = useAction(async () => setDone((await request<{ email: string }>('/admin/v1/auth/accept-invite', { body: { token, password } })).email));

  return (
    <div className="auth-screen">
      <main className="auth-card">
        <p className="auth-card__brand">
          {BRAND} <span className="auth-card__badge">Admin</span>
        </p>
        <h1 className="auth-card__title" style={{ marginTop: 28 }}>
          {done ? 'You are in' : 'Join the team'}
        </h1>
        {done ? (
          <>
            <p className="auth-card__lead">Sign in as {done}. You'll set up an authenticator app on first sign-in.</p>
            <Link to="/admin/login" className="btn btn--primary btn--lg btn--block" style={{ marginTop: 24 }}>
              Go to sign in
            </Link>
          </>
        ) : (
          <form
            style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 16 }}
            onSubmit={(e) => {
              e.preventDefault();
              void accept.run();
            }}
          >
            <p className="auth-card__lead" style={{ margin: 0 }}>
              Set a password to accept your invite.
            </p>
            {!params.get('token') && (
              <div>
                <label htmlFor="ai-token" className="field-label">
                  Invite code
                </label>
                <input id="ai-token" className="input input--lg" required value={token} onChange={(e) => setToken(e.target.value.trim())} />
              </div>
            )}
            <div>
              <label htmlFor="ai-pass" className="field-label">
                Password
              </label>
              <input id="ai-pass" className="input input--lg" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              <p className="cell-sub" style={{ marginTop: 6 }}>
                At least 12 characters, with a number and a symbol.
              </p>
            </div>
            <ErrorNote error={accept.error} />
            <button className="btn btn--primary btn--lg btn--block" disabled={accept.busy}>
              Accept invite
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
