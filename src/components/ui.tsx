import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { CUSTOMER_STATUS_LABEL } from '../domain/types';
import type { CustomerStatusKey } from '../domain/types';

export type Tone = 'red' | 'yellow' | 'green' | 'blue' | 'gray' | 'purple' | 'orange' | 'slate' | 'dark-green' | 'dark-yellow' | 'dark-blue';

const TONE: Record<Tone, string> = {
  red: 'bg-[#dc2626] text-white ring-[#b91c1c] shadow-sm',
  yellow: 'bg-[#d97706] text-white ring-[#b45309] shadow-sm',
  green: 'bg-[#15803d] text-white ring-[#166534] shadow-sm',
  blue: 'bg-[#1d4ed8] text-white ring-[#1e40af] shadow-sm',
  gray: 'bg-[#e7ddd2] text-[#29201a] ring-[#c8b6a3] dark:bg-[#2c2c2e] dark:text-[#e5e5ea] dark:ring-white/15',
  purple: 'bg-[#7c3aed] text-white ring-[#6d28d9] shadow-sm',
  orange: 'bg-[#ea580c] text-white ring-[#c2410c] shadow-sm',
  slate: 'bg-[#e7ddd2] text-[#29201a] ring-[#c8b6a3] dark:bg-[#2c2c2e] dark:text-[#e5e5ea] dark:ring-white/15',
  'dark-green': 'bg-[#15803d] text-white ring-[#166534] shadow-sm',
  'dark-yellow': 'bg-[#ea580c] text-white ring-[#c2410c] shadow-sm',
  'dark-blue': 'bg-[#1d4ed8] text-white ring-[#1e40af] shadow-sm',
};

const DOT: Record<Tone, string> = {
  red: 'bg-white',
  yellow: 'bg-white',
  green: 'bg-white',
  blue: 'bg-white',
  gray: 'bg-[#574a40]',
  purple: 'bg-white',
  orange: 'bg-white',
  slate: 'bg-[#574a40]',
  'dark-green': 'bg-white',
  'dark-yellow': 'bg-white',
  'dark-blue': 'bg-white',
};

export function Badge({ tone = 'slate', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${TONE[tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${DOT[tone]}`} />
      {children}
    </span>
  );
}

export function CustomerStatusBadge({ status }: { status: CustomerStatusKey }) {
  const tone: Record<CustomerStatusKey, Tone> = {
    in_progress: 'blue',
    late: 'red',
    paused: 'gray',
    ticket_closed: 'slate',
    completed: 'green',
  };
  return <Badge tone={tone[status]}>{CUSTOMER_STATUS_LABEL[status]}</Badge>;
}

export function ProgressBar({ percent, tone }: { percent: number; tone?: 'indigo' | 'green' | 'red' }) {
  const pct = Math.min(100, Math.max(0, percent));
  let barColor = 'bg-[#86868b]';
  if (tone === 'red') {
    barColor = 'bg-[#ff3b30]';
  } else if (tone === 'green' || pct >= 100) {
    barColor = 'bg-[#34c759]';
  } else if (pct >= 76) {
    barColor = 'bg-[#0064e0]';
  } else if (pct >= 51) {
    barColor = 'bg-[#5856d6]';
  } else if (pct >= 26) {
    barColor = 'bg-[#ff9500]';
  }
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#dfd1c2] dark:bg-[#2c2c2e] ring-1 ring-inset ring-black/5">
      <div
        className={`h-full rounded-full transition-[width] duration-300 ease-out ${barColor}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1f1b16]/40 p-0 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        className={`card modal-enter flex max-h-[92vh] w-full flex-col overflow-hidden rounded-b-none sm:rounded-b-xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
          <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">{title}</h3>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Đóng">
            <X size={16} strokeWidth={1.5} />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-[var(--text-muted)]">{hint}</p>}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center text-sm text-[var(--text-muted)]">
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  tone = 'slate',
  hint,
}: {
  label: string;
  value: number | string;
  tone?: Tone;
  hint?: string;
}) {
  const color: Record<Tone, string> = {
    red: 'text-[#dc2626]',
    yellow: 'text-[#a16207]',
    green: 'text-[#15803d]',
    blue: 'text-[#0369a1]',
    gray: 'text-[var(--text-secondary)]',
    purple: 'text-[#6d28d9]',
    orange: 'text-[#d9531e]',
    slate: 'text-[var(--text-primary)]',
    'dark-green': 'text-[#15803d]',
    'dark-yellow': 'text-[#a16207]',
    'dark-blue': 'text-[#1d4ed8]',
  };
  return (
    <div className="card p-4">
      <div className="text-xs font-medium text-[var(--text-secondary)]">{label}</div>
      <div className={`mt-1.5 text-2xl font-medium tabular-nums ${color[tone]}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-[var(--text-muted)]">{hint}</div>}
    </div>
  );
}
