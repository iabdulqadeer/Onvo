import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { request, tokens, type Tokens } from '../../api/client';
import { useAction, useQuery } from '../../api/hooks';
import type { Me } from '../../api/types';
import { ErrorNote } from '../../components/states';
import { OtpInput } from '../../components/ui';
import { SiteHeader } from '../SiteHeader';
import { useUser } from '../userAuth';

/** Only same-site paths are allowed as a return target. */
const safeNext = (n: string | null) => (n && n.startsWith('/') && !n.startsWith('//') ? n : '/wallet');

function AuthShell({ title, lead, children, fine }: { title: string; lead?: ReactNode; children?: ReactNode; fine?: ReactNode }) {
  return (
    <div className="site">
      <SiteHeader />
      <div className="auth-screen" style={{ minHeight: 'auto' }}>
        <main className="auth-card">
          <h1 className="auth-card__title">{title}</h1>
          {lead && <p className="auth-card__lead">{lead}</p>}
          {children}
        </main>
        {fine && <p className="auth-screen__fine">{fine}</p>}
      </div>
    </div>
  );
}

const formStyle = { marginTop: 24, display: 'flex', flexDirection: 'column', gap: 16 } as const;
const submit = (fn: () => unknown) => (e: FormEvent) => {
  e.preventDefault();
  void fn();
};

export function SignInPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { me, reload } = useUser();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);

  const finish = async (t: Tokens) => {
    tokens.set('user', t);
    await reload();
    navigate(next, { replace: true });
  };
  const login = useAction(async () => {
    const r = await request<{ mfaRequired: boolean; mfaToken?: string } & Partial<Tokens>>('/v1/auth/login', { body: { email, password } });
    if (r.mfaRequired) setMfaToken(r.mfaToken!);
    else await finish(r as Tokens);
  });
  const verify = useAction(async (c: string) => {
    const r = await request<Tokens>('/v1/auth/login/2fa', { body: { mfaToken, ...(backup ? { backupCode: c } : { code: c }) } });
    await finish(r);
  });

  if (me && !mfaToken) return <Navigate to={next} replace />;

  if (mfaToken) {
    return (
      <AuthShell title="Two-factor check" lead={backup ? 'Enter one of the backup codes you saved when you turned on 2FA.' : 'Enter the 6-digit code from your authenticator app.'}>
        <form style={formStyle} onSubmit={submit(() => verify.run(code))}>
          {backup ? (
            <input className="input input--lg" aria-label="Backup code" value={code} onChange={(e) => setCode(e.target.value.trim())} autoFocus />
          ) : (
            <OtpInput label="Authenticator code" value={code} onChange={setCode} onComplete={(c) => void verify.run(c)} />
          )}
          <ErrorNote error={verify.error} />
          <button className="btn btn--primary btn--lg btn--block" disabled={verify.busy || code.length < 6}>
            {verify.busy ? 'Checking…' : 'Sign in'}
          </button>
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setBackup(!backup);
              setCode('');
            }}
          >
            {backup ? 'Use the authenticator app' : 'Use a backup code'}
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Sign in"
      lead={
        <>
          New here? <Link to={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link>
        </>
      }
    >
      <form style={formStyle} onSubmit={submit(login.run)}>
        <div>
          <label htmlFor="si-email" className="field-label">
            Email
          </label>
          <input id="si-email" className="input input--lg" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <label htmlFor="si-pass" className="field-label">
            Password
          </label>
          <input id="si-pass" className="input input--lg" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <ErrorNote error={login.error} />
        <button className="btn btn--primary btn--lg btn--block" disabled={login.busy}>
          {login.busy ? 'Signing in…' : 'Continue'}
        </button>
        <Link to="/forgot" style={{ textAlign: 'center', fontSize: 14 }}>
          Forgot your password?
        </Link>
      </form>
    </AuthShell>
  );
}

interface Meta {
  countries: { code: string; name: string }[];
  simulated: boolean;
}

export function SignUpPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { me, reload } = useUser();
  const meta = useQuery<Meta>('/v1/meta');
  const [form, setForm] = useState({ name: '', email: '', password: '', country: '', acceptTerms: false });
  const [devCode, setDevCode] = useState<string | undefined>();
  const [code, setCode] = useState('');
  const verifying = !!me && !me.emailVerified;

  const signup = useAction(async () => {
    const r = await request<Tokens & { devCode?: string }>('/v1/auth/signup', { body: form });
    setDevCode(r.devCode);
    tokens.set('user', r);
    await reload();
  });
  const verify = useAction(async (c: string) => {
    await request<{ user: Me }>('/v1/auth/verify-email', { as: 'user', body: { code: c } });
    await reload();
    navigate(next, { replace: true });
  });
  const resend = useAction(async () => {
    const r = await request<{ devCode?: string }>('/v1/auth/verify-email/resend', { as: 'user', method: 'POST' });
    setDevCode(r.devCode);
  });

  if (me?.emailVerified) return <Navigate to={next} replace />;

  if (verifying) {
    return (
      <AuthShell title="Check your email" lead={<>We sent a 6-digit code to {me.email}. It expires in 10 minutes.</>}>
        <form style={formStyle} onSubmit={submit(() => verify.run(code))}>
          <OtpInput label="Email code" value={code} onChange={setCode} onComplete={(c) => void verify.run(c)} />
          {devCode && (
            <p className="notice" style={{ margin: 0 }}>
              Demo mode: no email is sent. Your code is <strong className="mono">{devCode}</strong>
            </p>
          )}
          <ErrorNote error={verify.error ?? resend.error} />
          <button className="btn btn--primary btn--lg btn--block" disabled={verify.busy || code.length < 6}>
            {verify.busy ? 'Checking…' : 'Verify email'}
          </button>
          <button type="button" className="link-btn" disabled={resend.busy} onClick={() => void resend.run()}>
            Send a new code
          </button>
        </form>
      </AuthShell>
    );
  }

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <AuthShell
      title="Create your account"
      lead={
        <>
          Already have one? <Link to={`/signin?next=${encodeURIComponent(next)}`}>Sign in</Link>
        </>
      }
      fine="Partners verify your identity before your first card payment. We never hold your card details."
    >
      <form style={formStyle} onSubmit={submit(signup.run)}>
        <div>
          <label htmlFor="su-name" className="field-label">
            Full name
          </label>
          <input id="su-name" className="input input--lg" autoComplete="name" value={form.name} onChange={set('name')} />
        </div>
        <div>
          <label htmlFor="su-email" className="field-label">
            Email
          </label>
          <input id="su-email" className="input input--lg" type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
        </div>
        <div>
          <label htmlFor="su-pass" className="field-label">
            Password
          </label>
          <input id="su-pass" className="input input--lg" type="password" autoComplete="new-password" required value={form.password} onChange={set('password')} />
          <p className="cell-sub" style={{ marginTop: 6 }}>
            At least 12 characters, with a number and a symbol.
          </p>
        </div>
        <div>
          <label htmlFor="su-country" className="field-label">
            Country of residence
          </label>
          <select id="su-country" className="select input--lg" required value={form.country} onChange={set('country')} style={{ width: '100%' }}>
            <option value="">Select…</option>
            {meta.data?.countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14 }}>
          <input type="checkbox" className="checkbox" style={{ flexShrink: 0, marginTop: 1 }} checked={form.acceptTerms} onChange={(e) => setForm({ ...form, acceptTerms: e.target.checked })} />
          <span>I accept the Terms and the Privacy Policy.</span>
        </label>
        <ErrorNote error={signup.error} />
        <button className="btn btn--primary btn--lg btn--block" disabled={signup.busy}>
          {signup.busy ? 'Creating account…' : 'Create account'}
        </button>
      </form>
    </AuthShell>
  );
}

export function ForgotPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ devCode?: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const ask = useAction(async () => setSent(await request<{ devCode?: string }>('/v1/auth/forgot', { body: { email } })));
  const reset = useAction(async () => {
    await request('/v1/auth/reset', { body: { email, code, password } });
    setDone(true);
  });
  useEffect(() => {
    if (done) {
      const t = setTimeout(() => navigate('/signin'), 2500);
      return () => clearTimeout(t);
    }
  }, [done, navigate]);

  if (done) return <AuthShell title="Password changed" lead="Sign in with your new password. Sending from the wallet is paused for 24 hours to keep your account safe." />;

  if (sent) {
    return (
      <AuthShell title="Set a new password" lead={`If an account exists for ${email}, we sent it a 6-digit code.`}>
        <form style={formStyle} onSubmit={submit(reset.run)}>
          <OtpInput label="Reset code" value={code} onChange={setCode} />
          {sent.devCode && (
            <p className="notice" style={{ margin: 0 }}>
              Demo mode: your code is <strong className="mono">{sent.devCode}</strong>
            </p>
          )}
          <div>
            <label htmlFor="rp-pass" className="field-label">
              New password
            </label>
            <input id="rp-pass" className="input input--lg" type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <ErrorNote error={reset.error} />
          <button className="btn btn--primary btn--lg btn--block" disabled={reset.busy || code.length < 6}>
            Change password
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Reset your password" lead="We'll email you a code.">
      <form style={formStyle} onSubmit={submit(ask.run)}>
        <div>
          <label htmlFor="fp-email" className="field-label">
            Email
          </label>
          <input id="fp-email" className="input input--lg" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <ErrorNote error={ask.error} />
        <button className="btn btn--primary btn--lg btn--block" disabled={ask.busy}>
          Send code
        </button>
      </form>
    </AuthShell>
  );
}
