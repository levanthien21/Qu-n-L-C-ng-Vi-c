import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { CUSTOMER_STATUS_LABEL } from '../domain/types';
import type { CustomerStatusKey } from '../domain/types';

export type Tone = 'red' | 'yellow' | 'green' | 'blue' | 'gray' | 'purple' | 'orange' | 'slate' | 'dark-green' | 'dark-yellow' | 'dark-blue';

const TONE: Record<Tone, string> = {
  red: 'bg-[#ff3b30]/10 text-[#d70015] ring-[#ff3b30]/20 dark:bg-[#ff453a]/20 dark:text-[#ff6961] dark:ring-[#ff453a]/30',
  yellow: 'bg-[#ff9500]/15 text-[#b25000] ring-[#ff9500]/25 dark:bg-[#ff9f0a]/20 dark:text-[#ffb340] dark:ring-[#ff9f0a]/30',
  green: 'bg-[#34c759]/15 text-[#1c7d36] ring-[#34c759]/25 dark:bg-[#30d158]/20 dark:text-[#30d158] dark:ring-[#30d158]/30',
  blue: 'bg-[#0064e0]/10 text-[#0064e0] ring-[#0064e0]/20 dark:bg-[#0a84ff]/20 dark:text-[#409cff] dark:ring-[#0a84ff]/30',
  gray: 'bg-[#f0f2f5] text-[#424245] ring-black/10 dark:bg-[#2c2c2e] dark:text-[#d1d1d6] dark:ring-white/10',
  purple: 'bg-[#af52de]/10 text-[#8944ab] ring-[#af52de]/25 dark:bg-[#bf5af2]/20 dark:text-[#da8fff] dark:ring-[#bf5af2]/30',
  orange: 'bg-[#ff9500]/15 text-[#c93400] ring-[#ff9500]/25 dark:bg-[#ff9f0a]/20 dark:text-[#ffb340] dark:ring-[#ff9f0a]/30',
  slate: 'bg-[#f0f2f5] text-[#424245] ring-black/10 dark:bg-[#2c2c2e] dark:text-[#d1d1d6] dark:ring-white/10',
  'dark-green': 'bg-[#34c759] text-white ring-[#28a745] dark:bg-[#30d158] dark:text-[#042f13] dark:ring-[#30d158]',
  'dark-yellow': 'bg-[#ff9500] text-white ring-[#e08200] dark:bg-[#ff9f0a] dark:text-[#291700] dark:ring-[#ff9f0a]',
  'dark-blue': 'bg-[#0064e0] text-white ring-[#0052b8] dark:bg-[#0a84ff] dark:text-white dark:ring-[#0a84ff]',
};

const DOT: Record<Tone, string> = {
  red: 'bg-[#ff3b30]',
  yellow: 'bg-[#ff9500]',
  green: 'bg-[#34c759]',
  blue: 'bg-[#0064e0]',
  gray: 'bg-[#86868b]',
  purple: 'bg-[#af52de]',
  orange: 'bg-[#ff9500]',
  slate: 'bg-[#86868b]',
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
    <div className="h-2 w-full overflow-hidden rounded-full bg-[#e5e5ea] dark:bg-[#2c2c2e]">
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
