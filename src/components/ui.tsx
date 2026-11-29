import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { CUSTOMER_STATUS_LABEL } from '../domain/types';
import type { CustomerStatusKey } from '../domain/types';

export type Tone = 'red' | 'yellow' | 'green' | 'blue' | 'gray' | 'purple' | 'orange' | 'slate' | 'dark-green' | 'dark-yellow' | 'dark-blue';

const TONE: Record<Tone, string> = {
  red: 'bg-[#fef2f2] text-[#b91c1c] ring-[#dc2626]/20 dark:bg-[#2a1515] dark:text-[#fca5a5] dark:ring-[#ef4444]/25',
  yellow: 'bg-[#fefce8] text-[#a16207] ring-[#ca8a04]/20 dark:bg-[#292312] dark:text-[#fde047] dark:ring-[#eab308]/25',
  green: 'bg-[#f0fdf4] text-[#15803d] ring-[#16a34a]/20 dark:bg-[#13261a] dark:text-[#86efac] dark:ring-[#22c55e]/25',
  blue: 'bg-[#f0f9ff] text-[#0369a1] ring-[#0284c7]/20 dark:bg-[#12222d] dark:text-[#7dd3fc] dark:ring-[#0ea5e9]/25',
  gray: 'bg-[#efe9df] text-[#5e554a] ring-[#1f1b16]/10 dark:bg-[#262421] dark:text-[#aaa398] dark:ring-[#efe9de]/10',
  purple: 'bg-[#f5f3ff] text-[#6d28d9] ring-[#7c3aed]/20 dark:bg-[#211a30] dark:text-[#c4b5fd] dark:ring-[#8b5cf6]/25',
  orange: 'bg-[#fff7ed] text-[#c2410c] ring-[#d9531e]/25 dark:bg-[#2b1a12] dark:text-[#fdba74] dark:ring-[#f97316]/25',
  slate: 'bg-[#efe9df] text-[#5e554a] ring-[#1f1b16]/10 dark:bg-[#262421] dark:text-[#aaa398] dark:ring-[#efe9de]/10',
  'dark-green': 'bg-[#f0fdf4] text-[#15803d] ring-[#16a34a]/25 dark:bg-[#13261a] dark:text-[#86efac] dark:ring-[#22c55e]/25',
  'dark-yellow': 'bg-[#fefce8] text-[#a16207] ring-[#ca8a04]/25 dark:bg-[#292312] dark:text-[#fde047] dark:ring-[#eab308]/25',
  'dark-blue': 'bg-[#eff6ff] text-[#1d4ed8] ring-[#2563eb]/25 dark:bg-[#141f33] dark:text-[#93c5fd] dark:ring-[#3b82f6]/25',
};

const DOT: Record<Tone, string> = {
  red: 'bg-[#dc2626]',
  yellow: 'bg-[#ca8a04]',
  green: 'bg-[#16a34a]',
  blue: 'bg-[#0284c7]',
  gray: 'bg-[#7b7266]',
  purple: 'bg-[#7c3aed]',
  orange: 'bg-[#d9531e]',
  slate: 'bg-[#7b7266]',
  'dark-green': 'bg-[#16a34a]',
  'dark-yellow': 'bg-[#ca8a04]',
  'dark-blue': 'bg-[#2563eb]',
};

export function Badge({ tone = 'slate', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE[tone]}`}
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
  let barColor = 'bg-[#7b7266]';
  if (tone === 'red') {
    barColor = 'bg-[#dc2626]';
  } else if (tone === 'green' || pct >= 100) {
    barColor = 'bg-[#16a34a]';
  } else if (pct >= 76) {
    barColor = 'bg-[#2563eb]';
  } else if (pct >= 51) {
    barColor = 'bg-[#d9531e]';
  } else if (pct >= 26) {
    barColor = 'bg-[#ca8a04]';
  }
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[#efe9df] dark:bg-[#262421]">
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
        className={`card flex max-h-[92vh] w-full flex-col overflow-hidden rounded-b-none sm:rounded-b-xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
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
