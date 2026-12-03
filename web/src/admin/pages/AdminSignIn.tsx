import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../../components/Icon';
import { OtpInput } from '../../components/ui';

const STAFF_EMAIL = 'lena@[company].com';

export function AdminLoginPage() {
  const navigate = useNavigate();
  return (
    <div className="auth-screen">
      <main className="auth-card">
        <p className="auth-card__brand">
          [BRAND] <span className="auth-card__badge">Admin</span>
        </p>
        <h1 className="auth-card__title" style={{ marginTop: 28 }}>
          Staff sign in
        </h1>
        <p className="auth-card__lead">Use your work email. Accounts are created by an admin.</p>

        <form
          style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 16 }}
          onSubmit={(e) => {
            e.preventDefault();
            navigate('/admin/2fa');
          }}
        >
          <div>
            <label htmlFor="al-email" className="field-label">
              Work email
            </label>
            <input id="al-email" className="input input--lg" type="email" autoComplete="username" defaultValue={STAFF_EMAIL} />
          </div>
          <div>
            <label htmlFor="al-pass" className="field-label">
              Password
            </label>
            <input id="al-pass" className="input input--lg" type="password" autoComplete="current-password" />
          </div>
          <button type="submit" className="btn btn--primary btn--lg btn--block" style={{ marginTop: 8 }}>
            Continue
          </button>
        </form>
        <p style={{ marginTop: 16, fontSize: 13 }} className="muted">
          Forgot your password? Ask an admin to reset it.
        </p>
      </main>
      <p className="auth-screen__fine">
        Access is limited to approved networks. Every sign-in and action is recorded in the audit log.
      </p>
    </div>
  );
}

export function AdminTwoFactorPage() {
  const navigate = useNavigate();
  return (
    <div className="auth-screen">
      <main className="auth-card">
        <Link to="/admin/login" className="back-link">
          <Icon name="chevronLeft" size={16} strokeWidth={2.4} />
          {STAFF_EMAIL}
        </Link>
        <h1 className="auth-card__title" style={{ marginTop: 20 }}>
          Two-factor check
        </h1>
        <p className="auth-card__lead">Required for every staff sign-in. Enter the code from your authenticator app.</p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigate('/admin');
          }}
        >
          <OtpInput label="2FA code" />
          <button type="submit" className="btn btn--primary btn--lg btn--block" style={{ marginTop: 24 }}>
            Sign in
          </button>
        </form>
        <button type="button" className="btn btn--secondary btn--lg btn--block" style={{ marginTop: 10, minHeight: 46 }}>
          <Icon name="key" size={18} />
          Use a security key
        </button>
      </main>
      <p className="auth-screen__fine">Sessions end after 30 minutes without activity.</p>
    </div>
  );
}
