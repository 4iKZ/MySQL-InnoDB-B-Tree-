import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, AlertCircle } from 'lucide-react';

export interface DdlViewerProps {
  sql: string;
}

type CopyState = 'idle' | 'copied' | 'error';

const FEEDBACK_DURATION_MS = 2000;

const fallbackCopyText = (text: string): boolean => {
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);

  let ok = false;
  try {
    textarea.focus();
    textarea.select();
    ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
};

const DdlViewer: React.FC<DdlViewerProps> = ({ sql }) => {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const timerRef = useRef<number | null>(null);

  const clearFeedbackTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearFeedbackTimer();
    };
  }, [clearFeedbackTimer]);

  const scheduleReset = useCallback(() => {
    clearFeedbackTimer();
    timerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      timerRef.current = null;
    }, FEEDBACK_DURATION_MS);
  }, [clearFeedbackTimer]);

  const handleCopy = useCallback(async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(sql);
        setCopyState('copied');
        scheduleReset();
        return;
      }
    } catch {
      // Fall through to legacy execCommand copy fallback.
    }

    const copiedByFallback = fallbackCopyText(sql);
    setCopyState(copiedByFallback ? 'copied' : 'error');
    scheduleReset();
  }, [scheduleReset, sql]);

  return (
    <div className="w-full max-w-4xl mx-auto bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 overflow-hidden flex flex-col max-h-full transition-colors">
      <div className="bg-slate-800 dark:bg-slate-950 px-4 py-2.5 border-b border-slate-700 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-3 h-3 rounded-full bg-red-500/90" />
            <span className="w-3 h-3 rounded-full bg-amber-400/90" />
            <span className="w-3 h-3 rounded-full bg-emerald-500/90" />
          </div>
          <span className="text-xs font-mono text-slate-300 dark:text-slate-400 truncate">schema.sql</span>
        </div>

        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={copyState === 'copied' ? '已复制 SQL' : '一键复制 SQL'}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors shrink-0 ${
            copyState === 'copied'
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              : copyState === 'error'
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                : 'bg-slate-700/80 hover:bg-slate-700 text-slate-200 border-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700'
          }`}
        >
          {copyState === 'copied' ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>已复制</span>
            </>
          ) : copyState === 'error' ? (
            <>
              <AlertCircle className="w-3.5 h-3.5" />
              <span>复制失败</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>一键复制 SQL</span>
            </>
          )}
        </button>
      </div>

      <div className="p-5 sm:p-6 bg-[#1e1e1e] dark:bg-[#0d1117] text-slate-200 font-mono text-sm leading-relaxed overflow-auto">
        <pre className="m-0 whitespace-pre">
          <code>{sql}</code>
        </pre>
      </div>
    </div>
  );
};

export default React.memo(DdlViewer);
