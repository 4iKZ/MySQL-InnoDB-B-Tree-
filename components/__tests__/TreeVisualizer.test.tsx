// @vitest-environment happy-dom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import TreeVisualizer, { TreeMutationEvent } from '../TreeVisualizer';
import { BPlusTree } from '../../utils/bPlusTreeLogic';
import { TableRow } from '../../types';

const SAMPLE_ROWS: TableRow[] = [
  { id: 10, name: 'Alice', age: 25 },
  { id: 20, name: 'Bob', age: 30 },
  { id: 30, name: 'Charlie', age: 25 },
  { id: 40, name: 'Diana', age: 35 },
  { id: 50, name: 'Evan', age: 28 },
  { id: 60, name: 'Fiona', age: 32 },
  { id: 70, name: 'Grace', age: 40 },
  { id: 80, name: 'Henry', age: 22 },
];

const buildClusteredTree = (rows: TableRow[] = SAMPLE_ROWS, order = 4): BPlusTree => {
  const tree = new BPlusTree(row => row.id, { uniqueKeys: true, order });
  rows.forEach(row => tree.insert(row));
  return tree;
};

const buildSecondaryTree = (rows: TableRow[] = SAMPLE_ROWS, order = 4): BPlusTree => {
  const tree = new BPlusTree(row => row.age, { uniqueKeys: false, order });
  rows.forEach(row => tree.insert(row));
  return tree;
};

beforeEach(() => {
  // Ensure clean timers and mocks between tests
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('TreeVisualizer (pure SVG)', () => {
  it('renders multi-level clustered and secondary trees with zero foreignObject elements', () => {
    const pkTree = buildClusteredTree();
    const { container, rerender } = render(
      <TreeVisualizer root={pkTree.root} indexType="primary" />
    );

    expect(pkTree.root.isLeaf).toBe(false);
    expect(container.querySelectorAll('foreignObject')).toHaveLength(0);
    expect(screen.getByText('Alice, 25', { selector: 'text' })).toBeInTheDocument();
    expect(screen.getByText('Alice, 25', { selector: 'title' })).toBeInTheDocument();
    expect(screen.getByText('Clustered Index (PK: ID)')).toBeInTheDocument();

    const secTree = buildSecondaryTree();
    rerender(<TreeVisualizer root={secTree.root} indexType="secondary" />);

    expect(secTree.root.isLeaf).toBe(false);
    expect(container.querySelectorAll('foreignObject')).toHaveLength(0);
    expect(screen.getByText('PK: 10', { selector: 'text' })).toBeInTheDocument();
    expect(screen.getByText('PK: 10', { selector: 'title' })).toBeInTheDocument();
    expect(screen.getByText('Secondary Index (Key: Age)')).toBeInTheDocument();
  });

  it('shows Page ID, non-leaf route interval labels (< and >=), and leaf prev ⇄ next badges', () => {
    const pkTree = buildClusteredTree();
    const { container } = render(<TreeVisualizer root={pkTree.root} indexType="primary" />);

    // Root Page ID and at least one child Page ID
    expect(container.textContent).toContain(pkTree.root.id);
    expect(container.textContent).toContain(pkTree.root.children[0].id);

    // Non-leaf route interval labels
    const rangeLabels = screen.getAllByTestId('range-label').map(el => el.textContent?.trim() ?? '');
    expect(rangeLabels.length).toBeGreaterThanOrEqual(2);
    expect(rangeLabels.some(label => label.startsWith('< '))).toBe(true);
    expect(rangeLabels.some(label => label.startsWith('>= '))).toBe(true);
    expect(rangeLabels.some(label => label.startsWith('[') && label.endsWith(')'))).toBe(true);

    // Leaf doubly-linked list badge
    expect(container.textContent).toContain('prev ⇄ next');
  });

  it('renders fallback stats (Height, Pages, Fill) when stats prop is omitted', () => {
    const pkTree = buildClusteredTree();
    render(<TreeVisualizer root={pkTree.root} indexType="primary" />);

    expect(screen.getByText('Height')).toBeInTheDocument();
    expect(screen.getByText('Pages')).toBeInTheDocument();
    expect(screen.getByText('Fill')).toBeInTheDocument();
  });

  it('applies highlighted, active, matched, and mutation attributes plus transient mutation summary', () => {
    vi.useFakeTimers();
    const pkTree = buildClusteredTree();
    const search = pkTree.search(30);
    expect(search.found).toBe(true);

    const leafNodeId = search.visitedNodeIds[search.visitedNodeIds.length - 1];
    const mutationEvents: TreeMutationEvent[] = [
      {
        kind: 'split',
        nodeIds: [pkTree.root.id],
        keys: [40],
        summary: `节点 ${pkTree.root.id} 触发分裂`,
      },
      {
        kind: 'insert',
        nodeIds: [leafNodeId],
        keys: [30],
        summary: '插入键值 30',
      },
    ];

    const { container } = render(
      <TreeVisualizer
        root={pkTree.root}
        indexType="primary"
        highlightedNodeIds={search.visitedNodeIds}
        activeNodeId={leafNodeId}
        matchedKeys={[30]}
        mutationEvents={mutationEvents}
        mutationVersion={1}
      />
    );

    // Highlighted nodes & link path
    for (const nodeId of search.visitedNodeIds) {
      const nodeEl = container.querySelector(`g[data-node-id="${nodeId}"]`);
      expect(nodeEl).toHaveAttribute('data-highlighted', 'true');
    }
    expect(container.querySelectorAll('path[data-highlighted="true"]').length).toBeGreaterThanOrEqual(1);

    // Active step node
    expect(container.querySelector(`g[data-node-id="${leafNodeId}"]`)).toHaveAttribute(
      'data-active',
      'true'
    );

    // Matched leaf key slot
    expect(container.querySelectorAll('g[data-matched="true"]').length).toBeGreaterThanOrEqual(1);

    // Mutation markers and summary badge
    expect(container.querySelector(`g[data-node-id="${pkTree.root.id}"]`)).toHaveAttribute(
      'data-mutation',
      'split'
    );
    expect(container.querySelector(`g[data-node-id="${leafNodeId}"]`)).toHaveAttribute(
      'data-mutation',
      'insert'
    );
    expect(screen.getByTestId('mutation-summary')).toHaveTextContent(`节点 ${pkTree.root.id} 触发分裂`);
    expect(screen.getByTestId('mutation-summary')).toHaveTextContent('插入键值 30');

    // Summary badge and mutation highlights clear after 3.5s
    act(() => {
      vi.advanceTimersByTime(3600);
    });
    expect(screen.queryByTestId('mutation-summary')).not.toBeInTheDocument();
    expect(container.querySelector(`g[data-node-id="${pkTree.root.id}"]`)).not.toHaveAttribute(
      'data-mutation'
    );
  });

  it('toggles detail / compact mode and updates rendered leaf payload visibility', () => {
    const pkTree = buildClusteredTree();
    const onDisplayModeChange = vi.fn();

    render(
      <TreeVisualizer
        root={pkTree.root}
        indexType="primary"
        onDisplayModeChange={onDisplayModeChange}
      />
    );

    expect(screen.getByText('Alice, 25', { selector: 'text' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '紧凑' }));
    expect(onDisplayModeChange).toHaveBeenCalledWith('compact');
    expect(screen.queryByText('Alice, 25', { selector: 'text' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '详情' }));
    expect(onDisplayModeChange).toHaveBeenCalledWith('detail');
    expect(screen.getByText('Alice, 25', { selector: 'text' })).toBeInTheDocument();
  });

  it('shows Order 3 | 4 | 5 buttons only when onOrderChange is provided and fires callbacks', () => {
    const pkTree = buildClusteredTree();
    const { rerender } = render(<TreeVisualizer root={pkTree.root} indexType="primary" />);

    expect(screen.queryByRole('group', { name: 'B+树阶数' })).not.toBeInTheDocument();

    const onOrderChange = vi.fn();
    rerender(
      <TreeVisualizer
        root={pkTree.root}
        indexType="primary"
        order={4}
        onOrderChange={onOrderChange}
      />
    );

    const group = screen.getByRole('group', { name: 'B+树阶数' });
    expect(group).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '3' }));
    fireEvent.click(screen.getByRole('button', { name: '4' }));
    fireEvent.click(screen.getByRole('button', { name: '5' }));

    expect(onOrderChange.mock.calls).toEqual([[3], [4], [5]]);
  });

  it('supports keyboard Enter/Space activation and Arrow key navigation across tree nodes', () => {
    const pkTree = buildClusteredTree();
    const onNodeClick = vi.fn();
    const { container } = render(
      <TreeVisualizer root={pkTree.root} indexType="primary" onNodeClick={onNodeClick} />
    );

    const rootEl = container.querySelector(`g[data-node-id="${pkTree.root.id}"]`) as SVGGElement;
    const firstChildEl = container.querySelector(
      `g[data-node-id="${pkTree.root.children[0].id}"]`
    ) as SVGGElement;
    const secondChildEl = container.querySelector(
      `g[data-node-id="${pkTree.root.children[1].id}"]`
    ) as SVGGElement;

    act(() => {
      rootEl.focus();
    });
    fireEvent.keyDown(rootEl, { key: 'Enter' });
    expect(onNodeClick).toHaveBeenCalledTimes(1);
    expect(onNodeClick).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: pkTree.root.id,
        isLeaf: false,
        keys: pkTree.root.keys,
      })
    );

    fireEvent.keyDown(rootEl, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(firstChildEl);

    fireEvent.keyDown(firstChildEl, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(secondChildEl);

    fireEvent.keyDown(secondChildEl, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(firstChildEl);

    fireEvent.keyDown(firstChildEl, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(rootEl);

    fireEvent.keyDown(firstChildEl, { key: ' ' });
    expect(onNodeClick).toHaveBeenCalledTimes(2);
  });

  it('ignores click events with defaultPrevented=true so drags do not trigger onNodeClick', () => {
    const pkTree = buildClusteredTree();
    const onNodeClick = vi.fn();
    const { container } = render(
      <TreeVisualizer root={pkTree.root} indexType="primary" onNodeClick={onNodeClick} />
    );

    const rootEl = container.querySelector(`g[data-node-id="${pkTree.root.id}"]`) as SVGGElement;
    const preventedClick = createEvent.click(rootEl, { bubbles: true, cancelable: true });
    preventedClick.preventDefault();
    fireEvent(rootEl, preventedClick);

    expect(onNodeClick).not.toHaveBeenCalled();

    fireEvent.click(rootEl);
    expect(onNodeClick).toHaveBeenCalledTimes(1);
  });
});
