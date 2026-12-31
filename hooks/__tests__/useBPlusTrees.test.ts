// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBPlusTrees, INITIAL_DATA, MAX_HISTORY } from '../useBPlusTrees';
import { PRESET_SCENARIOS } from '../../utils/presets';

describe('useBPlusTrees', () => {
  it('使用默认阶数与初始数据初始化双树与统计信息', () => {
    const { result } = renderHook(() => useBPlusTrees());

    expect(result.current.order).toBe(4);
    expect(result.current.data).toEqual(INITIAL_DATA);
    expect(result.current.pkStats.order).toBe(4);
    expect(result.current.pkStats.totalKeys).toBe(INITIAL_DATA.length);
    expect(result.current.secStats.totalKeys).toBe(INITIAL_DATA.length);
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.lastMutation.version).toBe(0);
  });

  it('支持增删行、拦截重复 ID 与非有限数值，并记录变更事件', () => {
    const onNotify = vi.fn();
    const { result } = renderHook(() => useBPlusTrees({ onNotify }));

    let dupOk = true;
    act(() => {
      dupOk = result.current.addRow({ id: 5, name: 'Dup', age: 20 });
    });
    expect(dupOk).toBe(false);
    expect(onNotify).toHaveBeenCalledWith('ID 必须唯一。', 'error');
    expect(result.current.data.length).toBe(INITIAL_DATA.length);

    let nanOk = true;
    act(() => {
      nanOk = result.current.addRow({ id: NaN, name: 'Bad', age: 20 });
    });
    expect(nanOk).toBe(false);
    expect(onNotify).toHaveBeenCalledWith('ID 和 Age 必须是有限数值。', 'error');

    // Consecutive synchronous addRow calls should both commit and trigger a leaf split at 4th key
    act(() => {
      expect(result.current.addRow({ id: 20, name: 'David', age: 25 })).toBe(true);
      expect(result.current.addRow({ id: 25, name: 'Eva', age: 25 })).toBe(true);
    });
    expect(result.current.data.length).toBe(INITIAL_DATA.length + 2);
    expect(result.current.lastMutation.version).toBe(2);
    expect(result.current.lastMutation.primary.some(e => e.kind === 'insert')).toBe(true);
    expect(result.current.pkTree.search(20).found).toBe(true);
    expect(result.current.pkTree.search(25).found).toBe(true);

    act(() => {
      expect(result.current.deleteRow(25)).toBe(true);
      expect(result.current.deleteRow(999)).toBe(false);
    });
    expect(result.current.data.length).toBe(INITIAL_DATA.length + 1);
    expect(result.current.pkTree.search(25).found).toBe(false);
    expect(result.current.lastMutation.primary.some(e => e.kind === 'delete')).toBe(true);
  });

  it('Undo / Redo 支持完整往返与新变更清空 redo 栈', () => {
    const { result } = renderHook(() => useBPlusTrees());

    act(() => {
      result.current.addRow({ id: 100, name: 'U100', age: 40 });
    });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.data.some(r => r.id === 100)).toBe(true);

    act(() => {
      result.current.undo();
    });
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    expect(result.current.data).toEqual(INITIAL_DATA);
    expect(result.current.pkTree.search(100).found).toBe(false);

    act(() => {
      result.current.redo();
    });
    expect(result.current.canUndo).toBe(true);
    expect(result.current.canRedo).toBe(false);
    expect(result.current.data.some(r => r.id === 100)).toBe(true);

    // Undo then apply a new change -> future/redo cleared
    act(() => {
      result.current.undo();
      result.current.addRow({ id: 200, name: 'U200', age: 28 });
    });
    expect(result.current.canRedo).toBe(false);
    expect(result.current.pkTree.search(200).found).toBe(true);
  });

  it('超过 50 步历史后最多仅保留 50 步撤销快照', () => {
    const { result } = renderHook(() => useBPlusTrees({ initialRows: [] }));
    const totalInserts = MAX_HISTORY + 10;

    act(() => {
      for (let i = 1; i <= totalInserts; i++) {
        result.current.addRow({ id: i, name: `R${i}`, age: 20 + (i % 10) });
      }
    });
    expect(result.current.data.length).toBe(totalInserts);

    let steps = 0;
    while (result.current.canUndo) {
      act(() => {
        result.current.undo();
      });
      steps++;
    }
    expect(steps).toBe(MAX_HISTORY);
    expect(result.current.data.length).toBe(totalInserts - MAX_HISTORY);

    let redoSteps = 0;
    while (result.current.canRedo) {
      act(() => {
        result.current.redo();
      });
      redoSteps++;
    }
    expect(redoSteps).toBe(MAX_HISTORY);
    expect(result.current.data.length).toBe(totalInserts);
  });

  it('切换 Order 3 / 4 / 5 重建双树并保持数据与统计同步', () => {
    const seqPreset = PRESET_SCENARIOS.find(p => p.id === 'sequential-15')!;
    const { result } = renderHook(() =>
      useBPlusTrees({ initialRows: seqPreset.rows, initialOrder: 4 })
    );

    // Setting the same order should not push a history entry
    act(() => {
      result.current.setOrder(4);
    });
    expect(result.current.canUndo).toBe(false);

    act(() => {
      result.current.setOrder(3);
    });
    expect(result.current.order).toBe(3);
    expect(result.current.pkStats.order).toBe(3);
    expect(result.current.secStats.order).toBe(3);
    expect(result.current.data.length).toBe(15);
    expect(result.current.canUndo).toBe(true);
    const heightAtOrder3 = result.current.pkStats.height;

    act(() => {
      result.current.setOrder(5);
    });
    expect(result.current.order).toBe(5);
    expect(result.current.pkStats.order).toBe(5);
    expect(result.current.pkStats.height).toBeLessThanOrEqual(heightAtOrder3);
    expect(result.current.data.length).toBe(15);

    // Undo restores order=3
    act(() => {
      result.current.undo();
    });
    expect(result.current.order).toBe(3);
    expect(result.current.pkStats.order).toBe(3);
  });

  it('应用教学预设会更新数据、推荐阶数并支持撤销恢复', () => {
    const { result } = renderHook(() => useBPlusTrees({ initialOrder: 5 }));
    const mergePreset = PRESET_SCENARIOS.find(p => p.id === 'three-level-merge')!;

    act(() => {
      result.current.applyPreset(mergePreset);
    });
    expect(result.current.data).toEqual(mergePreset.rows);
    expect(result.current.order).toBe(4);
    expect(result.current.pkStats.height).toBeGreaterThanOrEqual(3);
    expect(result.current.canUndo).toBe(true);

    act(() => {
      result.current.undo();
    });
    expect(result.current.data).toEqual(INITIAL_DATA);
    expect(result.current.order).toBe(5);
  });
});
