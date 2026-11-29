import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { CUSTOMER_STATUS_LABEL } from '../domain/types';
import type { CustomerStatusKey } from '../domain/types';

export type Tone = 'red' | 'yellow' | 'green' | 'blue' | 'gray' | 'purple' | 'orange' | 'slate' | 'dark-green' | 'dark-yellow' | 'dark-blue';

const TONE: Record<Tone, string> = {
  red: 'bg-[#fee2e2] text-[#b91c1c] ring-[#ef4444]/30 dark:bg-[#35151a] dark:text-[#fca5a5] dark:ring-[#ef4444]/35',
  yellow: 'bg-[#fef3c7] text-[#b45309] ring-[#f59e0b]/35 dark:bg-[#332710] dark:text-[#fcd34d] dark:ring-[#f59e0b]/35',
  green: 'bg-[#d1fae5] text-[#047857] ring-[#10b981]/35 dark:bg-[#0f2d22] dark:text-[#6ee7b7] dark:ring-[#10b981]/35',
  blue: 'bg-[#dbeafe] text-[#1d4ed8] ring-[#3b82f6]/35 dark:bg-[#132542] dark:text-[#93c5fd] dark:ring-[#3b82f6]/35',
  gray: 'bg-[#e2e8f0] text-[#334155] ring-[#64748b]/25 dark:bg-[#1e293b] dark:text-[#cbd5e1] dark:ring-[#64748b]/30',
  purple: 'bg-[#ede9fe] text-[#6d28d9] ring-[#8b5cf6]/35 dark:bg-[#23183b] dark:text-[#c4b5fd] dark:ring-[#8b5cf6]/35',
  orange: 'bg-[#ffedd5] text-[#c2410c] ring-[#f97316]/35 dark:bg-[#351b10] dark:text-[#fdba74] dark:ring-[#f97316]/35',
  slate: 'bg-[#e2e8f0] text-[#334155] ring-[#64748b]/25 dark:bg-[#1e293b] dark:text-[#cbd5e1] dark:ring-[#64748b]/30',
  'dark-green': 'bg-[#059669] text-white ring-[#047857] dark:bg-[#10b981] dark:text-[#042f2e] dark:ring-[#34d399]',
  'dark-yellow': 'bg-[#d97706] text-white ring-[#b45309] dark:bg-[#f59e0b] dark:text-[#291704] dark:ring-[#fbbf24]',
  'dark-blue': 'bg-[#2563eb] text-white ring-[#1d4ed8] dark:bg-[#3b82f6] dark:text-white dark:ring-[#60a5fa]',
};

const DOT: Record<Tone, string> = {
  red: 'bg-[#dc2626]',
  yellow: 'bg-[#d97706]',
  green: 'bg-[#059669]',
  blue: 'bg-[#2563eb]',
  gray: 'bg-[#64748b]',
  purple: 'bg-[#7c3aed]',
  orange: 'bg-[#f95716]',
  slate: 'bg-[#64748b]',
  'dark-green': 'bg-white',
  'dark-yellow': 'bg-white',
  'dark-blue': 'bg-white',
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
  let barColor = 'bg-[#64748b]';
  if (tone === 'red') {
    barColor = 'bg-[#dc2626]';
  } else if (tone === 'green' || pct >= 100) {
    barColor = 'bg-[#059669]';
  } else if (pct >= 76) {
    barColor = 'bg-[#2563eb]';
  } else if (pct >= 51) {
    barColor = 'bg-[#f95716]';
  } else if (pct >= 26) {
    barColor = 'bg-[#d97706]';
  }
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#e2e8f0] dark:bg-[#1e293b]">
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
