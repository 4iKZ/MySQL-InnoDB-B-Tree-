import React, { useState, useMemo, useCallback } from 'react';
import { Bot, Settings, Layers, FileCode, Database, Sun, Moon } from 'lucide-react';
import { PRESET_SCENARIOS } from './utils/presets';
import { useBPlusTrees } from './hooks/useBPlusTrees';
import { useAIChat, generateDdlSql, type AIViewMode } from './hooks/useAIChat';
import { useToasts } from './hooks/useToasts';
import { useTheme } from './hooks/useTheme';
import type { PresetScenario, TableRow } from './types';
import TreeVisualizer from './components/TreeVisualizer';
import DdlViewer from './components/DdlViewer';
import DataTable from './components/DataTable';
import QuerySimulatorBar, { EMPTY_HIGHLIGHT_STATE, type QueryHighlightState } from './components/QuerySimulatorBar';
import AiTutorPanel from './components/AiTutorPanel';
import SettingsModal from './components/SettingsModal';
import Toast from './components/Toast';

const NAV_TABS: Array<{ id: AIViewMode; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'clustered', label: '聚簇索引 (PK)', icon: Database },
  { id: 'secondary', label: '非聚簇索引 (Age)', icon: Layers },
  { id: 'ddl', label: 'DDL & Index', icon: FileCode },
];

function App() {
  const [viewMode, setViewMode] = useState<AIViewMode>('clustered');
  const [splitView, setSplitView] = useState(false);
  const [isAiOpen, setIsAiOpen] = useState(false);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState(0);
  const [highlight, setHighlight] = useState<QueryHighlightState>(EMPTY_HIGHLIGHT_STATE);

  const { toasts, pushToast, dismissToast } = useToasts();
  const { theme, toggleTheme } = useTheme();
  const trees = useBPlusTrees({ onNotify: pushToast });
  const openAiPanel = useCallback(() => setIsAiOpen(true), []);
  const ai = useAIChat({ onNotify: pushToast, onOpenPanel: openAiPanel });
  const ddlSql = useMemo(() => generateDdlSql(trees.data), [trees.data]);
  const endpointLabel = useMemo(() => {
    const raw = ai.aiConfig.baseUrl.trim();
    if (!raw) return 'OpenAI Compatible';
    try {
      return new URL(raw).host || 'OpenAI Compatible';
    } catch {
      return 'OpenAI Compatible';
    }
  }, [ai.aiConfig.baseUrl]);

  const clearQueryHighlight = useCallback(() => {
    setHighlight(EMPTY_HIGHLIGHT_STATE);
    setResetToken(t => t + 1);
  }, []);

  const handleViewModeChange = useCallback((next: AIViewMode) => {
    setViewMode(next);
    if (next === 'ddl') setSplitView(false);
    clearQueryHighlight();
  }, [clearQueryHighlight]);

  const handleAddRow = useCallback((row: TableRow) => {
    const ok = trees.addRow(row);
    if (ok) { setActivePresetId(null); clearQueryHighlight(); }
    return ok;
  }, [trees.addRow, clearQueryHighlight]);

  const handleDeleteRow = useCallback((id: number) => {
    if (trees.deleteRow(id)) { setActivePresetId(null); clearQueryHighlight(); }
  }, [trees.deleteRow, clearQueryHighlight]);

  const handleUndo = useCallback(() => {
    trees.undo(); setActivePresetId(null); clearQueryHighlight();
  }, [trees.undo, clearQueryHighlight]);

  const handleRedo = useCallback(() => {
    trees.redo(); setActivePresetId(null); clearQueryHighlight();
  }, [trees.redo, clearQueryHighlight]);

  const handleApplyPreset = useCallback((preset: PresetScenario) => {
    trees.applyPreset(preset);
    setActivePresetId(preset.id);
    if (preset.recommendedView) setViewMode(preset.recommendedView);
    clearQueryHighlight();
  }, [trees.applyPreset, clearQueryHighlight]);

  const handleAskAI = useCallback(() => { void ai.askAI(viewMode, trees.pkTree, trees.secTree, ddlSql); }, [ai.askAI, viewMode, trees.pkTree, trees.secTree, ddlSql]);
  const handleQuickAsk = useCallback((targetView: AIViewMode) => { void ai.askAI(targetView, trees.pkTree, trees.secTree, ddlSql); }, [ai.askAI, trees.pkTree, trees.secTree, ddlSql]);
  const handleOpenSettings = useCallback(() => ai.setIsSettingsOpen(true), [ai.setIsSettingsOpen]);
  const handleCloseSettings = useCallback(() => ai.setIsSettingsOpen(false), [ai.setIsSettingsOpen]);
  const handleCloseAi = useCallback(() => setIsAiOpen(false), []);
  const handleToggleAi = useCallback(() => setIsAiOpen(prev => !prev), []);

  const renderTree = (kind: 'primary' | 'secondary', key?: string) => {
    const isPrimary = kind === 'primary';
    const opposite = isPrimary ? 'secondary' : 'primary';
    const title = splitView ? (isPrimary ? '聚簇索引 (PK)' : '非聚簇索引 (Age)') : undefined;
    return (
      <TreeVisualizer
        key={key}
        root={isPrimary ? trees.pkTree.root : trees.secTree.root}
        onNodeClick={ai.explainLeafNode}
        indexType={kind}
        title={title}
        stats={isPrimary ? trees.pkStats : trees.secStats}
        order={trees.order}
        onOrderChange={trees.setOrder}
        theme={theme}
        highlightedNodeIds={isPrimary ? highlight.highlightedPrimaryIds : highlight.highlightedSecondaryIds}
        activeNodeId={highlight.activeTree === kind ? highlight.activeNodeId : null}
        matchedKeys={highlight.activeTree === opposite ? [] : highlight.matchedKeys}
        mutationEvents={isPrimary ? trees.lastMutation.primary : trees.lastMutation.secondary}
        mutationVersion={trees.lastMutation.version}
      />
    );
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col bg-slate-50 dark:bg-slate-950 text-gray-800 dark:text-slate-100 font-sans transition-colors">
      <Toast toasts={toasts} onDismiss={dismissToast} />

      <header className="bg-white dark:bg-slate-900 border-b border-gray-200 dark:border-slate-800 px-4 lg:px-6 py-2.5 flex flex-wrap justify-between items-center gap-3 shadow-sm z-20 sticky top-0 transition-colors">
        <div className="flex items-center gap-2.5">
          <div className="bg-indigo-600 p-1.5 rounded-lg text-white shadow-sm">
            <DatabaseIcon className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base lg:text-lg font-bold text-gray-900 dark:text-slate-100 tracking-tight leading-tight">InnoDB B+ Tree 索引可视化</h1>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 font-medium leading-tight">MySQL Index Simulation Engine</p>
          </div>
        </div>

        <nav role="tablist" aria-label="视图切换" className="flex bg-gray-100 dark:bg-slate-800 p-1 rounded-lg">
          {NAV_TABS.map(({ id, label, icon: Icon }) => {
            const selected = viewMode === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => handleViewModeChange(id)}
                className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-medium transition-all flex items-center gap-1.5 ${
                  selected
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-gray-500 dark:text-slate-400 hover:text-gray-700 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <div className="hidden xl:flex flex-col items-end mr-1">
            <span className="text-xs font-medium text-gray-600 dark:text-slate-300 max-w-[160px] truncate">
              {ai.aiConfig.model || '未配置模型'}
            </span>
            <span className="text-[10px] text-gray-400 dark:text-slate-500 max-w-[160px] truncate">
              OpenAI Compatible
            </span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? '切换浅色模式' : '切换暗色模式'}
            title={theme === 'dark' ? '切换浅色模式' : '切换暗色模式'}
            className="p-2 rounded-lg text-gray-500 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-800 transition-colors"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={handleToggleAi}
            aria-expanded={isAiOpen}
            aria-label="切换 AI 助教面板"
            className={`relative px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 border transition-colors ${
              isAiOpen
                ? 'bg-indigo-600 text-white border-indigo-600 dark:bg-indigo-500 dark:border-indigo-500'
                : 'bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-200 border-gray-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-500 hover:text-indigo-600 dark:hover:text-indigo-300'
            }`}
          >
            <Bot className="w-4 h-4" />
            <span className="hidden sm:inline">AI 助教</span>
            {(ai.isThinking || ai.isStreaming) && (
              <span aria-label="AI 思考中" className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
            )}
          </button>
          <button
            type="button"
            onClick={handleOpenSettings}
            aria-label="AI 设置"
            title="AI 设置"
            className={`p-2 rounded-lg transition-all ${
              ai.isConfigMissing
                ? 'text-red-500 dark:text-red-400 bg-red-50 dark:bg-red-950/60 animate-pulse'
                : 'text-gray-500 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-slate-800'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 overflow-hidden flex flex-col lg:flex-row bg-slate-50/60 dark:bg-slate-950">
        <aside className="w-full lg:w-72 bg-white dark:bg-slate-900 p-3 border-b lg:border-b-0 lg:border-r border-gray-200 dark:border-slate-800 lg:h-full lg:min-h-0 overflow-y-auto shrink-0 flex flex-col">
          <div className="max-h-[420px] lg:max-h-none lg:flex-1 min-h-[280px] flex flex-col">
            <DataTable
              data={trees.data} onAdd={handleAddRow} onDelete={handleDeleteRow}
              canUndo={trees.canUndo} canRedo={trees.canRedo} onUndo={handleUndo} onRedo={handleRedo}
              presets={PRESET_SCENARIOS} activePresetId={activePresetId} onApplyPreset={handleApplyPreset}
            />
          </div>
        </aside>

        <section className="flex-1 min-w-0 min-h-0 p-3 lg:p-4 overflow-hidden flex flex-col relative">
          {viewMode === 'ddl' ? (
            <div className="flex-1 min-h-0 overflow-auto flex flex-col items-center"><DdlViewer sql={ddlSql} /></div>
          ) : (
            <>
              <QuerySimulatorBar
                viewMode={viewMode} pkTree={trees.pkTree} secTree={trees.secTree}
                splitView={splitView} onSplitViewChange={setSplitView}
                onHighlightChange={setHighlight} onNotify={pushToast} resetToken={resetToken}
              />
              {splitView ? (
                <div data-testid="split-tree-view" className="flex-1 min-h-[420px] lg:min-h-0 grid grid-cols-1 xl:grid-cols-2 gap-3">
                  <div className="min-h-[320px] lg:min-h-0">{renderTree('secondary')}</div>
                  <div className="min-h-[320px] lg:min-h-0">{renderTree('primary')}</div>
                </div>
              ) : (
                <div className="flex-1 min-h-[420px] lg:min-h-0">
                  {renderTree(viewMode === 'clustered' ? 'primary' : 'secondary', viewMode)}
                </div>
              )}
            </>
          )}
        </section>

        <AiTutorPanel
          isOpen={isAiOpen} onClose={handleCloseAi} viewMode={viewMode}
          aiResponse={ai.aiResponse} isThinking={ai.isThinking} isStreaming={ai.isStreaming}
          isConfigMissing={ai.isConfigMissing} endpointLabel={endpointLabel} modelLabel={ai.aiConfig.model || '未配置模型'}
          onAskAI={handleAskAI} onQuickAsk={handleQuickAsk} onStop={ai.stopStreaming}
          onOpenSettings={handleOpenSettings} onClear={ai.clearResponse}
        />
      </main>

      <SettingsModal isOpen={ai.isSettingsOpen} onClose={handleCloseSettings} config={ai.aiConfig} onSave={ai.saveAiConfig} />
    </div>
  );
}

const DatabaseIcon = ({ className }: { className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <ellipse cx="12" cy="5" rx="9" ry="3" />
    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
  </svg>
);

export default App;
