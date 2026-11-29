import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
  exiting?: boolean;
}

type Listener = (item: ToastItem) => void;
const listeners = new Set<Listener>();
let nextId = 1;

function emit(kind: ToastKind, message: string) {
  const item: ToastItem = { id: nextId++, kind, message };
  listeners.forEach((fn) => fn(item));
}

export const toast = {
  success: (message: string) => emit('success', message),
  error: (message: string) => emit('error', message),
  info: (message: string) => emit('info', message),
};

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast: Listener = (item) => {
      setItems((prev) => [...prev.slice(-3), item]);
      setTimeout(() => {
        setItems((prev) => prev.map((t) => (t.id === item.id ? { ...t, exiting: true } : t)));
        setTimeout(() => {
          setItems((prev) => prev.filter((t) => t.id !== item.id));
        }, 220);
      }, 3200);
    };
    listeners.add(onToast);
    return () => {
      listeners.delete(onToast);
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-[9999] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none">
      {items.map((t) => {
        const Icon = t.kind === 'success' ? CheckCircle2 : t.kind === 'error' ? AlertCircle : Info;
        const iconCls =
          t.kind === 'success'
            ? 'text-[#16a34a]'
            : t.kind === 'error'
              ? 'text-[#dc2626]'
              : 'text-[var(--accent)]';
        return (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-card)] px-3.5 py-3 text-[13.5px] font-medium text-[var(--text-primary)] shadow-[0_12px_32px_rgba(0,0,0,0.12),0_2px_6px_rgba(0,0,0,0.06)] ${
              t.exiting ? 'toast-exit' : 'toast-enter'
            }`}
          >
            <Icon size={17} strokeWidth={2} className={`shrink-0 mt-0.5 ${iconCls}`} />
            <div className="flex-1 leading-snug">{t.message}</div>
            <button
              onClick={() => setItems((prev) => prev.filter((x) => x.id !== t.id))}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 transition-colors"
              aria-label="Đóng thông báo"
            >
              <X size={14} strokeWidth={1.8} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
