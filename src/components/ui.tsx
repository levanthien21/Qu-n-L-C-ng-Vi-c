import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { CUSTOMER_STATUS_LABEL } from '../domain/types';
import type { CustomerStatusKey } from '../domain/types';

export type Tone = 'red' | 'yellow' | 'green' | 'blue' | 'gray' | 'purple' | 'orange' | 'slate' | 'dark-green' | 'dark-yellow' | 'dark-blue';

const TONE: Record<Tone, string> = {
  red: 'bg-red-100 text-red-800 ring-red-300 dark:bg-red-950/70 dark:text-red-200 dark:ring-red-800',
  yellow: 'bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-950/70 dark:text-amber-200 dark:ring-amber-800',
  green: 'bg-emerald-100 text-emerald-800 ring-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-200 dark:ring-emerald-800',
  blue: 'bg-sky-100 text-sky-800 ring-sky-300 dark:bg-sky-950/70 dark:text-sky-200 dark:ring-sky-800',
  gray: 'bg-slate-200 text-slate-800 ring-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-600',
  purple: 'bg-violet-100 text-violet-800 ring-violet-300 dark:bg-violet-950/70 dark:text-violet-200 dark:ring-violet-800',
  orange: 'bg-orange-100 text-orange-800 ring-orange-300 dark:bg-orange-950/70 dark:text-orange-200 dark:ring-orange-800',
  slate: 'bg-slate-200/80 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600',
  'dark-green': 'bg-emerald-600 text-white ring-emerald-700 dark:bg-emerald-700 dark:text-white dark:ring-emerald-500',
  'dark-yellow': 'bg-amber-500 text-white ring-amber-600 dark:bg-amber-600 dark:text-white dark:ring-amber-400',
  'dark-blue': 'bg-blue-600 text-white ring-blue-700 dark:bg-blue-700 dark:text-white dark:ring-blue-500',
};

export function Badge({ tone = 'slate', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ring-inset ${TONE[tone]}`}
    >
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
  let color = 'bg-gradient-to-r from-slate-400 to-slate-500';
  if (tone === 'red') {
    color = 'bg-gradient-to-r from-red-500 to-rose-600';
  } else if (tone === 'green' || pct >= 100) {
    color = 'bg-gradient-to-r from-emerald-500 to-teal-600';
  } else if (pct >= 76) {
    color = 'bg-gradient-to-r from-indigo-500 to-blue-600';
  } else if (pct >= 51) {
    color = 'bg-gradient-to-r from-orange-500 to-orange-600';
  } else if (pct >= 26) {
    color = 'bg-gradient-to-r from-amber-400 to-amber-500';
  }
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
      <div className={`relative h-full overflow-hidden rounded-full transition-all duration-700 ease-out ${color}`} style={{ width: `${pct}%` }}>
        <span className="shimmer-bar absolute inset-0" />
      </div>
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        className={`card flex max-h-[92vh] w-full flex-col overflow-hidden rounded-b-none sm:rounded-b-xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <h3 className="text-base font-semibold">{title}</h3>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Đóng">
            <X size={16} />
          </button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <div>
      <label className="label">{label}</label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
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
    red: 'text-red-600 dark:text-red-400',
    yellow: 'text-amber-600 dark:text-amber-400',
    green: 'text-emerald-600 dark:text-emerald-400',
    blue: 'text-sky-600 dark:text-sky-400',
    gray: 'text-slate-600 dark:text-slate-300',
    purple: 'text-violet-600 dark:text-violet-400',
    orange: 'text-orange-600 dark:text-orange-400',
    slate: 'text-slate-800 dark:text-slate-100',
    'dark-green': 'text-green-700 dark:text-green-400',
    'dark-yellow': 'text-amber-700 dark:text-amber-400',
    'dark-blue': 'text-blue-700 dark:text-blue-400',
  };
  return (
    <div className="card p-3 sm:p-4">
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className={`mt-1 text-2xl font-bold sm:text-3xl ${color[tone]}`}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-slate-500">{hint}</div>}
    </div>
  );
}
