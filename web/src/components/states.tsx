import { useEffect, type ReactNode } from 'react';
import { errorMessage } from '../api/client';
import { useFeedStatus } from '../api/hooks';
import type { Principal } from '../api/client';
import { Icon } from './Icon';

export function ErrorNote({ error, style }: { error: unknown; style?: React.CSSProperties }) {
  if (!error) return null;
  return (
    <p role="alert" className="error-note" style={style}>
      <Icon name="alertCircle" size={18} style={{ marginTop: 1, flexShrink: 0 }} />
      {errorMessage(error)}
    </p>
  );
}

export function Skel({ w }: { w?: number }) {
  return <span className="skeleton" style={w ? { width: w } : undefined} aria-hidden="true" />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function LiveBadge({ as }: { as?: Principal }) {
  const on = useFeedStatus(as);
  return (
    <span className={`live${on ? ' live--on' : ''}`} title={on ? 'Live updates on' : 'Reconnecting…'}>
      <span className="live__dot" />
      {on ? 'Live' : 'Reconnecting'}
    </span>
  );
}

export function Modal({ title, onClose, children, actions }: { title: string; onClose: () => void; children: ReactNode; actions: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="modal">
        <h2 className="modal__title">{title}</h2>
        {children}
        <div className="modal__actions">{actions}</div>
      </div>
    </div>
  );
}
