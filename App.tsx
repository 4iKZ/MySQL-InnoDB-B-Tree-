import React, { useState, useEffect } from 'react';
import { BPlusTree } from './utils/bPlusTreeLogic';
import { TableRow, AIConfig, DEFAULT_AI_CONFIG, AIProvider, SearchResult } from './types';
import TreeVisualizer from './components/TreeVisualizer';
import DataTable from './components/DataTable';
import SettingsModal from './components/SettingsModal';
import Toast, { ToastItem, ToastVariant } from './components/Toast';
import { AIService } from './services/aiService';
import { Bot, Settings, Info, Sparkles, MousePointerClick, Layers, FileCode, Database, Search, ArrowRightLeft, X } from 'lucide-react';

const INITIAL_DATA: TableRow[] = [
    { id: 5, name: 'Alice', age: 25 },
    { id: 10, name: 'Bob', age: 30 },
    { id: 15, name: 'Charlie', age: 22 },
];

type ViewMode = 'clustered' | 'secondary' | 'ddl';

function App() {
    const [data, setData] = useState<TableRow[]>(INITIAL_DATA);
    const [viewMode, setViewMode] = useState<ViewMode>('clustered');

    // Two persistent trees evolved incrementally via insert() / delete()
    const [pkTree, setPkTree] = useState<BPlusTree>(() =>
        BPlusTree.fromRows(INITIAL_DATA, r => r.id, { uniqueKeys: true })
    );
    const [secTree, setSecTree] = useState<BPlusTree>(() =>
        BPlusTree.fromRows(INITIAL_DATA, r => r.age, { uniqueKeys: false })
    );

    // Search & back-to-table I/O simulation state
    const [queryKey, setQueryKey] = useState<string>('');
    const [rangeMin, setRangeMin] = useState<string>('');
    const [rangeMax, setRangeMax] = useState<string>('');
    const [searchResult, setSearchResult] = useState<{ label: string; result: SearchResult } | null>(null);

    // AI State
    const [aiConfig, setAiConfig] = useState<AIConfig>(DEFAULT_AI_CONFIG[AIProvider.GEMINI]);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [aiResponse, setAiResponse] = useState<string>('');
    const [isThinking, setIsThinking] = useState(false);
    const [toasts, setToasts] = useState<ToastItem[]>([]);

    // Load AI Config from LocalStorage on mount
    useEffect(() => {
        const savedConfig = localStorage.getItem('innodb_viz_ai_config');
        if (savedConfig) {
            try {
                setAiConfig(JSON.parse(savedConfig));
            } catch (e) {
                console.error("Failed to parse saved AI config");
            }
        }
    }, []);

    const saveAiConfig = (newConfig: AIConfig) => {
        setAiConfig(newConfig);
        localStorage.setItem('innodb_viz_ai_config', JSON.stringify(newConfig));
        setIsSettingsOpen(false);
    };

    const dismissToast = (id: string) => {
        setToasts(current => current.filter(t => t.id !== id));
    };

    const pushToast = (message: string, variant: ToastVariant = 'info') => {
        const id = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
        setToasts(current => [...current, { id, message, variant }]);
        window.setTimeout(() => {
            dismissToast(id);
        }, 4500);
    };

    const requireApiKeyOrPrompt = (message: string) => {
        if (aiConfig.provider !== AIProvider.OLLAMA && (!aiConfig.apiKey || aiConfig.apiKey.trim() === '')) {
            setIsSettingsOpen(true);
            pushToast(message, 'error');
            return false;
        }
        return true;
    };

    const handleAddRow = (row: TableRow) => {
        if (!Number.isFinite(row.id) || !Number.isFinite(row.age)) {
            pushToast('ID 和 Age 必须是有限数值。', 'error');
            return;
        }
        if (data.some(r => r.id === row.id)) {
            pushToast('ID 必须唯一。', 'error');
            return;
        }
        setData(prev => [...prev, row]);
        setPkTree(prev => {
            const next = prev.clone();
            next.insert(row);
            return next;
        });
        setSecTree(prev => {
            const next = prev.clone();
            next.insert(row);
            return next;
        });
        setSearchResult(null);
    };

    const handleDeleteRow = (id: number) => {
        const targetRow = data.find(r => r.id === id);
        if (!targetRow) return;
        setData(prev => prev.filter(r => r.id !== id));
        setPkTree(prev => {
            const next = prev.clone();
            next.delete(targetRow.id, targetRow);
            return next;
        });
        setSecTree(prev => {
            const next = prev.clone();
            next.delete(targetRow.age, targetRow);
            return next;
        });
        setSearchResult(null);
    };

    const handleSingleSearch = (e: React.FormEvent) => {
        e.preventDefault();
        const keyNum = Number(queryKey);
        if (queryKey.trim() === '' || !Number.isFinite(keyNum)) {
            pushToast('请输入有效的有限数值作为查询键。', 'error');
            return;
        }
        if (viewMode === 'secondary') {
            const result = BPlusTree.lookupBySecondary(secTree, pkTree, keyNum);
            setSearchResult({ label: `回表查询 age = ${keyNum}`, result });
        } else {
            const result = pkTree.search(keyNum);
            setSearchResult({ label: `主键查询 id = ${keyNum}`, result });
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
            pushToast('请输入有效的范围起止数值。', 'error');
            return;
        }
        const activeTree = viewMode === 'secondary' ? secTree : pkTree;
        const field = viewMode === 'secondary' ? 'age' : 'id';
        const result = activeTree.rangeSearch(minNum, maxNum);
        setSearchResult({ label: `范围扫描 ${field} ∈ [${minNum}, ${maxNum}]`, result });
    };

    const handleAskAI = async () => {
        // 1. Check if Key exists locally
        if (!requireApiKeyOrPrompt('请先配置您的 API Key 以使用 AI 功能。\n您的 Key 仅存储在本地浏览器中。')) return;

        setIsThinking(true);
        setAiResponse('');

        const isPrimary = viewMode === 'clustered';
        const activeTree = isPrimary ? pkTree : secTree;

        try {
            const service = new AIService(aiConfig);
            const treeJson = JSON.stringify(
                activeTree.toSerializableTree(isPrimary ? 'primary' : 'secondary'),
                null,
                2
            );

            const contextStr = viewMode === 'ddl'
                ? "当前用户正在查看 DDL 语句页面。"
                : `当前查看的是: ${isPrimary ? '聚簇索引 (Clustered Index, Key=ID)' : '非聚簇索引 (Secondary Index, Key=Age)'}\nTree Structure:\n${treeJson}`;

            const prompt = viewMode === 'ddl'
                ? "请解释一下页面上展示的 CREATE TABLE 和 CREATE INDEX 语句的含义，以及它们在 MySQL InnoDB 中是如何工作的。"
                : "请解释当前的B+树结构，指出根节点是什么，叶子节点有哪些，以及它们是如何链接的。特别说明一下这种索引类型的特点。";

            const answer = await service.generateExplanation(prompt, contextStr);
            setAiResponse(answer);
        } catch (e: any) {
            if (e.message === "MISSING_API_KEY") {
                setIsSettingsOpen(true);
                setAiResponse("请配置 API Key。");
            } else {
                setAiResponse("请求出错，请检查设置中的 API Key 配置是否正确。");
            }
        } finally {
            setIsThinking(false);
        }
    };

    const handleNodeClick = async (nodeAttrs: any) => {
        if (nodeAttrs.isLeaf) {
            // 1. Check if Key exists locally
            if (!requireApiKeyOrPrompt('请先配置您的 API Key 以使用 AI 功能。')) return;

            setIsThinking(true);
            setAiResponse("正在分析选中的叶子节点数据...");

            try {
                const service = new AIService(aiConfig);
                const isPrimary = nodeAttrs.indexType === 'primary';
                const sanitizedNodeAttrs = isPrimary
                    ? nodeAttrs
                    : {
                          ...nodeAttrs,
                          data: Array.isArray(nodeAttrs.data)
                              ? nodeAttrs.data.map((bucket: any[], bucketIdx: number) =>
                                    bucket.map((r: any) => ({
                                        key: nodeAttrs.keys?.[bucketIdx] ?? r.age,
                                        pk: r.id,
                                    }))
                                )
                              : nodeAttrs.data,
                      };
                const nodeDataStr = JSON.stringify(sanitizedNodeAttrs, null, 2);

                const prompt = `
              用户点击了 ${isPrimary ? '聚簇索引 (Primary Key)' : '非聚簇索引 (Secondary Index)'} 的一个叶子节点。
              数据: ${nodeAttrs.keys.join(', ')}
              
              请解释：
              1. 为什么这些数据被聚集在这个节点？
              2. ${isPrimary ? '为什么聚簇索引的叶子节点包含完整行数据？' : '为什么非聚簇索引的叶子节点只包含索引键和主键(PK)？什么是回表(Row Lookup)？'}
              3. 这种结构对查询性能的影响。
            `;

                const answer = await service.generateExplanation(prompt, `选中的叶子节点详情:\n${nodeDataStr}`);
                setAiResponse(answer);
            } catch (e: any) {
                if (e.message === "MISSING_API_KEY") {
                    setIsSettingsOpen(true);
                    setAiResponse("请配置 API Key。");
                } else {
                    setAiResponse("无法分析该节点。请检查 API 配置。");
                }
            } finally {
                setIsThinking(false);
            }
        }
    };

    return (
        <div className="min-h-screen flex flex-col text-gray-800 font-sans">
            <Toast toasts={toasts} onDismiss={dismissToast} />
            {/* Header */}
            <header className="bg-white border-b border-gray-200 px-6 py-4 flex justify-between items-center shadow-sm z-10 sticky top-0">
                <div className="flex items-center gap-3">
                    <div className="bg-indigo-600 p-2 rounded-lg text-white shadow-md">
                        <DatabaseIcon className="w-6 h-6" />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold text-gray-900 tracking-tight">InnoDB B+ Tree 索引可视化</h1>
                        <p className="text-xs text-gray-500 font-medium">MySQL Index Simulation Engine</p>
                    </div>
                </div>

                {/* Navigation Tabs */}
                <div className="flex bg-gray-100 p-1 rounded-lg">
                    <button
                        onClick={() => setViewMode('clustered')}
                        className={`px-4 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${viewMode === 'clustered' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                        <Database className="w-4 h-4" />
                        聚簇索引 (PK)
                    </button>
                    <button
                        onClick={() => setViewMode('secondary')}
                        className={`px-4 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${viewMode === 'secondary' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                        <Layers className="w-4 h-4" />
                        非聚簇索引 (Age)
                    </button>
                    <button
                        onClick={() => setViewMode('ddl')}
                        className={`px-4 py-2 rounded-md text-sm font-medium transition-all flex items-center gap-2 ${viewMode === 'ddl' ? 'bg-white text-indigo-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
                    >
                        <FileCode className="w-4 h-4" />
                        DDL & Index
                    </button>
                </div>

                <div className="flex items-center gap-3">
                    <div className="hidden md:flex flex-col items-end mr-2">
                        <span className="text-xs font-medium text-gray-600">Model: {aiConfig.provider}</span>
                        <span className="text-[10px] text-gray-400 max-w-[100px] truncate">{aiConfig.model}</span>
                    </div>
                    <button
                        onClick={() => setIsSettingsOpen(true)}
                        className={`p-2 rounded-lg transition-all ${(!aiConfig.apiKey && aiConfig.provider !== 'OLLAMA') ? 'text-red-500 bg-red-50 animate-pulse' : 'text-gray-500 hover:text-indigo-600 hover:bg-indigo-50'}`}
                        title="AI 设置"
                    >
                        <Settings className="w-5 h-5" />
                    </button>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-1 overflow-hidden flex flex-col lg:flex-row bg-slate-50/50">

                {/* Left Sidebar: Data & Controls */}
                <aside className="w-full lg:w-80 bg-white p-4 border-r border-gray-200 overflow-y-auto shrink-0 flex flex-col gap-4 shadow-[4px_0_24px_rgba(0,0,0,0.02)] z-0">
                    <DataTable
                        data={data}
                        onAdd={handleAddRow}
                        onDelete={handleDeleteRow}
                    />

                    <div className="bg-gradient-to-br from-indigo-600 to-violet-600 rounded-xl p-5 text-white shadow-lg ring-1 ring-black/5">
                        <div className="flex items-start gap-3 mb-4">
                            <div className="p-2 bg-white/10 rounded-lg backdrop-blur-sm">
                                <Bot className="w-6 h-6 text-indigo-50" />
                            </div>
                            <div>
                                <h3 className="font-bold text-lg">AI 助教</h3>
                                <p className="text-xs text-indigo-100 opacity-90 mt-1">
                                    {viewMode === 'clustered' ? '解释主键 B+ 树结构' : viewMode === 'secondary' ? '解释辅助索引与回表' : '解释 SQL 语句含义'}
                                </p>
                            </div>
                        </div>
                        <button
                            onClick={handleAskAI}
                            disabled={isThinking}
                            className="w-full py-2.5 bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg text-sm font-medium transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
                        >
                            {isThinking ? (
                                <div className="w-4 h-4 border-2 border-white/50 border-t-white rounded-full animate-spin" />
                            ) : (
                                <Sparkles className="w-4 h-4 text-amber-300" />
                            )}
                            {isThinking ? "思考中..." : "开始分析"}
                        </button>
                        {(!aiConfig.apiKey && aiConfig.provider !== 'OLLAMA') && (
                            <p className="text-[10px] text-center mt-2 text-red-200 bg-red-900/20 py-1 rounded">
                                * 请点击右上角设置 API Key
                            </p>
                        )}
                    </div>

                    {/* AI Response Area */}
                    <div className="flex-1 min-h-[200px] bg-gray-50 rounded-xl border border-gray-200 p-4 text-sm leading-relaxed overflow-y-auto max-h-[500px] shadow-inner">
                        {aiResponse ? (
                            <>
                                <h4 className="font-bold text-gray-800 mb-3 flex items-center gap-2 sticky top-0 bg-gray-50 pb-2 border-b border-gray-200">
                                    <Info className="w-4 h-4 text-indigo-500" />
                                    AI 分析结果:
                                </h4>
                                <div className="prose prose-sm prose-indigo text-gray-600 whitespace-pre-wrap font-medium">
                                    {aiResponse}
                                </div>
                            </>
                        ) : (
                            <div className="h-full flex flex-col items-center justify-center text-gray-400 text-center p-4">
                                <MousePointerClick className="w-10 h-10 mb-3 opacity-30" />
                                <p className="text-xs uppercase tracking-wide font-semibold opacity-60">
                                    {viewMode === 'ddl' ? '点击分析按钮解释 SQL' : '点击右侧节点或分析按钮'}
                                </p>
                            </div>
                        )}
                    </div>
                </aside>

                {/* Right Area: Content Switcher */}
                <section className="flex-1 p-4 lg:p-8 overflow-hidden flex flex-col bg-slate-50 relative">

                    {viewMode === 'ddl' ? (
                        <div className="w-full max-w-4xl mx-auto bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                            <div className="bg-gray-800 px-4 py-3 border-b border-gray-700 flex items-center gap-2">
                                <div className="flex gap-1.5">
                                    <div className="w-3 h-3 rounded-full bg-red-500"></div>
                                    <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
                                    <div className="w-3 h-3 rounded-full bg-green-500"></div>
                                </div>
                                <span className="ml-4 text-xs font-mono text-gray-400">schema.sql</span>
                            </div>
                            <div className="p-6 bg-[#1e1e1e] text-gray-300 font-mono text-sm overflow-auto">
                                <pre>{`-- 创建用户表 (聚簇索引结构由 PRIMARY KEY 决定)
CREATE TABLE users (
    id INT NOT NULL,
    name VARCHAR(255),
    age INT,
    PRIMARY KEY (id)  -- 聚簇索引 (Clustered Index)
) ENGINE=InnoDB;

-- 创建辅助索引 (B+树叶子节点存储 age 和 id)
CREATE INDEX idx_age ON users(age); -- 非聚簇索引 (Secondary Index)

-- 当前数据插入语句:
${data.map(r => `INSERT INTO users (id, name, age) VALUES (${r.id}, '${r.name}', ${r.age});`).join('\n')}
`}</pre>
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* Query / Back-to-Table I/O Simulation Bar */}
                            <div className="mb-4 bg-white rounded-xl border border-gray-200 shadow-sm p-3 flex flex-col gap-2.5">
                                <div className="flex flex-wrap items-center gap-3">
                                    <form onSubmit={handleSingleSearch} className="flex items-center gap-2">
                                        <input
                                            type="number"
                                            value={queryKey}
                                            onChange={e => setQueryKey(e.target.value)}
                                            placeholder={viewMode === 'secondary' ? 'Age 精确值' : 'ID 精确值'}
                                            className="w-28 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
                                        />
                                        <button
                                            type="submit"
                                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                                        >
                                            {viewMode === 'secondary' ? (
                                                <ArrowRightLeft className="w-3.5 h-3.5" />
                                            ) : (
                                                <Search className="w-3.5 h-3.5" />
                                            )}
                                            {viewMode === 'secondary' ? '查询 / 回表 I/O 模拟' : '主键查询模拟'}
                                        </button>
                                    </form>

                                    <span className="text-gray-200 hidden sm:inline">|</span>

                                    <form onSubmit={handleRangeSearch} className="flex items-center gap-2">
                                        <input
                                            type="number"
                                            value={rangeMin}
                                            onChange={e => setRangeMin(e.target.value)}
                                            placeholder="Min"
                                            className="w-20 rounded-lg border border-gray-300 px-2 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
                                        />
                                        <span className="text-xs text-gray-400">~</span>
                                        <input
                                            type="number"
                                            value={rangeMax}
                                            onChange={e => setRangeMax(e.target.value)}
                                            placeholder="Max"
                                            className="w-20 rounded-lg border border-gray-300 px-2 py-1.5 text-xs focus:ring-2 focus:ring-emerald-500 outline-none"
                                        />
                                        <button
                                            type="submit"
                                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
                                        >
                                            <Search className="w-3.5 h-3.5" />
                                            范围扫描
                                        </button>
                                    </form>

                                    {searchResult && (
                                        <button
                                            type="button"
                                            onClick={() => setSearchResult(null)}
                                            className="ml-auto p-1 text-gray-400 hover:text-gray-600 rounded hover:bg-gray-100"
                                            title="清除查询结果"
                                        >
                                            <X className="w-4 h-4" />
                                        </button>
                                    )}
                                </div>

                                {searchResult && (
                                    <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-gray-700 flex flex-col gap-1.5">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="font-semibold text-gray-900">{searchResult.label}</span>
                                            <span className={`px-2 py-0.5 rounded font-medium ${searchResult.result.found ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600'}`}>
                                                {searchResult.result.found ? `命中 ${searchResult.result.rows.length} 条` : '未命中'}
                                            </span>
                                            <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-mono">
                                                逻辑读: {searchResult.result.pageIOs} 页
                                            </span>
                                            {searchResult.result.backToTableIOs > 0 && (
                                                <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-mono">
                                                    回表读: {searchResult.result.backToTableIOs} 页
                                                </span>
                                            )}
                                            <span className="text-gray-500 font-mono truncate max-w-full">
                                                路径: {searchResult.result.visitedNodeIds.join(' → ') || '-'}
                                            </span>
                                        </div>
                                        {searchResult.result.rows.length > 0 && (
                                            <div className="text-gray-600 font-mono truncate">
                                                结果: {searchResult.result.rows.map(r => `{id:${r.id}, name:${r.name}, age:${r.age}}`).join(', ')}
                                            </div>
                                        )}
                                        <details className="text-[11px] text-gray-500">
                                            <summary className="cursor-pointer hover:text-indigo-600 select-none">
                                                查看 I/O 步骤明细（{searchResult.result.steps.length} 步）
                                            </summary>
                                            <ol className="mt-1 pl-4 list-decimal space-y-0.5 font-mono max-h-28 overflow-y-auto">
                                                {searchResult.result.steps.map((step, idx) => (
                                                    <li key={idx}>{step}</li>
                                                ))}
                                            </ol>
                                        </details>
                                    </div>
                                )}
                            </div>

                            <div className="flex-1 min-h-[400px]">
                                {viewMode === 'clustered' ? (
                                    <TreeVisualizer root={pkTree.root} onNodeClick={handleNodeClick} indexType="primary" />
                                ) : (
                                    <TreeVisualizer root={secTree.root} onNodeClick={handleNodeClick} indexType="secondary" />
                                )}
                            </div>

                            <div className="mt-6 flex gap-8 justify-center text-sm text-gray-500 bg-white py-3 px-6 rounded-full shadow-sm border border-gray-100 mx-auto w-fit">
                                <div className="flex items-center gap-2">
                                    <span className="w-3 h-3 rounded-full bg-blue-100 border border-blue-500 block"></span>
                                    <span>非叶子节点 (Pages)</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="w-3 h-3 rounded-full bg-green-50 border border-green-500 block"></span>
                                    <span>叶子节点 (Data)</span>
                                </div>
                                {viewMode === 'secondary' && (
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs text-amber-600 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                                            Leaf Content: Key(Age) + PK(ID)
                                        </span>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </section>
            </main>

            {/* Settings Modal */}
            <SettingsModal
                isOpen={isSettingsOpen}
                onClose={() => setIsSettingsOpen(false)}
                config={aiConfig}
                onSave={saveAiConfig}
            />
        </div>
    );
}

// Simple Icon Component
const DatabaseIcon = ({ className }: { className?: string }) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
        <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
    </svg>
);

export default App;
