import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, X, XCircle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info';

interface Toast {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  notify: (type: ToastType, message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

// The provider and its hook share the same context by design.
// eslint-disable-next-line react-refresh/only-export-components
export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast doit être utilisé dans un ToastProvider.');
  }
  return context;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timers = useRef(new Map<string, number>());

  const dismiss = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts(current => current.filter(toast => toast.id !== id));
  }, []);

  const notify = useCallback((type: ToastType, message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts(current => [...current, { id, type, message }]);
    const timer = window.setTimeout(() => {
      timers.current.delete(id);
      setToasts(current => current.filter(toast => toast.id !== id));
    }, 4000);
    timers.current.set(id, timer);
  }, []);

  useEffect(
    () => () => {
      timers.current.forEach(timer => window.clearTimeout(timer));
      timers.current.clear();
    },
    [],
  );
  const contextValue = useMemo(() => ({ notify }), [notify]);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}
      <div
        className="pointer-events-none fixed bottom-3 left-3 right-3 z-[120] flex flex-col gap-2 sm:bottom-5 sm:left-auto sm:right-5 sm:w-full sm:max-w-md"
        aria-live="polite"
        aria-relevant="additions"
      >
        {toasts.map(toast => {
          const Icon =
            toast.type === 'success'
              ? CheckCircle2
              : toast.type === 'error'
                ? XCircle
                : AlertCircle;
          const colors =
            toast.type === 'success'
              ? {
                  border: 'border-emerald-200',
                  icon: 'bg-emerald-50 text-emerald-600',
                }
              : toast.type === 'error'
                ? {
                    border: 'border-rose-200',
                    icon: 'bg-rose-50 text-rose-600',
                  }
                : {
                    border: 'border-sky-200',
                    icon: 'bg-sky-50 text-sky-600',
                  };

          return (
            <div
              key={toast.id}
              role={toast.type === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto flex items-start justify-between gap-3 rounded-xl border bg-white p-4 shadow-lg ${colors.border}`}
            >
              <div className="flex min-w-0 items-start gap-3">
                <div
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${colors.icon}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <p className="text-sm font-medium text-slate-700">{toast.message}</p>
              </div>
              <button
                type="button"
                onClick={() => dismiss(toast.id)}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Fermer la notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
