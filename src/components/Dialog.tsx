import { useEffect, useRef, type ReactNode } from 'react';

interface Props {
  title: string;
  children?: ReactNode;
  onCancel: () => void;
  actions: ReactNode;
}

/** Modal dialog. The first button marked data-default receives focus, so Enter picks the safe option. */
export function Dialog({ title, children, onCancel, actions }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  // Focus the safe option once, when the dialog opens. (Running this on every render pulled the
  // focus out of a text field after each typed letter.)
  useEffect(() => {
    const el = ref.current;
    const def = el?.querySelector<HTMLElement>('[data-default]') ?? el?.querySelector<HTMLElement>('button, input');
    def?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancel.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div ref={ref} className="w-full max-w-md rounded-2xl border border-white/15 bg-night-2 p-6 shadow-2xl">
        <h2 className="text-xl font-semibold text-ink">{title}</h2>
        {children && <div className="mt-3 text-ink-soft">{children}</div>}
        <div className="mt-6 flex justify-end gap-3">{actions}</div>
      </div>
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  type = 'button',
  disabled,
  ...rest
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  type?: 'button' | 'submit';
  disabled?: boolean;
  'data-default'?: boolean;
  'data-testid'?: string;
}) {
  const styles = {
    primary: 'bg-[#ffd27a] text-[#1a1404] hover:bg-[#ffdc94]',
    secondary: 'bg-white/10 text-ink hover:bg-white/15 border border-white/15',
    danger: 'bg-[#e86a5c] text-white hover:bg-[#ef7c6f]',
    ghost: 'text-ink-soft hover:text-ink',
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`focus-ring rounded-xl px-4 py-2.5 font-semibold transition disabled:opacity-50 ${styles}`}
      {...rest}
    >
      {children}
    </button>
  );
}
