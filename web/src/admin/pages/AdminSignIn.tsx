import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { request, tokens, type Tokens } from '../../api/client';
import { useAction } from '../../api/hooks';
import { Icon } from '../../components/Icon';
import { ErrorNote } from '../../components/states';
import { OtpInput } from '../../components/ui';
import { useStaff } from '../staffAuth';
import { BRAND } from '../../brand';

interface Pending {
  mfaToken: string;
  email: string;
  setup?: { secret: string; otpauthUrl: string };
}

const PENDING = 'onvo.staff.pending';
const readPending = (): Pending | null => {
  try {
    return JSON.parse(sessionStorage.getItem(PENDING) ?? 'null');
  } catch {
    return null;
  }
};

export function AdminLoginPage() {
  const navigate = useNavigate();
  const { me } = useStaff();
  const [email, setEmail] = useState(readPending()?.email ?? '');
  const [password, setPassword] = useState('');
  const login = useAction(async () => {
    const r = await request<Pending>('/admin/v1/auth/login', { body: { email, password } });
    sessionStorage.setItem(PENDING, JSON.stringify(r));
    navigate('/admin/2fa');
  });
  if (me) return <Navigate to="/admin" replace />;

  return (
    <div className="auth-screen">
      <main className="auth-card">
        <p className="auth-card__brand">
          {BRAND} <span className="auth-card__badge">Admin</span>
        </p>
        <h1 className="auth-card__title" style={{ marginTop: 28 }}>
          Staff sign in
        </h1>
        <p className="auth-card__lead">Use your work email. Accounts are created by an admin.</p>
        <form
          style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 16 }}
          onSubmit={(e) => {
            e.preventDefault();
            void login.run();
          }}
        >
          <div>
            <label htmlFor="al-email" className="field-label">
              Work email
            </label>
            <input id="al-email" className="input input--lg" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label htmlFor="al-pass" className="field-label">
              Password
            </label>
            <input id="al-pass" className="input input--lg" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <ErrorNote error={login.error} style={{ marginTop: 0 }} />
          <button type="submit" className="btn btn--primary btn--lg btn--block" style={{ marginTop: 8 }} disabled={login.busy}>
            {login.busy ? 'Checking…' : 'Continue'}
          </button>
        </form>
        <p style={{ marginTop: 16, fontSize: 13 }} className="muted">
          Forgot your password? Ask an admin to reset it.
        </p>
      </main>
      <p className="auth-screen__fine">Access is limited to approved networks. Every sign-in and action is recorded in the audit log.</p>
    </div>
  );
}

export function AdminTwoFactorPage() {
  const navigate = useNavigate();
  const { reload } = useStaff();
  const [pending] = useState(readPending);
  const [code, setCode] = useState('');
  const verify = useAction(async (c: string) => {
    const t = await request<Tokens>('/admin/v1/auth/2fa', { body: { mfaToken: pending!.mfaToken, code: c, setupSecret: pending!.setup?.secret } });
    sessionStorage.removeItem(PENDING);
    tokens.set('staff', t);
    await reload();
    navigate('/admin', { replace: true });
  });
  if (!pending) return <Navigate to="/admin/login" replace />;

  return (
    <div className="auth-screen">
      <main className="auth-card">
        <Link to="/admin/login" className="back-link">
          <Icon name="chevronLeft" size={16} strokeWidth={2.4} />
          {pending.email}
        </Link>
        <h1 className="auth-card__title" style={{ marginTop: 20 }}>
          {pending.setup ? 'Set up two-factor' : 'Two-factor check'}
        </h1>
        {pending.setup ? (
          <>
            <p className="auth-card__lead">Add this account to your authenticator app, then enter the 6-digit code it shows.</p>
            <p className="field-label" style={{ marginTop: 16 }}>
              Setup key
            </p>
            <p className="mono" style={{ wordBreak: 'break-all', background: 'var(--bg)', borderRadius: 10, padding: '10px 12px', fontSize: 14 }}>
              {pending.setup.secret}
            </p>
            <a href={pending.setup.otpauthUrl} style={{ display: 'inline-block', marginTop: 6, fontSize: 13, fontWeight: 600 }}>
              Open in authenticator app
            </a>
          </>
        ) : (
          <p className="auth-card__lead">Required for every staff sign-in. Enter the code from your authenticator app.</p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify.run(code);
          }}
        >
          <OtpInput label="2FA code" value={code} onChange={setCode} onComplete={(c) => void verify.run(c)} />
          <ErrorNote error={verify.error} />
          <button type="submit" className="btn btn--primary btn--lg btn--block" style={{ marginTop: 24 }} disabled={verify.busy || code.length < 6}>
            {verify.busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <button type="button" className="btn btn--secondary btn--lg btn--block" style={{ marginTop: 10, minHeight: 46 }} disabled title="Security keys are not enabled for this account">
          <Icon name="key" size={18} />
          Use a security key
        </button>
      </main>
      <p className="auth-screen__fine">Sessions end after 30 minutes without activity.</p>
    </div>
  );
}
