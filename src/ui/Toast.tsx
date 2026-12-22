import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from './cn';
import { Icon } from './Icon';

type Tone = 'success' | 'error' | 'info';
interface ToastItem { id: number; tone: Tone; title: string; body?: string }

const ToastContext = createContext<(toast: Omit<ToastItem, 'id'>) => void>(() => undefined);

export function useToast() {
  return useContext(ToastContext);
}

/** Polite live region for confirmations. Toasts repeat information that also stays visible in the page. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const push = useCallback((toast: Omit<ToastItem, 'id'>) => {
    const id = nextId.current++;
    setItems((list) => [...list.slice(-2), { ...toast, id }]);
    window.setTimeout(() => dismiss(id), 7000);
  }, [dismiss]);
  const value = useMemo(() => push, [push]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div role="status" aria-live="polite" className="toast-offset pointer-events-none fixed inset-x-4 z-50 lg:bottom-4 flex flex-col items-end gap-2 md:inset-x-auto md:right-6">
        {items.map((toast) => (
          <div key={toast.id} className={cn('pointer-events-auto flex w-full max-w-sm animate-enter items-start gap-3 rounded-[var(--radius-panel)] border bg-raised px-4 py-3 shadow-[var(--shadow-raised)]', toast.tone === 'error' ? 'border-negative' : toast.tone === 'success' ? 'border-positive' : 'border-rule')}>
            <Icon name={toast.tone === 'error' ? 'alert' : toast.tone === 'success' ? 'check' : 'info'} className={cn('mt-0.5 shrink-0', toast.tone === 'error' ? 'text-negative' : toast.tone === 'success' ? 'text-positive' : 'text-primary')} />
            <div className="flex-1 text-sm">
              <p className="font-medium text-ink">{toast.title}</p>
              {toast.body ? <p className="text-muted">{toast.body}</p> : null}
            </div>
            <button type="button" onClick={() => dismiss(toast.id)} className="rounded p-1 text-muted hover:text-ink" aria-label="Dismiss notification">
              <Icon name="close" size={16} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
