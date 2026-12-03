import { Link, useLocation, useNavigate } from 'react-router-dom';
import { profileLabel, useProfiles } from './profiles';
import { useUser } from './userAuth';

export function SiteHeader() {
  const { me, signOut } = useUser();
  const { meta, current } = useProfiles();
  const navigate = useNavigate();
  const loc = useLocation();
  const sell = loc.pathname === '/' && new URLSearchParams(loc.search).get('mode') === 'sell';
  const cur = (on: boolean) => (on ? ('page' as const) : undefined);
  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link to="/" className="brand">
          [BRAND]
        </Link>
        <nav aria-label="Main" className="site-nav">
          <Link to="/" aria-current={cur(loc.pathname === '/' && !sell)}>
            Buy
          </Link>
          <Link to="/?mode=sell" aria-current={cur(sell)}>
            Sell
          </Link>
          <Link to="/wallet" aria-current={cur(loc.pathname.startsWith('/wallet') || loc.pathname.startsWith('/orders'))}>
            Wallet
          </Link>
          {me && meta?.crypto.features.swap && (
            <Link to="/swap" aria-current={cur(loc.pathname.startsWith('/swap'))}>
              Swap
            </Link>
          )}
          <a href="/#how">Help</a>
        </nav>
        <div className="site-header__actions">
          {me ? (
            <>
              <span className="site-header__signin site-header__name" style={{ fontWeight: 500 }}>
                {current?.type === 'BUSINESS' ? profileLabel(current) : me.name || me.email}
              </span>
              <button
                type="button"
                className="site-header__cta"
                style={{ border: 0, cursor: 'pointer', font: 'inherit', fontWeight: 600 }}
                onClick={async () => {
                  await signOut();
                  navigate('/');
                }}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link to="/signin" className="site-header__signin">
                Sign in
              </Link>
              <Link to="/signup" className="site-header__cta">
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container site-footer__inner">
        <span>[BRAND] is operated by [PARENT COMPANY], Zambia. [LICENCE DETAILS]</span>
        <span className="site-footer__links">
          <a href="#">Terms</a>
          <a href="#">Privacy</a>
          <a href="#">Supported countries</a>
        </span>
      </div>
    </footer>
  );
}
