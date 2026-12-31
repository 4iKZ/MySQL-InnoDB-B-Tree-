import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search,
  ArrowRightLeft,
  X,
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Columns2,
} from 'lucide-react';
import { BPlusTree } from '../utils/bPlusTreeLogic';
import type { SearchResult, SearchTraceStep } from '../types';
import type { ToastVariant } from './Toast';

export interface QueryHighlightState {
  highlightedPrimaryIds: string[];
  highlightedSecondaryIds: string[];
  activeTree: 'primary' | 'secondary' | null;
  activeNodeId: string | null;
  matchedKeys: number[];
}

export interface QuerySimulatorBarProps {
  viewMode: 'clustered' | 'secondary';
  pkTree: BPlusTree;
  secTree: BPlusTree;
  splitView: boolean;
  onSplitViewChange: (next: boolean) => void;
  onHighlightChange: (state: QueryHighlightState) => void;
  onNotify?: (message: string, variant?: ToastVariant) => void;
  resetToken?: number;
}

interface SearchState {
  label: string;
  mode: 'pk' | 'secondary' | 'range';
  rangeField?: 'id' | 'age';
  result: SearchResult;
}

const STEP_INTERVAL_MS = 750;

export const EMPTY_HIGHLIGHT_STATE: QueryHighlightState = {
  highlightedPrimaryIds: [],
  highlightedSecondaryIds: [],
  activeTree: null,
  activeNodeId: null,
  matchedKeys: [],
};

const dedupe = (items: string[]): string[] => Array.from(new Set(items));

const computeFullHighlight = (entry: SearchState): QueryHighlightState => {
  const matchedKeys =
    entry.mode === 'pk'
      ? Array.from(new Set(entry.result.rows.map(r => r.id)))
      : entry.mode === 'secondary'
        ? Array.from(new Set(entry.result.rows.map(r => r.age)))
        : Array.from(
            new Set(entry.result.rows.map(r => (entry.rangeField === 'age' ? r.age : r.id)))
          );

  return {
    highlightedPrimaryIds: entry.result.primaryVisitedNodeIds ?? [],
    highlightedSecondaryIds: entry.result.secondaryVisitedNodeIds ?? [],
    activeTree: null,
    activeNodeId: null,
    matchedKeys,
  };
};

const computeStepHighlight = (
  traceSteps: SearchTraceStep[],
  stepIndex: number
): QueryHighlightState => {
  const slice = traceSteps.slice(0, stepIndex + 1);
  const current = traceSteps[stepIndex];
  const primaryIds = dedupe(slice.filter(s => s.tree === 'primary').map(s => s.nodeId));
  const secondaryIds = dedupe(slice.filter(s => s.tree === 'secondary').map(s => s.nodeId));

  return {
    highlightedPrimaryIds: primaryIds,
    highlightedSecondaryIds: secondaryIds,
    activeTree: current.tree,
    activeNodeId: current.nodeId,
    matchedKeys: current.matchedKeys ?? [],
  };
};

const QuerySimulatorBar: React.FC<QuerySimulatorBarProps> = ({
  viewMode,
  pkTree,
  secTree,
  splitView,
  onSplitViewChange,
  onHighlightChange,
  onNotify,
  resetToken,
}) => {
  const [queryKey, setQueryKey] = useState<string>('');
  const [rangeMin, setRangeMin] = useState<string>('');
  const [rangeMax, setRangeMax] = useState<string>('');
  const [searchState, setSearchState] = useState<SearchState | null>(null);
  const [stepIndex, setStepIndex] = useState<number>(-1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const onHighlightChangeRef = useRef(onHighlightChange);
  onHighlightChangeRef.current = onHighlightChange;
  const isMountedRef = useRef(false);

  const traceSteps = searchState?.result.traceSteps ?? [];

  // Clear stale query results & highlights when tree data, view, or resetToken changes
  useEffect(() => {
    if (!isMountedRef.current) {
      isMountedRef.current = true;
      return;
    }
    setIsPlaying(false);
    setStepIndex(-1);
    setSearchState(null);
    onHighlightChangeRef.current(EMPTY_HIGHLIGHT_STATE);
  }, [pkTree, secTree, resetToken]);

  const applyStep = useCallback(
    (entry: SearchState | null, nextIdx: number) => {
      if (!entry) {
        setStepIndex(-1);
        onHighlightChangeRef.current(EMPTY_HIGHLIGHT_STATE);
        return;
      }
      const steps = entry.result.traceSteps ?? [];
      if (nextIdx < 0 || nextIdx >= steps.length) {
        setStepIndex(-1);
        onHighlightChangeRef.current(computeFullHighlight(entry));
        return;
      }
      setStepIndex(nextIdx);
      onHighlightChangeRef.current(computeStepHighlight(steps, nextIdx));
    },
    []
  );

  // Auto-playback timer (750ms per step)
  useEffect(() => {
    if (!isPlaying || !searchState) return;
    const steps = searchState.result.traceSteps ?? [];
    if (steps.length === 0) {
      setIsPlaying(false);
      return;
    }

    const timerId = window.setInterval(() => {
      setStepIndex(prev => {
        const next = prev + 1;
        if (next >= steps.length) {
          setIsPlaying(false);
          return prev;
        }
        onHighlightChangeRef.current(computeStepHighlight(steps, next));
        return next;
      });
    }, STEP_INTERVAL_MS);

    return () => {
      window.clearInterval(timerId);
    };
  }, [isPlaying, searchState]);

  const handleSingleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const keyNum = Number(queryKey);
    if (queryKey.trim() === '' || !Number.isFinite(keyNum)) {
      onNotify?.('请输入有效的有限数值作为查询键。', 'error');
      return;
    }

    setIsPlaying(false);
    if (viewMode === 'secondary') {
      const result = BPlusTree.lookupBySecondary(secTree, pkTree, keyNum);
      const entry: SearchState = {
        label: `回表查询 age = ${keyNum}`,
        mode: 'secondary',
        result,
      };
      setSearchState(entry);
      setStepIndex(-1);
      onHighlightChangeRef.current(computeFullHighlight(entry));
    } else {
      const result = pkTree.search(keyNum);
      const entry: SearchState = {
        label: `主键查询 id = ${keyNum}`,
        mode: 'pk',
        result,
      };
      setSearchState(entry);
      setStepIndex(-1);
      onHighlightChangeRef.current(computeFullHighlight(entry));
    }
  };

  const handleRangeSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const minNum = Number(rangeMin);
    const maxNum = Number(rangeMax);
    if (
      rangeMin.trim() === '' ||
      rangeMax.trim() === '' ||
      !Number.isFinite(minNum) ||
      !Number.isFinite(maxNum)
    ) {
      onNotify?.('请输入有效的范围起止数值。', 'error');
      return;
    }

    setIsPlaying(false);
    const activeTree = viewMode === 'secondary' ? secTree : pkTree;
    const field: 'id' | 'age' = viewMode === 'secondary' ? 'age' : 'id';
    const result = activeTree.rangeSearch(minNum, maxNum);
    const entry: SearchState = {
      label: `范围扫描 ${field} ∈ [${minNum}, ${maxNum}]`,
      mode: 'range',
      rangeField: field,
      result,
    };
    setSearchState(entry);
    setStepIndex(-1);
    onHighlightChangeRef.current(computeFullHighlight(entry));
  };

  const handleClear = () => {
    setIsPlaying(false);
    setStepIndex(-1);
    setSearchState(null);
    onHighlightChangeRef.current(EMPTY_HIGHLIGHT_STATE);
  };

  const handlePrevStep = () => {
    setIsPlaying(false);
    if (!searchState) return;
    if (stepIndex <= 0) {
      applyStep(searchState, -1);
    } else {
      applyStep(searchState, stepIndex - 1);
    }
  };

  const handleNextStep = () => {
    setIsPlaying(false);
    if (!searchState || traceSteps.length === 0) return;
    const nextIdx = stepIndex < 0 ? 0 : Math.min(traceSteps.length - 1, stepIndex + 1);
    applyStep(searchState, nextIdx);
  };

  const handleTogglePlay = () => {
    if (!searchState || traceSteps.length === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (stepIndex < 0 || stepIndex >= traceSteps.length - 1) {
      applyStep(searchState, 0);
    }
    setIsPlaying(true);
  };

  const handleResetSteps = () => {
    setIsPlaying(false);
    if (searchState) {
      applyStep(searchState, -1);
    }
  };

  const result = searchState?.result ?? null;
  const currentStep = stepIndex >= 0 && stepIndex < traceSteps.length ? traceSteps[stepIndex] : null;
  const showSplitToggle =
    viewMode === 'secondary' || (result?.backToTableIOs ?? 0) > 0 || splitView;
  const showCoveringBadge =
    Boolean(result?.coveringIndexEligible) && (result?.backToTableIOs ?? 0) > 0;
  const coveringIOs = result ? Math.max(0, result.pageIOs - result.backToTableIOs) : 0;

  return (
    <div className="mb-3 bg-white dark:bg-slate-900 rounded-xl border border-gray-200 dark:border-slate-700 shadow-sm p-2.5 flex flex-col gap-2 transition-colors">
      <div className="flex flex-wrap items-center gap-2">
        {/* Single key lookup */}
        <form onSubmit={handleSingleSearch} className="flex items-center gap-1.5">
          <input
            type="number"
            value={queryKey}
            onChange={e => setQueryKey(e.target.value)}
            placeholder={viewMode === 'secondary' ? 'Age 精确值' : 'ID 精确值'}
            aria-label={viewMode === 'secondary' ? 'Age 查询键' : 'ID 查询键'}
            className="w-24 sm:w-28 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 px-2 py-1 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded-lg bg-indigo-600 dark:bg-indigo-500 hover:bg-indigo-700 dark:hover:bg-indigo-600 text-white text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            {viewMode === 'secondary' ? (
              <ArrowRightLeft className="w-3.5 h-3.5" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>{viewMode === 'secondary' ? '回表查询' : '主键查询'}</span>
          </button>
        </form>

        <span className="text-gray-200 dark:text-slate-700 hidden sm:inline">|</span>

        {/* Range scan */}
        <form onSubmit={handleRangeSearch} className="flex items-center gap-1.5">
          <input
            type="number"
            value={rangeMin}
            onChange={e => setRangeMin(e.target.value)}
            placeholder="Min"
            aria-label="范围最小值"
            className="w-16 sm:w-20 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 px-2 py-1 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
          />
          <span className="text-xs text-gray-400 dark:text-slate-500">~</span>
          <input
            type="number"
            value={rangeMax}
            onChange={e => setRangeMax(e.target.value)}
            placeholder="Max"
            aria-label="范围最大值"
            className="w-16 sm:w-20 rounded-lg border border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 px-2 py-1 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded-lg bg-emerald-600 dark:bg-emerald-500 hover:bg-emerald-700 dark:hover:bg-emerald-600 text-white text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5" />
            <span>范围扫描</span>
          </button>
        </form>

        {/* Right controls */}
        <div className="ml-auto flex items-center gap-1.5">
          {showSplitToggle && (
            <button
              type="button"
              aria-pressed={splitView}
              onClick={() => onSplitViewChange(!splitView)}
              className={`px-2.5 py-1 rounded-lg border text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                splitView
                  ? 'bg-indigo-50 dark:bg-indigo-950/70 border-indigo-400 dark:border-indigo-500 text-indigo-700 dark:text-indigo-200'
                  : 'bg-white dark:bg-slate-800 border-gray-300 dark:border-slate-700 text-gray-600 dark:text-slate-300 hover:border-indigo-300 dark:hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-300'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>双树分屏对比</span>
            </button>
          )}
          {searchState && (
            <button
              type="button"
              onClick={handleClear}
              className="p-1 text-gray-400 dark:text-slate-400 hover:text-gray-600 dark:hover:text-slate-200 rounded hover:bg-gray-100 dark:hover:bg-slate-800"
              title="清除查询结果"
              aria-label="清除查询结果"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Results & Step Player */}
      {searchState && result && (
        <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-2 text-xs text-gray-700 dark:text-slate-200 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-gray-900 dark:text-slate-100">
              {searchState.label}
            </span>
            <span
              className={`px-2 py-0.5 rounded font-medium ${
                result.found
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                  : 'bg-gray-200 text-gray-600 dark:bg-slate-700 dark:text-slate-300'
              }`}
            >
              {result.found ? `命中 ${result.rows.length} 条` : '未命中'}
            </span>
            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800 font-mono">
              逻辑读: {result.pageIOs} 页
            </span>
            {result.backToTableIOs > 0 && (
              <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800 font-mono">
                回表读: {result.backToTableIOs} 页
              </span>
            )}
            {showCoveringBadge && (
              <span
                data-testid="covering-index-badge"
                className="px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800 font-medium"
              >
                覆盖索引免回表 SELECT age, id: {coveringIOs} 页 vs 回表 +{result.backToTableIOs} 页
              </span>
            )}
          </div>

          {/* Step Animation Player */}
          {traceSteps.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <div
                role="group"
                aria-label="单步动画控制"
                className="inline-flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md p-0.5"
              >
                <button
                  type="button"
                  onClick={handlePrevStep}
                  disabled={stepIndex <= -1}
                  aria-label="上一步"
                  title="上一步"
                  className="px-1.5 py-0.5 rounded text-[11px] inline-flex items-center gap-0.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>上一步</span>
                </button>
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? '暂停' : '自动播放'}
                  title={isPlaying ? '暂停' : '自动播放'}
                  className="px-2 py-0.5 rounded text-[11px] font-medium bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/70 inline-flex items-center gap-1"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3 h-3" />
                      <span>暂停</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" />
                      <span>自动播放</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleNextStep}
                  disabled={stepIndex >= traceSteps.length - 1}
                  aria-label="下一步"
                  title="下一步"
                  className="px-1.5 py-0.5 rounded text-[11px] inline-flex items-center gap-0.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <span>下一步</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleResetSteps}
                  aria-label="重置"
                  title="重置步骤"
                  className="px-1.5 py-0.5 rounded text-[11px] inline-flex items-center gap-0.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>重置</span>
                </button>
              </div>

              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {stepIndex >= 0
                  ? `步骤 ${stepIndex + 1} / ${traceSteps.length}`
                  : `共 ${traceSteps.length} 步`}
              </span>

              {currentStep && (
                <span
                  data-testid="active-trace-step"
                  className={`text-[11px] font-mono px-2 py-0.5 rounded truncate max-w-full ${
                    currentStep.isBackToTable
                      ? 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800'
                      : 'bg-indigo-50 text-indigo-800 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-200 dark:border-indigo-800'
                  }`}
                >
                  {currentStep.message}
                </span>
              )}
            </div>
          )}

          {result.rows.length > 0 && (
            <div className="text-gray-600 dark:text-slate-300 font-mono truncate">
              结果: {result.rows.map(r => `{id:${r.id}, name:${r.name}, age:${r.age}}`).join(', ')}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const MemoizedQuerySimulatorBar = React.memo(QuerySimulatorBar);
MemoizedQuerySimulatorBar.displayName = 'QuerySimulatorBar';

export default MemoizedQuerySimulatorBar;
