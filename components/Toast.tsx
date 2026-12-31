import React from 'react';

export type ToastVariant = 'info' | 'error';

export type ToastItem = {
  id: string;
  message: string;
  variant: ToastVariant;
};

interface ToastProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const Toast: React.FC<ToastProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      className="fixed top-4 right-4 z-[60] flex flex-col gap-2 w-[320px] max-w-[calc(100vw-2rem)] pointer-events-none"
      aria-live="polite"
      aria-relevant="additions text"
    >
      {toasts.map(t => (
        <div
          key={t.id}
          className={`pointer-events-auto rounded-lg border shadow-lg px-3 py-2 text-sm flex items-start gap-3 ${
            t.variant === 'error'
              ? 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950/90 dark:border-red-800 dark:text-red-200'
              : 'bg-slate-50 border-slate-200 text-slate-800 dark:bg-slate-800/95 dark:border-slate-700 dark:text-slate-100'
          }`}
          role={t.variant === 'error' ? 'alert' : 'status'}
          aria-live={t.variant === 'error' ? 'assertive' : 'polite'}
        >
          <div className="flex-1 leading-snug whitespace-pre-wrap">{t.message}</div>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="text-xs px-2 py-1 rounded hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="关闭提示"
          >
            关闭
          </button>
        </div>
      ))}
    </div>
  );
};

export default Toast;
