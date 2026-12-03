import { useRef, type ReactNode } from 'react';

export type Tone = 'success' | 'info' | 'neutral' | 'warn' | 'danger' | 'purple';

export function Pill({ tone, size, children }: { tone: Tone; size?: 'xs' | 'lg'; children: ReactNode }) {
  return <span className={`pill tone-${tone}${size ? ` pill--${size}` : ''}`}>{children}</span>;
}

export function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="switch" onClick={() => onChange(!on)}>
      <span className="switch__knob" />
    </button>
  );
}

export interface Choice<T extends string> {
  id: T;
  label: string;
}

/** Pressed-state button group: renders as a segmented control or as filter chips. */
export function ChoiceGroup<T extends string>({
  label,
  choices,
  value,
  onChange,
  variant,
  className,
}: {
  label: string;
  choices: Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  variant: 'segmented' | 'chips';
  className?: string;
}) {
  const btn = variant === 'segmented' ? 'segmented__btn' : 'chip';
  return (
    <div role="group" aria-label={label} className={`${variant === 'segmented' ? 'segmented' : 'chips'} ${className ?? ''}`}>
      {choices.map((c) => (
        <button key={c.id} type="button" className={btn} aria-pressed={c.id === value} onClick={() => onChange(c.id)}>
          {c.label}
        </button>
      ))}
    </div>
  );
}

/** Six single-digit boxes that advance focus as the user types. Paste fills all boxes. */
export function OtpInput({
  label,
  value,
  onChange,
  onComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');
  const set = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    onChange(clean);
    if (clean.length === 6) onComplete?.(clean);
  };
  return (
    <fieldset className="otp">
      <legend className="sr-only">{label}</legend>
      <div className="otp__grid">
        {digits.map((d, i) => (
          <input
            key={i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            className="otp__digit"
            inputMode="numeric"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            maxLength={1}
            aria-label={`Digit ${i + 1}`}
            value={d}
            autoFocus={i === Math.min(value.length, 5) && i === 0}
            onPaste={(e) => {
              e.preventDefault();
              set(e.clipboardData.getData('text'));
              refs.current[Math.min(5, e.clipboardData.getData('text').replace(/\D/g, '').length)]?.focus();
            }}
            onChange={(e) => {
              const ch = e.target.value.replace(/\D/g, '').slice(-1);
              const arr = digits.slice();
              arr[i] = ch;
              set(arr.join(''));
              if (ch && i < 5) refs.current[i + 1]?.focus();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' && !e.currentTarget.value && i > 0) refs.current[i - 1]?.focus();
            }}
          />
        ))}
      </div>
    </fieldset>
  );
}

export function Card({
  title,
  sub,
  head = 'inline',
  labelledBy,
  className,
  children,
}: {
  title?: ReactNode;
  sub?: ReactNode;
  /** `inline`: padded card with title inside; `bar`: title in a bordered header bar. */
  head?: 'inline' | 'bar';
  labelledBy?: string;
  className?: string;
  children: ReactNode;
}) {
  if (head === 'bar') {
    return (
      <section aria-labelledby={labelledBy} className={`card ${className ?? ''}`}>
        {title && (
          <div className="card__head">
            <h2 id={labelledBy} className="card__title">
              {title}
            </h2>
            {sub && <p className="card__sub">{sub}</p>}
          </div>
        )}
        {children}
      </section>
    );
  }
  return (
    <section aria-labelledby={labelledBy} className={`card card--pad ${className ?? ''}`}>
      {title && (
        <h2 id={labelledBy} className="card__title" style={{ marginBottom: sub ? 0 : 4 }}>
          {title}
        </h2>
      )}
      {sub && <p className="card__sub" style={{ marginBottom: 8 }}>{sub}</p>}
      {children}
    </section>
  );
}

export function KvRow({ k, v, vClass }: { k: ReactNode; v: ReactNode; vClass?: string }) {
  return (
    <div className="kv-row">
      <span>{k}</span>
      <span style={{ fontWeight: 600 }} className={vClass}>
        {v}
      </span>
    </div>
  );
}

export function Bar({ pct, low }: { pct: string; low?: boolean }) {
  return (
    <span className="bar">
      <span className={`bar__fill${low ? ' bar__fill--low' : ''}`} style={{ width: pct }} />
    </span>
  );
}
