import React, { useMemo, useState } from 'react';
import { PresetScenario, TableRow } from '../types';
import { Plus, Trash2, Database, Dices, Undo2, Redo2, Sparkles } from 'lucide-react';

export interface DataTableProps {
  data: TableRow[];
  onAdd: (row: TableRow) => boolean;
  onDelete: (id: number) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  presets?: PresetScenario[];
  activePresetId?: string | null;
  onApplyPreset?: (preset: PresetScenario) => void;
}

const STRICT_INTEGER_PATTERN = /^[+-]?\d+$/;
const MIN_AGE = 0;
const MAX_AGE = 150;

const parseStrictSafeInteger = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (!STRICT_INTEGER_PATTERN.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
};

const DataTable: React.FC<DataTableProps> = ({
  data,
  onAdd,
  onDelete,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  presets,
  activePresetId = null,
  onApplyPreset,
}) => {
  const [newId, setNewId] = useState<string>('');
  const [newName, setNewName] = useState<string>('');
  const [newAge, setNewAge] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const sortedData = useMemo(() => [...data].sort((a, b) => a.id - b.id), [data]);
  const activePreset = useMemo(
    () => presets?.find(p => p.id === activePresetId) ?? null,
    [presets, activePresetId]
  );

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();

    const idNum = parseStrictSafeInteger(newId);
    if (idNum === null) {
      setError('ID 必须是安全整数（不支持小数或科学计数法）。');
      return;
    }

    const trimmedName = newName.trim();
    if (!trimmedName) {
      setError('Name 不能为空或纯空格。');
      return;
    }

    const ageNum = parseStrictSafeInteger(newAge);
    if (ageNum === null || ageNum < MIN_AGE || ageNum > MAX_AGE) {
      setError(`Age 必须是 ${MIN_AGE} 到 ${MAX_AGE} 之间的整数。`);
      return;
    }

    const added = onAdd({ id: idNum, name: trimmedName, age: ageNum });
    if (added) {
      setNewId('');
      setNewName('');
      setNewAge('');
      setError(null);
    } else {
      setError('插入失败，ID 必须唯一。');
    }
  };

  const handleRandomInsert = () => {
    const names = [
      'Alice', 'Bob', 'Charlie', 'David', 'Eve', 'Frank', 'Grace',
      'Hannah', 'Isaac', 'Jack', 'Kathy', 'Leo', 'Mia', 'Nathan', 'Oscar',
    ];

    let id = 0;
    let attempts = 0;
    const maxId = data.length > 0 ? Math.max(...data.map(r => r.id)) : 0;

    do {
      id = Math.floor(Math.random() * 999) + 1;
      attempts++;
    } while (data.some(r => r.id === id) && attempts < 100);

    if (attempts >= 100) {
      const offset = Math.floor(Math.random() * 100) + 1;
      id = maxId + offset;
    }

    const name = names[Math.floor(Math.random() * names.length)];
    const age = Math.floor(Math.random() * 43) + 18; // 18-60

    if (onAdd({ id, name, age })) {
      setError(null);
    }
  };

  const showHistoryControls = Boolean(onUndo || onRedo);
  const showPresets = Boolean(presets && presets.length > 0 && onApplyPreset);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-gray-200 dark:border-slate-700 flex flex-col h-full min-h-0 transition-colors">
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/70 rounded-t-xl flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Database className="w-4 h-4 text-gray-600 dark:text-slate-400 shrink-0" />
          <h3 className="font-semibold text-sm text-gray-800 dark:text-slate-100 truncate">
            表数据 (users)
          </h3>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {showHistoryControls && (
            <>
              <button
                type="button"
                onClick={onUndo}
                disabled={!canUndo}
                title="撤销 (Undo)"
                aria-label="撤销"
                className="p-1.5 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onRedo}
                disabled={!canRedo}
                title="重做 (Redo)"
                aria-label="重做"
                className="p-1.5 rounded-lg border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleRandomInsert}
            className="text-xs bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 hover:bg-gray-50 dark:hover:bg-slate-800 hover:text-indigo-600 dark:hover:text-indigo-400 text-gray-600 dark:text-slate-300 px-2 py-1.5 rounded-lg flex items-center gap-1 transition-all shadow-sm font-medium"
            title="随机生成一条数据"
          >
            <Dices className="w-3.5 h-3.5" />
            <span>随机</span>
          </button>
        </div>
      </div>

      {/* Teaching Presets */}
      {showPresets && presets && onApplyPreset && (
        <div className="px-3 py-2 border-b border-gray-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 shrink-0 space-y-1.5">
          <div className="flex items-center gap-1 text-[11px] font-semibold text-gray-500 dark:text-slate-400">
            <Sparkles className="w-3 h-3 text-indigo-500 dark:text-indigo-400" />
            <span>教学预设场景</span>
          </div>
          <div className="flex flex-col gap-1">
            {presets.map(preset => {
              const isActive = preset.id === activePresetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={isActive}
                  title={preset.description}
                  onClick={() => {
                    setError(null);
                    onApplyPreset(preset);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] leading-snug transition-colors ${
                    isActive
                      ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-300 dark:border-indigo-500/60 text-indigo-700 dark:text-indigo-200 font-medium'
                      : 'bg-white dark:bg-slate-800/70 border-gray-200 dark:border-slate-700 text-gray-600 dark:text-slate-300 hover:border-indigo-300 dark:hover:border-indigo-500/50 hover:text-indigo-600 dark:hover:text-indigo-300'
                  }`}
                >
                  {preset.name}
                </button>
              );
            })}
          </div>
          {activePreset?.hint && (
            <p className="text-[10px] leading-relaxed text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 rounded-md px-2 py-1">
              {activePreset.hint}
            </p>
          )}
        </div>
      )}

      {/* Scrollable List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-0">
        <table className="w-full text-sm text-left">
          <thead className="text-[11px] text-gray-500 dark:text-slate-400 uppercase bg-gray-50 dark:bg-slate-800 sticky top-0 z-[1]">
            <tr>
              <th className="px-3 py-2">ID (PK)</th>
              <th className="px-3 py-2">Name</th>
              <th className="px-2 py-2">Age</th>
              <th className="px-2 py-2 text-right">操作</th>
            </tr>
          </thead>
          <tbody>
            {data.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-gray-400 dark:text-slate-500 italic text-xs">
                  暂无数据。请添加记录。
                </td>
              </tr>
            ) : (
              sortedData.map(row => (
                <tr
                  key={row.id}
                  className="border-b border-gray-50 dark:border-slate-800 hover:bg-gray-50/70 dark:hover:bg-slate-800/60 transition-colors"
                >
                  <td className="px-3 py-2 font-mono font-medium text-indigo-600 dark:text-indigo-400">
                    {row.id}
                  </td>
                  <td className="px-3 py-2 text-gray-700 dark:text-slate-200 truncate max-w-[96px]" title={row.name}>
                    {row.name}
                  </td>
                  <td className="px-2 py-2 font-mono text-gray-500 dark:text-slate-400">
                    {row.age}
                  </td>
                  <td className="px-2 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onDelete(row.id)}
                      className="p-1 text-gray-400 dark:text-slate-500 hover:text-red-500 dark:hover:text-red-400 transition-colors rounded-full hover:bg-red-50 dark:hover:bg-red-950/50"
                      title="删除行"
                      aria-label={`删除 ID 为 ${row.id} 的记录`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Input Form */}
      <div className="p-3 border-t border-gray-100 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-800/40 rounded-b-xl shrink-0">
        <form onSubmit={handleAdd} noValidate className="flex flex-col gap-2">
          <div className="flex gap-1.5">
            <input
              type="number"
              placeholder="ID"
              aria-label="ID"
              value={newId}
              onChange={e => {
                setNewId(e.target.value);
                if (error) setError(null);
              }}
              className="w-1/4 rounded-lg border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 border p-1.5 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <input
              type="text"
              placeholder="Name"
              aria-label="Name"
              value={newName}
              onChange={e => {
                setNewName(e.target.value);
                if (error) setError(null);
              }}
              className="w-1/2 rounded-lg border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 border p-1.5 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
            />
            <input
              type="number"
              placeholder="Age"
              aria-label="Age"
              value={newAge}
              onChange={e => {
                setNewAge(e.target.value);
                if (error) setError(null);
              }}
              className="w-1/4 rounded-lg border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 border p-1.5 text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
          {error && (
            <p
              role="alert"
              className="text-xs text-red-600 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/60 rounded-md px-2.5 py-1.5"
            >
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={!newId || !newName || !newAge}
            className="w-full bg-indigo-600 dark:bg-indigo-500 text-white rounded-lg py-1.5 text-xs font-medium hover:bg-indigo-700 dark:hover:bg-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            插入数据 (Insert)
          </button>
        </form>
      </div>
    </div>
  );
};

const MemoizedDataTable = React.memo(DataTable);
MemoizedDataTable.displayName = 'DataTable';

export default MemoizedDataTable;
