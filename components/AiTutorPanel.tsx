import React, { useState, useRef, useEffect, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Bot,
  X,
  Sparkles,
  Square,
  Copy,
  Check,
  AlertCircle,
  Settings,
  Trash2,
  MousePointerClick,
} from 'lucide-react';

export interface AiTutorPanelProps {
  isOpen: boolean;
  onClose: () => void;
  viewMode: 'clustered' | 'secondary' | 'ddl';
  aiResponse: string;
  isThinking: boolean;
  isStreaming: boolean;
  isConfigMissing: boolean;
  endpointLabel?: string;
  modelLabel?: string;
  onAskAI: () => void;
  onQuickAsk?: (targetView: 'clustered' | 'secondary' | 'ddl') => void;
  onStop: () => void;
  onOpenSettings: () => void;
  onClear?: () => void;
}

type CopyState = 'idle' | 'copied' | 'error';

const QUICK_PROMPTS: Array<{
  label: string;
  targetView: 'clustered' | 'secondary' | 'ddl';
}> = [
  { label: '解释聚簇 vs 二级索引', targetView: 'clustered' },
  { label: '什么是回表查询', targetView: 'secondary' },
  { label: '解释建表与索引 SQL', targetView: 'ddl' },
];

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

const AiTutorPanel: React.FC<AiTutorPanelProps> = ({
  isOpen,
  onClose,
  viewMode,
  aiResponse,
  isThinking,
  isStreaming,
  isConfigMissing,
  endpointLabel,
  modelLabel,
  onAskAI,
  onQuickAsk,
  onStop,
  onOpenSettings,
  onClear,
}) => {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const scheduleReset = useCallback(() => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState('idle');
      copyTimerRef.current = null;
    }, 2000);
  }, []);

  const handleCopy = useCallback(async () => {
    if (!aiResponse) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(aiResponse);
        setCopyState('copied');
        scheduleReset();
        return;
      }
    } catch {
      // Fallback below
    }
    const ok = fallbackCopyText(aiResponse);
    setCopyState(ok ? 'copied' : 'error');
    scheduleReset();
  }, [aiResponse, scheduleReset]);

  const busy = isThinking || isStreaming;

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-[1px] z-30 lg:hidden"
          aria-hidden="true"
          onClick={onClose}
        />
      )}

      {/* Drawer Panel */}
      <aside
        aria-label="AI 助教面板"
        aria-hidden={!isOpen}
        className={`fixed inset-y-0 right-0 z-40 w-[min(92vw,380px)] lg:static lg:z-auto lg:h-full bg-white dark:bg-slate-900 border-gray-200 dark:border-slate-700 shadow-2xl lg:shadow-none flex flex-col shrink-0 transition-all duration-300 ease-in-out ${
          isOpen
            ? 'translate-x-0 lg:w-[380px] border-l opacity-100'
            : 'translate-x-full lg:translate-x-0 lg:w-0 border-l-0 opacity-0 pointer-events-none overflow-hidden'
        }`}
      >
        {isOpen && (
          <div className="w-[min(92vw,380px)] lg:w-[380px] h-full flex flex-col min-h-0">
            {/* Drawer Header */}
            <div className="px-4 py-3 bg-gradient-to-br from-indigo-600 to-violet-600 dark:from-indigo-700 dark:to-violet-800 text-white flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 bg-white/15 rounded-lg backdrop-blur-sm shrink-0">
                  <Bot className="w-5 h-5 text-indigo-50" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-bold text-sm leading-tight">AI 助教</h2>
                  <p className="text-[11px] text-indigo-100/90 truncate">
                    {endpointLabel || modelLabel
                      ? `${modelLabel || '未配置模型'} · ${endpointLabel || 'OpenAI Compatible'}`
                      : viewMode === 'clustered'
                        ? '解释主键 B+ 树结构'
                        : viewMode === 'secondary'
                          ? '解释辅助索引与回表'
                          : '解释 SQL 语句含义'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {onClear && aiResponse && !busy && (
                  <button
                    type="button"
                    onClick={onClear}
                    aria-label="清空对话"
                    title="清空对话"
                    className="p-1.5 rounded-lg hover:bg-white/15 text-indigo-100 hover:text-white transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭 AI 助教"
                  title="关闭 AI 助教"
                  className="p-1.5 rounded-lg hover:bg-white/15 text-indigo-100 hover:text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Action Controls */}
            <div className="p-3 border-b border-gray-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 flex flex-col gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onAskAI}
                  disabled={isThinking}
                  className="flex-1 py-2 px-3 bg-indigo-600 dark:bg-indigo-500 hover:bg-indigo-700 dark:hover:bg-indigo-600 disabled:opacity-60 disabled:cursor-not-allowed text-white rounded-lg text-xs font-medium transition-colors flex items-center justify-center gap-1.5"
                >
                  {busy ? (
                    <span className="w-3.5 h-3.5 border-2 border-white/50 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  <span>{busy ? '正在生成...' : '开始分析'}</span>
                </button>

                {busy && (
                  <button
                    type="button"
                    onClick={onStop}
                    className="py-2 px-3 bg-rose-50 dark:bg-rose-950/60 hover:bg-rose-100 dark:hover:bg-rose-900/70 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-800 rounded-lg text-xs font-medium flex items-center gap-1 transition-colors"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>停止生成</span>
                  </button>
                )}
              </div>

              {/* Quick Prompts */}
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map(item => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={isThinking}
                    onClick={() => {
                      if (onQuickAsk) {
                        onQuickAsk(item.targetView);
                      } else {
                        onAskAI();
                      }
                    }}
                    className="text-[11px] px-2 py-1 rounded-md border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-600 dark:text-slate-300 hover:border-indigo-300 dark:hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-300 disabled:opacity-50 transition-colors"
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {isConfigMissing && (
                <div className="flex items-center justify-between gap-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300 rounded-lg px-2.5 py-1.5 text-[11px]">
                  <span>尚未完成 AI 接口配置</span>
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    className="inline-flex items-center gap-1 font-medium underline hover:text-red-800 dark:hover:text-red-200 shrink-0"
                  >
                    <Settings className="w-3 h-3" />
                    <span>打开设置</span>
                  </button>
                </div>
              )}
            </div>

            {/* Markdown Output Area */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 bg-white dark:bg-slate-900">
              {aiResponse ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-100 dark:border-slate-800 sticky top-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm">
                    <span className="text-xs font-semibold text-gray-700 dark:text-slate-200">
                      AI 分析结果
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      aria-label={copyState === 'copied' ? '已复制' : '一键复制'}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                        copyState === 'copied'
                          ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                          : copyState === 'error'
                            ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                            : 'bg-gray-50 dark:bg-slate-800 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300 hover:bg-gray-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {copyState === 'copied' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>已复制</span>
                        </>
                      ) : copyState === 'error' ? (
                        <>
                          <AlertCircle className="w-3 h-3" />
                          <span>复制失败</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>一键复制</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="prose prose-sm prose-indigo dark:prose-invert max-w-none break-words">
                    <ReactMarkdown>{aiResponse}</ReactMarkdown>
                    {busy && (
                      <span
                        data-testid="streaming-cursor"
                        aria-hidden="true"
                        className="inline-block w-2 h-4 ml-0.5 align-middle bg-indigo-500 dark:bg-indigo-400 animate-pulse rounded-sm"
                      />
                    )}
                  </div>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-gray-400 dark:text-slate-500 text-center px-4">
                  {busy ? (
                    <>
                      <span className="w-6 h-6 border-2 border-indigo-200 dark:border-indigo-800 border-t-indigo-600 dark:border-t-indigo-400 rounded-full animate-spin mb-3" />
                      <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                        正在思考并生成解析...
                      </p>
                    </>
                  ) : (
                    <>
                      <MousePointerClick className="w-10 h-10 mb-3 opacity-30" />
                      <p className="text-xs font-medium opacity-80">
                        {viewMode === 'ddl'
                          ? '点击上方「开始分析」解释建表与索引 SQL'
                          : '点击画布中的叶子节点，或点击「开始分析」获取解释'}
                      </p>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </aside>
    </>
  );
};

const MemoizedAiTutorPanel = React.memo(AiTutorPanel);
MemoizedAiTutorPanel.displayName = 'AiTutorPanel';

export default MemoizedAiTutorPanel;
