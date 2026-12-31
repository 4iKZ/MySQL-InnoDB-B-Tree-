import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { BPlusTree } from './utils/bPlusTreeLogic';
import { TableRow, AIConfig, DEFAULT_AI_CONFIG, AIProvider, SearchResult } from './types';
import TreeVisualizer from './components/TreeVisualizer';
import DataTable from './components/DataTable';
import SettingsModal from './components/SettingsModal';
import Toast, { ToastItem, ToastVariant } from './components/Toast';
import { AIService, AIServiceError } from './services/aiService';
import { Bot, Settings, Info, Sparkles, MousePointerClick, Layers, FileCode, Database, Search, ArrowRightLeft, X } from 'lucide-react';

const AI_CONFIG_STORAGE_KEY = 'innodb_viz_ai_config';
const MAX_CONTEXT_JSON_LENGTH = 12_000;

const CLUSTERED_SYSTEM_INSTRUCTION =
    '你是一个精通 MySQL InnoDB 数据库内核的专家。请结合提供的聚簇索引（Clustered Index，主键 ID）B+ 树 JSON 数据，使用通俗易懂的中文向用户解释根节点、非叶子节点与叶子节点的关系，说明为什么叶子节点保存完整行数据以及 B+ 树如何减少 IO 并支持范围查询，并结合数据中的具体 ID 举例。';

const SECONDARY_SYSTEM_INSTRUCTION =
    '你是一个精通 MySQL InnoDB 数据库内核的专家。请结合提供的非聚簇索引（Secondary Index，Age）B+ 树 JSON 数据，使用通俗易懂的中文向用户解释根节点、非叶子节点与叶子节点的关系，说明为什么叶子节点只保存索引键和主键 ID、什么是回表查询（Row Lookup），并结合数据中的具体 Age 和 ID 举例。';

const DDL_SYSTEM_INSTRUCTION =
    '你是一个精通 MySQL InnoDB 数据库内核的专家。请根据提供的 SQL（CREATE TABLE、CREATE INDEX 与 INSERT 语句），使用通俗易懂的中文解释表定义、聚簇索引与辅助索引在 InnoDB 中的存储方式及作用，并结合语句中的字段与数据举例说明。';

const isValidProvider = (value: unknown): value is AIProvider =>
    typeof value === 'string' && Object.values(AIProvider).includes(value as AIProvider);

const loadSavedConfig = (): AIConfig => {
    const fallback = DEFAULT_AI_CONFIG[AIProvider.GEMINI];
    try {
        const savedConfig = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
        if (!savedConfig) return fallback;
        const parsed: unknown = JSON.parse(savedConfig);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return fallback;
        }
        const record = parsed as Record<string, unknown>;
        const provider = isValidProvider(record.provider) ? record.provider : AIProvider.GEMINI;
        const defaults = DEFAULT_AI_CONFIG[provider];
        return {
            provider,
            apiKey: typeof record.apiKey === 'string' ? record.apiKey : defaults.apiKey,
            baseUrl: typeof record.baseUrl === 'string' ? record.baseUrl : defaults.baseUrl,
            model: typeof record.model === 'string' && record.model.trim() !== '' ? record.model : defaults.model,
        };
    } catch (e) {
        console.error('Failed to load saved AI config:', e);
        return fallback;
    }
};

const escapeSqlString = (value: string): string =>
    value
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "''")
        .replace(/\r/g, '\\r')
        .replace(/\n/g, '\\n');

const generateDdlSql = (rows: TableRow[]): string => `-- 创建用户表 (聚簇索引结构由 PRIMARY KEY 决定)
CREATE TABLE users (
    id INT NOT NULL,
    name VARCHAR(255),
    age INT,
    PRIMARY KEY (id)  -- 聚簇索引 (Clustered Index)
) ENGINE=InnoDB;

-- 创建辅助索引 (B+树叶子节点存储 age 和 id)
CREATE INDEX idx_age ON users(age); -- 非聚簇索引 (Secondary Index)

-- 当前数据插入语句:
${rows.map(r => `INSERT INTO users (id, name, age) VALUES (${r.id}, '${escapeSqlString(r.name)}', ${r.age});`).join('\n')}
`;

const serializeWithLimit = (value: unknown, maxLength = MAX_CONTEXT_JSON_LENGTH): string => {
    const compact = JSON.stringify(value, (key, val) => {
        if (key === 'next') {
            return val ? { id: val.id, isLeaf: val.isLeaf } : null;
        }
        if (key === 'parent') {
            return undefined; // Ignore parent reference to avoid circular references
        }
        return val;
    });
    if (!compact) return '';
    if (compact.length <= maxLength) return compact;
    return `${compact.slice(0, maxLength)}...(已截断，原始长度 ${compact.length} 字符)`;
};

const INITIAL_DATA: TableRow[] = [
    { id: 5, name: 'Alice', age: 25 },
    { id: 10, name: 'Bob', age: 30 },
    { id: 15, name: 'Charlie', age: 22 },
];

const MAX_TOASTS = 4;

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
    const ddlSql = useMemo(() => generateDdlSql(data), [data]);

    // Search & back-to-table I/O simulation state
    const [queryKey, setQueryKey] = useState<string>('');
    const [rangeMin, setRangeMin] = useState<string>('');
    const [rangeMax, setRangeMax] = useState<string>('');
    const [searchResult, setSearchResult] = useState<{ label: string; result: SearchResult } | null>(null);

    // AI State
    const [aiConfig, setAiConfig] = useState<AIConfig>(() => loadSavedConfig());
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [aiResponse, setAiResponse] = useState<string>('');
    const [isThinking, setIsThinking] = useState(false);
    const [toasts, setToasts] = useState<ToastItem[]>([]);
    const toastTimersRef = useRef<Map<string, number>>(new Map());
    const abortControllerRef = useRef<AbortController | null>(null);
    const requestIdRef = useRef(0);

    const isApiKeyMissing =
        aiConfig.provider !== AIProvider.OLLAMA && !aiConfig.apiKey?.trim();

    useEffect(() => {
        return () => {
            requestIdRef.current += 1;
            abortControllerRef.current?.abort();
        };
    }, []);

    const saveAiConfig = (newConfig: AIConfig) => {
        setAiConfig(newConfig);
        setIsSettingsOpen(false);
        try {
            localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(newConfig));
        } catch (e) {
            console.error('Failed to save AI config:', e);
            pushToast('配置已应用，但保存到本地存储失败（存储不可用或空间已满）。', 'error');
        }
    };

    const dismissToast = useCallback((id: string) => {
        const timerId = toastTimersRef.current.get(id);
        if (timerId !== undefined) {
            window.clearTimeout(timerId);
            toastTimersRef.current.delete(id);
        }
        setToasts(current => current.filter(t => t.id !== id));
    }, []);

    const pushToast = useCallback((message: string, variant: ToastVariant = 'info') => {
        const id = `${Date.now()}_${Math.random().toString(16).slice(2)}`;
        setToasts(current => {
            const next = [...current, { id, message, variant }];
            return next.length > MAX_TOASTS ? next.slice(next.length - MAX_TOASTS) : next;
        });
        const timerId = window.setTimeout(() => {
            dismissToast(id);
        }, 4500);
        toastTimersRef.current.set(id, timerId);
    }, [dismissToast]);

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

    const requireApiKeyOrPrompt = (message: string) => {
        if (isApiKeyMissing) {
            setIsSettingsOpen(true);
            pushToast(message, 'error');
            return false;
        }
        return true;
    };

    const handleAddRow = useCallback((row: TableRow): boolean => {
        if (!Number.isFinite(row.id) || !Number.isFinite(row.age)) {
            pushToast('ID 和 Age 必须是有限数值。', 'error');
            return false;
        }
        if (data.some(r => r.id === row.id)) {
            pushToast('ID 必须唯一。', 'error');
            return false;
        }
        setData(prev => (prev.some(r => r.id === row.id) ? prev : [...prev, row]));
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
        return true;
    }, [data, pushToast]);

    const handleDeleteRow = useCallback((id: number) => {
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
    }, [data]);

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

    const runAIRequest = async (
        prompt: string,
        contextData: string,
        systemInstruction: string,
        loadingMessage: string,
        fallbackErrorMessage: string
    ) => {
        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;
        const requestId = ++requestIdRef.current;

        setIsThinking(true);
        setAiResponse(loadingMessage);

        try {
            const service = new AIService(aiConfig);
            const answer = await service.generateExplanation(prompt, contextData, {
                signal: controller.signal,
                systemInstruction,
            });
            if (controller.signal.aborted || requestIdRef.current !== requestId) {
                return;
            }
            setAiResponse(answer);
        } catch (e: unknown) {
            if (
                controller.signal.aborted ||
                requestIdRef.current !== requestId ||
                (e instanceof AIServiceError && e.code === 'ABORTED')
            ) {
                return;
            }
            if (e instanceof AIServiceError && e.code === 'MISSING_API_KEY') {
                setIsSettingsOpen(true);
                setAiResponse('请配置 API Key。');
            } else if (e instanceof AIServiceError) {
                setAiResponse(e.message);
            } else {
                setAiResponse(fallbackErrorMessage);
            }
        } finally {
            if (requestIdRef.current === requestId) {
                abortControllerRef.current = null;
                setIsThinking(false);
            }
        }
    };

    const handleAskAI = async () => {
        // 1. Check if Key exists locally
        if (!requireApiKeyOrPrompt('请先配置您的 API Key 以使用 AI 功能。\n您的 Key 仅存储在本地浏览器中。')) return;

        if (viewMode === 'ddl') {
            await runAIRequest(
                '请解释一下以下 CREATE TABLE、CREATE INDEX 和 INSERT 语句的含义，以及它们在 MySQL InnoDB 中是如何工作的。',
                ddlSql,
                DDL_SYSTEM_INSTRUCTION,
                '',
                '请求出错，请检查设置中的 API 配置是否正确。'
            );
            return;
        }

        const isPrimary = viewMode === 'clustered';
        const activeTree = isPrimary ? pkTree : secTree;
        const treeJson = serializeWithLimit(
            activeTree.toSerializableTree(isPrimary ? 'primary' : 'secondary')
        );
        const contextStr = `当前查看的是: ${isPrimary ? '聚簇索引 (Clustered Index, Key=ID)' : '非聚簇索引 (Secondary Index, Key=Age)'}\nTree Structure (compact JSON):\n${treeJson}`;
        const prompt = '请解释当前的B+树结构，指出根节点是什么，叶子节点有哪些，以及它们是如何链接的。特别说明一下这种索引类型的特点。';

        await runAIRequest(
            prompt,
            contextStr,
            isPrimary ? CLUSTERED_SYSTEM_INSTRUCTION : SECONDARY_SYSTEM_INSTRUCTION,
            '',
            '请求出错，请检查设置中的 API 配置是否正确。'
        );
    };

    const handleNodeClick = async (nodeAttrs: any) => {
        if (nodeAttrs.isLeaf) {
            // 1. Check if Key exists locally
            if (!requireApiKeyOrPrompt('请先配置您的 API Key 以使用 AI 功能。')) return;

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
            const nodeDataStr = serializeWithLimit(sanitizedNodeAttrs);
            const prompt = `
              用户点击了 ${isPrimary ? '聚簇索引 (Primary Key)' : '非聚簇索引 (Secondary Index)'} 的一个叶子节点。
              数据: ${nodeAttrs.keys.join(', ')}
              
              请解释：
              1. 为什么这些数据被聚集在这个节点？
              2. ${isPrimary ? '为什么聚簇索引的叶子节点包含完整行数据？' : '为什么非聚簇索引的叶子节点只包含索引键和主键(PK)？什么是回表(Row Lookup)？'}
              3. 这种结构对查询性能的影响。
            `;

            await runAIRequest(
                prompt,
                `选中的叶子节点详情:\n${nodeDataStr}`,
                isPrimary ? CLUSTERED_SYSTEM_INSTRUCTION : SECONDARY_SYSTEM_INSTRUCTION,
                '正在分析选中的叶子节点数据...',
                '无法分析该节点。请检查 API 配置。'
            );
        }
    };

    return (
        <div className="min-h-screen lg:h-screen lg:overflow-hidden flex flex-col text-gray-800 font-sans">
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
                        className={`p-2 rounded-lg transition-all ${isApiKeyMissing ? 'text-red-500 bg-red-50 animate-pulse' : 'text-gray-500 hover:text-indigo-600 hover:bg-indigo-50'}`}
                        title="AI 设置"
                    >
                        <Settings className="w-5 h-5" />
                    </button>
                </div>
            </header>

            {/* Main Content */}
            <main className="flex-1 min-h-0 overflow-hidden flex flex-col lg:flex-row bg-slate-50/50">

                {/* Left Sidebar: Data & Controls */}
                <aside className="w-full lg:w-80 bg-white p-4 border-r border-gray-200 lg:h-full lg:min-h-0 overflow-y-auto shrink-0 flex flex-col gap-4 shadow-[4px_0_24px_rgba(0,0,0,0.02)] z-0">
                    <div className="max-h-[420px] lg:max-h-[48%] min-h-[260px] flex flex-col shrink-0">
                        <DataTable
                            data={data}
                            onAdd={handleAddRow}
                            onDelete={handleDeleteRow}
                        />
                    </div>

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
                        {isApiKeyMissing && (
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
                <section className="flex-1 min-h-0 p-4 lg:p-8 overflow-hidden flex flex-col bg-slate-50 relative">

                    {viewMode === 'ddl' ? (
                        <div className="w-full max-w-4xl mx-auto bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex flex-col max-h-full">
                            <div className="bg-gray-800 px-4 py-3 border-b border-gray-700 flex items-center gap-2">
                                <div className="flex gap-1.5">
                                    <div className="w-3 h-3 rounded-full bg-red-500"></div>
                                    <div className="w-3 h-3 rounded-full bg-yellow-500"></div>
                                    <div className="w-3 h-3 rounded-full bg-green-500"></div>
                                </div>
                                <span className="ml-4 text-xs font-mono text-gray-400">schema.sql</span>
                            </div>
                            <div className="p-6 bg-[#1e1e1e] text-gray-300 font-mono text-sm overflow-auto">
                                <pre>{ddlSql}</pre>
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

                            <div className="flex-1 min-h-[400px] lg:min-h-0">
                                <TreeVisualizer
                                    key={viewMode}
                                    root={viewMode === 'clustered' ? pkTree.root : secTree.root}
                                    onNodeClick={handleNodeClick}
                                    indexType={viewMode === 'clustered' ? 'primary' : 'secondary'}
                                />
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
