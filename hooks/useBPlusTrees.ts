import { useState, useRef, useMemo, useCallback } from 'react';
import { BPlusTree } from '../utils/bPlusTreeLogic';
import type { ToastVariant } from '../components/Toast';
import type {
  OrderOption,
  PresetScenario,
  TableRow,
  TreeMutationEvent,
  TreeStats,
} from '../types';

export const INITIAL_DATA: TableRow[] = [
  { id: 5, name: 'Alice', age: 25 },
  { id: 10, name: 'Bob', age: 30 },
  { id: 15, name: 'Charlie', age: 22 },
];

export const DEFAULT_ORDER: OrderOption = 4;
export const MAX_HISTORY = 50;

export interface TreeLastMutation {
  primary: TreeMutationEvent[];
  secondary: TreeMutationEvent[];
  version: number;
}

interface TreeSnapshot {
  order: OrderOption;
  data: TableRow[];
  pkTree: BPlusTree;
  secTree: BPlusTree;
}

interface TreesState {
  present: TreeSnapshot;
  past: TreeSnapshot[];
  future: TreeSnapshot[];
  lastMutation: TreeLastMutation;
}

export interface UseBPlusTreesOptions {
  initialRows?: TableRow[];
  initialOrder?: OrderOption;
  onNotify?: (message: string, variant?: ToastVariant) => void;
}

export interface UseBPlusTreesResult {
  order: OrderOption;
  data: TableRow[];
  pkTree: BPlusTree;
  secTree: BPlusTree;
  pkStats: TreeStats;
  secStats: TreeStats;
  lastMutation: TreeLastMutation;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  addRow: (row: TableRow) => boolean;
  deleteRow: (id: number) => boolean;
  applyPreset: (preset: PresetScenario) => void;
  setOrder: (nextOrder: OrderOption) => void;
}

function buildSnapshot(rows: TableRow[], order: OrderOption): TreeSnapshot {
  const clonedRows = rows.map(row => ({ ...row }));
  return {
    order,
    data: clonedRows,
    pkTree: BPlusTree.fromRows(clonedRows, r => r.id, { uniqueKeys: true, order }),
    secTree: BPlusTree.fromRows(clonedRows, r => r.age, { uniqueKeys: false, order }),
  };
}

function pushHistory(past: TreeSnapshot[], snapshot: TreeSnapshot): TreeSnapshot[] {
  const next = [...past, snapshot];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export function useBPlusTrees(options: UseBPlusTreesOptions = {}): UseBPlusTreesResult {
  const { initialRows = INITIAL_DATA, initialOrder = DEFAULT_ORDER, onNotify } = options;

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const initialStateRef = useRef<TreesState | null>(null);
  if (initialStateRef.current === null) {
    initialStateRef.current = {
      present: buildSnapshot(initialRows, initialOrder),
      past: [],
      future: [],
      lastMutation: { primary: [], secondary: [], version: 0 },
    };
  }

  const [state, setState] = useState<TreesState>(initialStateRef.current);
  const stateRef = useRef<TreesState>(state);
  stateRef.current = state;

  const commit = useCallback((next: TreesState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const addRow = useCallback(
    (row: TableRow): boolean => {
      if (!Number.isFinite(row.id) || !Number.isFinite(row.age)) {
        onNotifyRef.current?.('ID 和 Age 必须是有限数值。', 'error');
        return false;
      }

      const prev = stateRef.current;
      if (prev.present.data.some(r => r.id === row.id)) {
        onNotifyRef.current?.('ID 必须唯一。', 'error');
        return false;
      }

      const rowCopy: TableRow = { ...row };
      const nextPkTree = prev.present.pkTree.clone();
      const nextSecTree = prev.present.secTree.clone();
      const pkMutation = nextPkTree.insertWithEvents(rowCopy);
      const secMutation = nextSecTree.insertWithEvents(rowCopy);

      commit({
        present: {
          order: prev.present.order,
          data: [...prev.present.data, rowCopy],
          pkTree: nextPkTree,
          secTree: nextSecTree,
        },
        past: pushHistory(prev.past, prev.present),
        future: [],
        lastMutation: {
          primary: pkMutation.events,
          secondary: secMutation.events,
          version: prev.lastMutation.version + 1,
        },
      });
      return true;
    },
    [commit]
  );

  const deleteRow = useCallback(
    (id: number): boolean => {
      const prev = stateRef.current;
      const targetRow = prev.present.data.find(r => r.id === id);
      if (!targetRow) {
        return false;
      }

      const nextPkTree = prev.present.pkTree.clone();
      const nextSecTree = prev.present.secTree.clone();
      const pkMutation = nextPkTree.deleteWithEvents(targetRow.id, targetRow);
      const secMutation = nextSecTree.deleteWithEvents(targetRow.age, targetRow);

      commit({
        present: {
          order: prev.present.order,
          data: prev.present.data.filter(r => r.id !== id),
          pkTree: nextPkTree,
          secTree: nextSecTree,
        },
        past: pushHistory(prev.past, prev.present),
        future: [],
        lastMutation: {
          primary: pkMutation.events,
          secondary: secMutation.events,
          version: prev.lastMutation.version + 1,
        },
      });
      return true;
    },
    [commit]
  );

  const setOrder = useCallback(
    (nextOrder: OrderOption) => {
      const prev = stateRef.current;
      if (prev.present.order === nextOrder) {
        return;
      }

      commit({
        present: buildSnapshot(prev.present.data, nextOrder),
        past: pushHistory(prev.past, prev.present),
        future: [],
        lastMutation: {
          primary: [],
          secondary: [],
          version: prev.lastMutation.version + 1,
        },
      });
    },
    [commit]
  );

  const applyPreset = useCallback(
    (preset: PresetScenario) => {
      const prev = stateRef.current;
      const nextOrder: OrderOption = preset.recommendedOrder ?? prev.present.order;

      commit({
        present: buildSnapshot(preset.rows, nextOrder),
        past: pushHistory(prev.past, prev.present),
        future: [],
        lastMutation: {
          primary: [],
          secondary: [],
          version: prev.lastMutation.version + 1,
        },
      });
    },
    [commit]
  );

  const undo = useCallback(() => {
    const prev = stateRef.current;
    if (prev.past.length === 0) {
      return;
    }
    const previousSnapshot = prev.past[prev.past.length - 1];
    const nextPast = prev.past.slice(0, -1);
    const nextFuture = [prev.present, ...prev.future].slice(0, MAX_HISTORY);

    commit({
      present: previousSnapshot,
      past: nextPast,
      future: nextFuture,
      lastMutation: {
        primary: [],
        secondary: [],
        version: prev.lastMutation.version + 1,
      },
    });
  }, [commit]);

  const redo = useCallback(() => {
    const prev = stateRef.current;
    if (prev.future.length === 0) {
      return;
    }
    const nextSnapshot = prev.future[0];
    const nextFuture = prev.future.slice(1);

    commit({
      present: nextSnapshot,
      past: pushHistory(prev.past, prev.present),
      future: nextFuture,
      lastMutation: {
        primary: [],
        secondary: [],
        version: prev.lastMutation.version + 1,
      },
    });
  }, [commit]);

  const pkStats = useMemo(() => state.present.pkTree.getStats(), [state.present.pkTree]);
  const secStats = useMemo(() => state.present.secTree.getStats(), [state.present.secTree]);

  return {
    order: state.present.order,
    data: state.present.data,
    pkTree: state.present.pkTree,
    secTree: state.present.secTree,
    pkStats,
    secStats,
    lastMutation: state.lastMutation,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    undo,
    redo,
    addRow,
    deleteRow,
    applyPreset,
    setOrder,
  };
}
