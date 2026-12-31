import { useState, useRef, useCallback, useEffect } from 'react';
import type { ToastItem, ToastVariant } from '../components/Toast';

export type { ToastItem, ToastVariant };

export const MAX_TOASTS = 4;
export const TOAST_DURATION_MS = 4500;

export interface UseToastsResult {
  toasts: ToastItem[];
  pushToast: (message: string, variant?: ToastVariant) => void;
  dismissToast: (id: string) => void;
}

export function useToasts(): UseToastsResult {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastTimersRef = useRef<Map<string, number>>(new Map());

  const dismissToast = useCallback((id: string) => {
    const timerId = toastTimersRef.current.get(id);
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      toastTimersRef.current.delete(id);
    }
    setToasts(current => current.filter(t => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, variant: ToastVariant = 'info') => {
      const id = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
      setToasts(current => {
        const next = [...current, { id, message, variant }];
        return next.length > MAX_TOASTS ? next.slice(next.length - MAX_TOASTS) : next;
      });
      const timerId = window.setTimeout(() => {
        dismissToast(id);
      }, TOAST_DURATION_MS);
      toastTimersRef.current.set(id, timerId);
    },
    [dismissToast]
  );

  // Clear timers for evicted toasts (e.g. when exceeding MAX_TOASTS)
  useEffect(() => {
    const activeIds = new Set(toasts.map(t => t.id));
    toastTimersRef.current.forEach((timerId, id) => {
      if (!activeIds.has(id)) {
        window.clearTimeout(timerId);
        toastTimersRef.current.delete(id);
      }
    });
  }, [toasts]);

  // Clear all pending toast timers on unmount
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      timers.forEach(timerId => window.clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  return { toasts, pushToast, dismissToast };
}
