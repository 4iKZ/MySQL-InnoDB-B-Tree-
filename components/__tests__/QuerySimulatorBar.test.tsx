// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import QuerySimulatorBar, { type QueryHighlightState } from '../QuerySimulatorBar';
import { BPlusTree } from '../../utils/bPlusTreeLogic';
import type { TableRow } from '../../types';

afterEach(() => {
  cleanup();
});

const SAMPLE_ROWS: TableRow[] = [
  { id: 5, name: 'Alice', age: 25 },
  { id: 10, name: 'Bob', age: 30 },
  { id: 15, name: 'Charlie', age: 25 },
  { id: 20, name: 'Diana', age: 22 },
  { id: 25, name: 'Ethan', age: 35 },
  { id: 30, name: 'Fiona', age: 25 },
];

const buildTrees = () => ({
  pkTree: BPlusTree.fromRows(SAMPLE_ROWS, r => r.id, { uniqueKeys: true, order: 4 }),
  secTree: BPlusTree.fromRows(SAMPLE_ROWS, r => r.age, { uniqueKeys: false, order: 4 }),
});

describe('QuerySimulatorBar', () => {
  it('runs primary key exact search and emits primary highlights', () => {
    const { pkTree, secTree } = buildTrees();
    const onHighlightChange = vi.fn();

    render(
      <QuerySimulatorBar
        viewMode="clustered"
        pkTree={pkTree}
        secTree={secTree}
        splitView={false}
        onSplitViewChange={vi.fn()}
        onHighlightChange={onHighlightChange}
      />
    );

    fireEvent.change(screen.getByLabelText('ID 查询键'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: '主键查询' }));

    expect(screen.getByText('命中 1 条')).toBeInTheDocument();
    expect(screen.getByText(/逻辑读: \d+ 页/)).toBeInTheDocument();
    expect(onHighlightChange).toHaveBeenCalled();

    const lastCall = onHighlightChange.mock.calls[
      onHighlightChange.mock.calls.length - 1
    ][0] as QueryHighlightState;
    expect(lastCall.highlightedPrimaryIds.length).toBeGreaterThan(0);
    expect(lastCall.highlightedSecondaryIds).toEqual([]);
    expect(lastCall.matchedKeys).toEqual([10]);
  });

  it('shows back-to-table I/O and covering index comparison badge in secondary lookup', () => {
    const { pkTree, secTree } = buildTrees();
    const onHighlightChange = vi.fn();
    const onSplitViewChange = vi.fn();

    render(
      <QuerySimulatorBar
        viewMode="secondary"
        pkTree={pkTree}
        secTree={secTree}
        splitView={false}
        onSplitViewChange={onSplitViewChange}
        onHighlightChange={onHighlightChange}
      />
    );

    fireEvent.change(screen.getByLabelText('Age 查询键'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: '回表查询' }));

    expect(screen.getByText('命中 3 条')).toBeInTheDocument();
    expect(screen.getByText(/回表读: \d+ 页/)).toBeInTheDocument();
    expect(screen.getByTestId('covering-index-badge')).toHaveTextContent('覆盖索引免回表');

    fireEvent.click(screen.getByRole('button', { name: '双树分屏对比' }));
    expect(onSplitViewChange).toHaveBeenCalledWith(true);
  });

  it('steps forward, backward, and resets with activeNodeId and tree updates', () => {
    const { pkTree, secTree } = buildTrees();
    const onHighlightChange = vi.fn();

    render(
      <QuerySimulatorBar
        viewMode="secondary"
        pkTree={pkTree}
        secTree={secTree}
        splitView={false}
        onSplitViewChange={vi.fn()}
        onHighlightChange={onHighlightChange}
      />
    );

    fireEvent.change(screen.getByLabelText('Age 查询键'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: '回表查询' }));

    const nextBtn = screen.getByRole('button', { name: '下一步' });
    const prevBtn = screen.getByRole('button', { name: '上一步' });
    const resetBtn = screen.getByRole('button', { name: '重置' });

    fireEvent.click(nextBtn);
    const step1 = onHighlightChange.mock.calls[
      onHighlightChange.mock.calls.length - 1
    ][0] as QueryHighlightState;
    expect(step1.activeTree).toBe('secondary');
    expect(step1.activeNodeId).toBeTruthy();
    expect(screen.getByTestId('active-trace-step')).toBeInTheDocument();

    // Advance until we reach a back-to-table step on the primary tree
    let sawPrimary = false;
    for (let i = 0; i < 10; i++) {
      if (nextBtn.hasAttribute('disabled')) break;
      fireEvent.click(nextBtn);
      const state = onHighlightChange.mock.calls[
        onHighlightChange.mock.calls.length - 1
      ][0] as QueryHighlightState;
      if (state.activeTree === 'primary') {
        sawPrimary = true;
        break;
      }
    }
    expect(sawPrimary).toBe(true);

    fireEvent.click(prevBtn);
    const afterPrev = onHighlightChange.mock.calls[
      onHighlightChange.mock.calls.length - 1
    ][0] as QueryHighlightState;
    expect(afterPrev.activeNodeId).toBeTruthy();

    fireEvent.click(resetBtn);
    const afterReset = onHighlightChange.mock.calls[
      onHighlightChange.mock.calls.length - 1
    ][0] as QueryHighlightState;
    expect(afterReset.activeNodeId).toBeNull();
    expect(afterReset.activeTree).toBeNull();
    expect(afterReset.highlightedSecondaryIds.length).toBeGreaterThan(0);
    expect(afterReset.highlightedPrimaryIds.length).toBeGreaterThan(0);
  });
});
