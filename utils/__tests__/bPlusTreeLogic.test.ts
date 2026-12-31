import { describe, it, expect, vi } from 'vitest';
import { BPlusTree } from '../bPlusTreeLogic';
import { PRESET_SCENARIOS } from '../presets';
import { BPlusTreeNode, TableRow } from '../../types';

interface CompositeEntry {
  key: number;
  pk: number;
}

function compareComposite(a: CompositeEntry, b: CompositeEntry): number {
  return a.key !== b.key ? a.key - b.key : a.pk - b.pk;
}

function getTreeHeight(node: BPlusTreeNode): number {
  let height = 1;
  let current = node;
  while (!current.isLeaf) {
    current = current.children[0];
    height++;
  }
  return height;
}

function collectInternalKeys(node: BPlusTreeNode): number[] {
  if (node.isLeaf) return [];
  const keys = [...node.keys];
  for (const child of node.children) {
    keys.push(...collectInternalKeys(child));
  }
  return keys;
}

function collectLeavesDFS(node: BPlusTreeNode): BPlusTreeNode[] {
  if (node.isLeaf) return [node];
  return node.children.flatMap(collectLeavesDFS);
}

function getSubtreeBounds(
  node: BPlusTreeNode
): { min: CompositeEntry; max: CompositeEntry } {
  if (node.isLeaf) {
    expect(node.keys.length).toBeGreaterThan(0);
    return {
      min: { key: node.keys[0], pk: node.data[0][0].id },
      max: {
        key: node.keys[node.keys.length - 1],
        pk: node.data[node.data.length - 1][0].id,
      },
    };
  }
  const first = getSubtreeBounds(node.children[0]);
  const last = getSubtreeBounds(node.children[node.children.length - 1]);
  return { min: first.min, max: last.max };
}

function assertTreeInvariants(tree: BPlusTree, expectedRows: TableRow[]): void {
  const root = tree.root;
  expect(root.parent).toBeNull();

  if (expectedRows.length === 0) {
    expect(root.isLeaf).toBe(true);
    expect(root.keys).toEqual([]);
    expect(root.data).toEqual([]);
    expect(root.children).toEqual([]);
    expect(root.next).toBeNull();
    expect(root.prev).toBeNull();
    return;
  }

  const maxKeys = tree.order - 1;
  const minKeys = tree.minKeys;
  const seenNodes = new Set<BPlusTreeNode>();
  const leafDepths: number[] = [];

  const visit = (node: BPlusTreeNode, expectedParent: BPlusTreeNode | null, depth: number) => {
    expect(seenNodes.has(node)).toBe(false);
    seenNodes.add(node);
    expect(node.parent).toBe(expectedParent);

    for (const k of node.keys) {
      expect(Number.isFinite(k)).toBe(true);
    }

    if (node === root) {
      expect(node.keys.length).toBeLessThanOrEqual(maxKeys);
      if (!node.isLeaf) {
        expect(node.keys.length).toBeGreaterThanOrEqual(1);
      }
    } else {
      expect(node.keys.length).toBeGreaterThanOrEqual(minKeys);
      expect(node.keys.length).toBeLessThanOrEqual(maxKeys);
    }

    if (node.isLeaf) {
      leafDepths.push(depth);
      expect(node.children).toEqual([]);
      expect(node.data.length).toBe(node.keys.length);

      for (let i = 0; i < node.keys.length; i++) {
        expect(node.data[i].length).toBe(1);
        const row = node.data[i][0];
        expect(tree.keySelector(row)).toBe(node.keys[i]);
        if (i > 0) {
          if (tree.uniqueKeys) {
            expect(node.keys[i - 1]).toBeLessThan(node.keys[i]);
          } else {
            const prev: CompositeEntry = { key: node.keys[i - 1], pk: node.data[i - 1][0].id };
            const curr: CompositeEntry = { key: node.keys[i], pk: row.id };
            expect(compareComposite(prev, curr)).toBeLessThan(0);
          }
        }
      }
      return;
    }

    expect(node.children.length).toBe(node.keys.length + 1);
    if (!tree.uniqueKeys) {
      expect(node.separatorPks).toBeDefined();
      expect(node.separatorPks!.length).toBe(node.keys.length);
    }

    for (let i = 0; i < node.keys.length; i++) {
      const leftBounds = getSubtreeBounds(node.children[i]);
      const rightBounds = getSubtreeBounds(node.children[i + 1]);

      if (tree.uniqueKeys) {
        // Exact separator key must match minimum key of right child (no ghost separators)
        expect(node.keys[i]).toBe(rightBounds.min.key);
        expect(leftBounds.max.key).toBeLessThan(node.keys[i]);
        if (i > 0) {
          expect(node.keys[i - 1]).toBeLessThan(node.keys[i]);
        }
      } else {
        const sep: CompositeEntry = { key: node.keys[i], pk: node.separatorPks![i] };
        expect(sep).toEqual(rightBounds.min);
        expect(compareComposite(leftBounds.max, sep)).toBeLessThan(0);
        if (i > 0) {
          const prevSep: CompositeEntry = {
            key: node.keys[i - 1],
            pk: node.separatorPks![i - 1],
          };
          expect(compareComposite(prevSep, sep)).toBeLessThan(0);
        }
      }
    }

    for (const child of node.children) {
      visit(child, node, depth + 1);
    }
  };

  visit(root, null, 1);

  // All leaves must share the same depth
  expect(new Set(leafDepths).size).toBe(1);

  // Doubly linked list must match exact DFS leaf order in both directions
  const dfsLeaves = collectLeavesDFS(root);
  expect(dfsLeaves[0].prev).toBeNull();
  expect(dfsLeaves[dfsLeaves.length - 1].next).toBeNull();

  const forwardLeaves: BPlusTreeNode[] = [];
  let cursor: BPlusTreeNode | null = dfsLeaves[0];
  while (cursor) {
    forwardLeaves.push(cursor);
    cursor = cursor.next;
    expect(forwardLeaves.length).toBeLessThanOrEqual(dfsLeaves.length);
  }
  expect(forwardLeaves).toEqual(dfsLeaves);

  const backwardLeaves: BPlusTreeNode[] = [];
  cursor = dfsLeaves[dfsLeaves.length - 1];
  while (cursor) {
    backwardLeaves.push(cursor);
    cursor = cursor.prev;
    expect(backwardLeaves.length).toBeLessThanOrEqual(dfsLeaves.length);
  }
  expect(backwardLeaves.reverse()).toEqual(dfsLeaves);

  // Check consecutive prev/next links explicitly
  for (let i = 0; i < dfsLeaves.length - 1; i++) {
    expect(dfsLeaves[i].next).toBe(dfsLeaves[i + 1]);
    expect(dfsLeaves[i + 1].prev).toBe(dfsLeaves[i]);
  }

  // Exact record matching & cross-leaf order/uniqueness check
  const actualRows = dfsLeaves.flatMap(leaf => leaf.data.map(bucket => bucket[0]));
  const sortedExpected = [...expectedRows].sort((a, b) => {
    const ka = tree.keySelector(a);
    const kb = tree.keySelector(b);
    if (ka !== kb) return ka - kb;
    return a.id - b.id;
  });

  expect(actualRows).toEqual(sortedExpected);

  if (tree.uniqueKeys) {
    const actualKeys = actualRows.map(r => tree.keySelector(r));
    expect(new Set(actualKeys).size).toBe(actualKeys.length);
  } else {
    const actualComposite = actualRows.map(r => `${tree.keySelector(r)}:${r.id}`);
    expect(new Set(actualComposite).size).toBe(actualComposite.length);
  }
}

function makeRows(ids: number[], ageFn: (id: number) => number = id => 20 + (id % 50)): TableRow[] {
  return ids.map(id => ({ id, name: `User${id}`, age: ageFn(id) }));
}

function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function findInternalUnderflowCase(
  targetMethod: 'borrowFromLeft' | 'borrowFromRight' | 'mergeWithLeft' | 'mergeWithRight',
  order = 4
): { tree: BPlusTree; rows: TableRow[]; deleteKey: number } {
  const rng = createMulberry32(20260401 + targetMethod.length * 97);
  for (let trial = 0; trial < 200; trial++) {
    const tree = new BPlusTree(r => r.id, { uniqueKeys: true, order });
    const count = 18 + (trial % 15);
    const ids = Array.from({ length: count }, (_, i) => (i + 1) * 10);
    // Shuffle for diverse balanced tree shapes
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    const rows = makeRows(ids);
    rows.forEach(r => tree.insert(r));

    const remaining = [...ids];
    const deleteOrder = [...ids];
    for (let i = deleteOrder.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deleteOrder[i], deleteOrder[j]] = [deleteOrder[j], deleteOrder[i]];
    }

    for (const k of deleteOrder) {
      const snapshot = tree.clone();
      let triggeredInternal = false;
      const spy = vi.spyOn(tree as any, targetMethod).mockImplementation((...args: any[]) => {
        const parent = args[0] as BPlusTreeNode;
        const childIdx = args[1] as number;
        if (!parent.children[childIdx].isLeaf) {
          triggeredInternal = true;
        }
        return (BPlusTree.prototype as any)[targetMethod].apply(tree, args);
      });
      tree.delete(k);
      spy.mockRestore();

      if (triggeredInternal) {
        return {
          tree: snapshot,
          rows: makeRows(remaining),
          deleteKey: k,
        };
      }
      const idx = remaining.indexOf(k);
      if (idx !== -1) remaining.splice(idx, 1);
    }
  }
  throw new Error(`Could not construct internal ${targetMethod} case`);
}

describe('BPlusTree 核心算法与 InnoDB 建模', () => {
  describe('参数与数值键校验 (#2)', () => {
    it('拒绝非法 order (< 3 或非整数)', () => {
      expect(() => new BPlusTree(r => r.id, { order: 2 })).toThrow(RangeError);
      expect(() => new BPlusTree(r => r.id, { order: 0 })).toThrow(RangeError);
      expect(() => new BPlusTree(r => r.id, { order: 3.5 })).toThrow(RangeError);
      expect(() => new BPlusTree(r => r.id, { order: NaN })).toThrow(RangeError);
    });

    it('在 insert/delete/search/rangeSearch/lookupBySecondary 拒绝 NaN 与 Infinity', () => {
      const pkTree = new BPlusTree(r => r.id, { uniqueKeys: true });
      const secTree = new BPlusTree(r => r.age, { uniqueKeys: false });

      for (const bad of [NaN, Infinity, -Infinity]) {
        expect(() => pkTree.insert({ id: bad, name: 'Bad', age: 20 })).toThrow(RangeError);
        expect(() => secTree.insert({ id: 1, name: 'BadAge', age: bad })).toThrow(RangeError);
        expect(() => secTree.insert({ id: bad, name: 'BadPk', age: 20 })).toThrow(RangeError);
        expect(() => pkTree.delete(bad)).toThrow(RangeError);
        expect(() => secTree.delete(20, { id: bad, name: 'BadPk', age: 20 })).toThrow(RangeError);
        expect(() => pkTree.search(bad)).toThrow(RangeError);
        expect(() => pkTree.rangeSearch(bad, 10)).toThrow(RangeError);
        expect(() => pkTree.rangeSearch(1, bad)).toThrow(RangeError);
        expect(() => BPlusTree.lookupBySecondary(secTree, pkTree, bad)).toThrow(RangeError);
      }
    });
  });

  describe('自底向上分裂与重复键路由 (#2, #4)', () => {
    it('满节点分裂时插入重复主键不会产生双份幽灵记录', () => {
      const tree = new BPlusTree(r => r.id, { uniqueKeys: true });
      const rows = makeRows([1, 2, 3, 4]);
      rows.forEach(r => tree.insert(r));
      assertTreeInvariants(tree, rows);

      const updated: TableRow = { id: 3, name: 'Updated3', age: 99 };
      tree.insert(updated);
      const expected = rows.map(r => (r.id === 3 ? updated : r));
      assertTreeInvariants(tree, expected);

      const found = tree.search(3);
      expect(found.found).toBe(true);
      expect(found.rows).toEqual([updated]);

      tree.delete(3);
      assertTreeInvariants(tree, rows.filter(r => r.id !== 3));
      expect(tree.search(3).found).toBe(false);
    });

    it('内部节点边界键重复插入不会产生幽灵记录', () => {
      const rows = makeRows([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      assertTreeInvariants(tree, rows);

      const updated70: TableRow = { id: 70, name: 'Updated70', age: 77 };
      tree.insert(updated70);
      assertTreeInvariants(tree, rows.map(r => (r.id === 70 ? updated70 : r)));
    });

    it('非聚簇索引插入相同 age 不同 id 按 (age, id) 复合键严格排序且满节点不损坏', () => {
      const tree = new BPlusTree(r => r.age, { uniqueKeys: false });
      const rows: TableRow[] = [
        { id: 10, name: 'A', age: 10 },
        { id: 20, name: 'B', age: 20 },
        { id: 30, name: 'C', age: 30 },
        { id: 40, name: 'D', age: 40 },
        { id: 2, name: 'E', age: 30 },
        { id: 99, name: 'F', age: 30 },
        { id: 5, name: 'G', age: 30 },
      ];
      rows.forEach(r => tree.insert(r));
      assertTreeInvariants(tree, rows);

      const res = tree.search(30);
      expect(res.found).toBe(true);
      expect(res.rows.map(r => r.id)).toEqual([2, 5, 30, 99]);

      // Delete a single matching row by composite key
      tree.delete(30, rows[4]); // id=2
      assertTreeInvariants(tree, rows.filter(r => r.id !== 2));
      expect(tree.search(30).rows.map(r => r.id)).toEqual([5, 30, 99]);
    });

    it('大量同 age 记录会真实触发二级索引页分裂并维持 (age, id) 顺序', () => {
      const rows = makeRows(
        Array.from({ length: 100 }, (_, i) => i + 1).reverse(),
        () => 25
      );
      const secTree = BPlusTree.fromRows(rows, r => r.age, { uniqueKeys: false });
      assertTreeInvariants(secTree, rows);

      expect(secTree.root.isLeaf).toBe(false);
      expect(getTreeHeight(secTree.root)).toBeGreaterThanOrEqual(3);
      const leaves = collectLeavesDFS(secTree.root);
      expect(leaves.length).toBeGreaterThan(30);

      // Search must collect all 100 records in ascending id order across leaves
      const res = secTree.search(25);
      expect(res.found).toBe(true);
      expect(res.rows.length).toBe(100);
      expect(res.rows.map(r => r.id)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
    });

    it('乱序插入与顺序插入会产生不同的树结构', () => {
      const sortedRows = makeRows([1, 2, 3, 4, 5, 6, 7, 8]);
      const shuffledRows = makeRows([8, 1, 6, 3, 7, 2, 5, 4]);

      const sortedTree = BPlusTree.fromRows(sortedRows, r => r.id, { uniqueKeys: true });
      const shuffledTree = BPlusTree.fromRows(shuffledRows, r => r.id, { uniqueKeys: true });

      assertTreeInvariants(sortedTree, sortedRows);
      assertTreeInvariants(shuffledTree, shuffledRows);

      const snapshot = (n: BPlusTreeNode): any => ({
        keys: n.keys,
        children: n.children.map(snapshot),
      });
      expect(snapshot(shuffledTree.root)).not.toEqual(snapshot(sortedTree.root));
    });

    it('顺序插入 1..20 与 1..100 的叶子填充率达到约 66.7%（远优于预分裂的 37%）', () => {
      const rows20 = makeRows(Array.from({ length: 20 }, (_, i) => i + 1));
      const tree20 = BPlusTree.fromRows(rows20, r => r.id, { uniqueKeys: true, order: 4 });
      assertTreeInvariants(tree20, rows20);
      const leaves20 = collectLeavesDFS(tree20.root);
      const fill20 = rows20.length / (leaves20.length * (tree20.order - 1));
      expect(leaves20.length).toBe(10);
      expect(fill20).toBeCloseTo(2 / 3, 2);

      const rows100 = makeRows(Array.from({ length: 100 }, (_, i) => i + 1));
      const tree100 = BPlusTree.fromRows(rows100, r => r.id, { uniqueKeys: true, order: 4 });
      assertTreeInvariants(tree100, rows100);
      const leaves100 = collectLeavesDFS(tree100.root);
      const fill100 = rows100.length / (leaves100.length * (tree100.order - 1));
      expect(leaves100.length).toBe(50);
      expect(fill100).toBeCloseTo(2 / 3, 2);
    });

    it('奇数 order=3 和 order=5 在顺序、逆序及随机增删下均保持严格不变量', () => {
      for (const order of [3, 5]) {
        const rows = makeRows(Array.from({ length: 40 }, (_, i) => i + 1));
        const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true, order });
        assertTreeInvariants(tree, rows);

        const remaining = [...rows];
        for (const k of [1, 10, 20, 30, 40, 2, 15, 25, 35, 11, 12, 13, 14]) {
          tree.delete(k);
          const idx = remaining.findIndex(r => r.id === k);
          if (idx !== -1) remaining.splice(idx, 1);
          assertTreeInvariants(tree, remaining);
        }
      }
    });
  });

  describe('精确分支覆盖：左右借用与左右合并（叶子与内部节点）(#10)', () => {
    it('叶子节点：精准触发 borrowFromLeft', () => {
      const rows = makeRows([1, 2, 3, 4, 5]);
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      // Bottom-up leaves: [1,2], [3,4,5], root: [3]
      // Delete 3 -> [4,5], then delete 4 -> [5], then delete 5 -> empty right leaf borrows 2 from [1,2]
      tree.delete(3);
      tree.delete(4);
      const spy = vi.spyOn(tree as any, 'borrowFromLeft');
      tree.delete(5);
      expect(spy).toHaveBeenCalledTimes(1);
      expect((spy.mock.calls[0][0] as BPlusTreeNode).children[spy.mock.calls[0][1] as number].isLeaf).toBe(true);
      assertTreeInvariants(tree, makeRows([1, 2]));
    });

    it('叶子节点：精准触发 borrowFromRight', () => {
      const rows = makeRows([1, 2, 3, 4, 5]);
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      // Bottom-up leaves: [1,2], [3,4,5], root: [3]
      // Delete 1 -> [2], delete 2 -> empty left leaf borrows 3 from [3,4,5]
      tree.delete(1);
      const spy = vi.spyOn(tree as any, 'borrowFromRight');
      tree.delete(2);
      expect(spy).toHaveBeenCalledTimes(1);
      expect((spy.mock.calls[0][0] as BPlusTreeNode).children[spy.mock.calls[0][1] as number].isLeaf).toBe(true);
      assertTreeInvariants(tree, makeRows([3, 4, 5]));
    });

    it('叶子节点：精准触发 mergeWithLeft 并清理悬空指针', () => {
      const rows = makeRows([1, 2, 3, 4]);
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      // Leaves: [1,2], [3,4], root: [3]
      // Delete 1 -> [1] becomes [2] (1 key, minKeys=1)
      tree.delete(1);
      tree.delete(3);
      const discarded = tree.root.children[1];
      const spy = vi.spyOn(tree as any, 'mergeWithLeft');
      tree.delete(4);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(discarded.parent).toBeNull();
      expect(discarded.next).toBeNull();
      expect(discarded.prev).toBeNull();
      assertTreeInvariants(tree, makeRows([2]));
    });

    it('叶子节点：精准触发 mergeWithRight 并清理悬空指针', () => {
      const rows = makeRows([1, 2, 3, 4]);
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      // Leaves: [1,2], [3,4], root: [3]
      tree.delete(4);
      tree.delete(1);
      const discarded = tree.root.children[1];
      const spy = vi.spyOn(tree as any, 'mergeWithRight');
      tree.delete(2);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(discarded.parent).toBeNull();
      expect(discarded.next).toBeNull();
      expect(discarded.prev).toBeNull();
      assertTreeInvariants(tree, makeRows([3]));
    });

    for (const method of ['borrowFromLeft', 'borrowFromRight', 'mergeWithLeft', 'mergeWithRight'] as const) {
      it(`内部节点：精准触发 ${method}`, () => {
        const { tree, rows, deleteKey } = findInternalUnderflowCase(method, 4);
        let sawInternal = false;
        const spy = vi.spyOn(tree as any, method).mockImplementation((...args: any[]) => {
          const parent = args[0] as BPlusTreeNode;
          const childIdx = args[1] as number;
          if (!parent.children[childIdx].isLeaf) {
            sawInternal = true;
          }
          return (BPlusTree.prototype as any)[method].apply(tree, args);
        });
        tree.delete(deleteKey);
        expect(spy).toHaveBeenCalled();
        expect(sawInternal).toBe(true);
        assertTreeInvariants(tree, rows.filter(r => r.id !== deleteKey));
      });
    }
  });

  describe('3 层树删除无幽灵分隔键 (#3)', () => {
    it('顺序插入 10..100 后删除 30/50 及后续单键叶子最小键，根与内部节点均无幽灵键', () => {
      const rows = makeRows([10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      expect(getTreeHeight(tree.root)).toBe(3);
      assertTreeInvariants(tree, rows);

      const remaining = [...rows];
      // Delete 40 first so [30] is a 1-key leaf, then 30 triggers underflow at the subtree minimum!
      // Delete 60 first so [50] is a 1-key leaf, then 50 triggers underflow at the subtree minimum!
      for (const key of [40, 30, 60, 50, 70, 80, 90, 100]) {
        tree.delete(key);
        const idx = remaining.findIndex(r => r.id === key);
        if (idx !== -1) remaining.splice(idx, 1);

        assertTreeInvariants(tree, remaining);
        expect(collectInternalKeys(tree.root)).not.toContain(key);
      }
    });

    it('按 key 批量删除跨多个叶子节点的重复 age 键无幽灵记录', () => {
      const rows = makeRows(
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        id => (id <= 2 ? 10 : id <= 8 ? 25 : 40)
      );
      const secTree = BPlusTree.fromRows(rows, r => r.age, { uniqueKeys: false });
      assertTreeInvariants(secTree, rows);

      secTree.delete(25);
      const expected = rows.filter(r => r.age !== 25);
      assertTreeInvariants(secTree, expected);
      expect(secTree.search(25).found).toBe(false);
      expect(collectInternalKeys(secTree.root)).not.toContain(25);
    });
  });

  describe('边界情况', () => {
    it('删除不存在的键与空树删除不报错且保持不变量', () => {
      const tree = new BPlusTree(r => r.id, { uniqueKeys: true });
      tree.delete(1);
      assertTreeInvariants(tree, []);

      const row: TableRow = { id: 1, name: 'A', age: 20 };
      tree.insert(row);
      tree.delete(999);
      assertTreeInvariants(tree, [row]);
    });

    it('全部删除后重置为空根叶子', () => {
      const rows = makeRows([1, 2, 3, 4, 5, 6]);
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      rows.forEach(r => tree.delete(r.id));
      assertTreeInvariants(tree, []);
    });

    it('clone() 生成独立副本，互不污染', () => {
      const rows = makeRows([10, 20, 30, 40, 50]);
      const original = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      const copy = original.clone();
      copy.delete(30);
      assertTreeInvariants(original, rows);
      assertTreeInvariants(copy, rows.filter(r => r.id !== 30));
    });
  });

  describe('序列化安全性 (#4)', () => {
    it('二级索引序列化仅输出 { key, pk } 且绝不泄露 name 字段', () => {
      const rows: TableRow[] = [
        { id: 1, name: 'AliceSecret', age: 25 },
        { id: 2, name: 'BobSecret', age: 25 },
        { id: 3, name: 'CharlieSecret', age: 30 },
        { id: 4, name: 'DavidSecret', age: 35 },
      ];
      const secTree = BPlusTree.fromRows(rows, r => r.age, { uniqueKeys: false });
      const serialized = secTree.toSerializableTree('secondary');
      const json = JSON.stringify(serialized);

      expect(json).not.toContain('name');
      expect(json).not.toContain('AliceSecret');
      expect(json).not.toContain('BobSecret');
      expect(json).toContain('"key":25');
      expect(json).toContain('"pk":1');
    });

    it('聚簇索引序列化保留完整行数据与双向链表引用且无循环引用', () => {
      const rows = makeRows([1, 2, 3, 4, 5]);
      const pkTree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      const serialized = pkTree.toSerializableTree('primary');
      const json = JSON.stringify(serialized);

      expect(json).toContain('User1');
      expect(serialized.children![0].next).not.toBeNull();
      expect(serialized.children![1].prev).not.toBeNull();
    });
  });

  describe('查询、范围扫描与二级索引回表模拟 (#4)', () => {
    it('主键 search 与 rangeSearch 返回准确记录与逻辑读页数', () => {
      const rows = makeRows(Array.from({ length: 20 }, (_, i) => (i + 1) * 10));
      const pkTree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });

      const hit = pkTree.search(120);
      expect(hit.found).toBe(true);
      expect(hit.rows).toEqual([rows[11]]);
      expect(hit.pageIOs).toBe(hit.visitedNodeIds.length);
      expect(hit.pageIOs).toBe(getTreeHeight(pkTree.root));
      expect(hit.backToTableIOs).toBe(0);
      expect(hit.steps.length).toBeGreaterThan(0);

      const miss = pkTree.search(125);
      expect(miss.found).toBe(false);
      expect(miss.rows).toEqual([]);
      expect(miss.pageIOs).toBe(getTreeHeight(pkTree.root));

      const range = pkTree.rangeSearch(50, 110);
      expect(range.found).toBe(true);
      expect(range.rows.map(r => r.id)).toEqual([50, 60, 70, 80, 90, 100, 110]);
      expect(range.pageIOs).toBe(range.visitedNodeIds.length);
      expect(range.pageIOs).toBeGreaterThan(getTreeHeight(pkTree.root));

      const emptyRange = pkTree.rangeSearch(100, 50);
      expect(emptyRange.found).toBe(false);
      expect(emptyRange.pageIOs).toBe(0);
    });

    it('lookupBySecondary 正确执行二级索引查找并回表读聚簇索引', () => {
      const rows: TableRow[] = [
        { id: 1, name: 'A', age: 20 },
        { id: 2, name: 'B', age: 25 },
        { id: 3, name: 'C', age: 30 },
        { id: 4, name: 'D', age: 25 },
        { id: 5, name: 'E', age: 25 },
        { id: 6, name: 'F', age: 25 },
        { id: 7, name: 'G', age: 40 },
        { id: 8, name: 'H', age: 25 },
      ];
      const pkTree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      const secTree = BPlusTree.fromRows(rows, r => r.age, { uniqueKeys: false });

      const secOnly = secTree.search(25);
      const lookup = BPlusTree.lookupBySecondary(secTree, pkTree, 25);

      expect(lookup.found).toBe(true);
      expect(lookup.rows.map(r => r.id)).toEqual([2, 4, 5, 6, 8]);
      expect(lookup.backToTableIOs).toBeGreaterThan(0);
      expect(lookup.pageIOs).toBe(secOnly.pageIOs + lookup.backToTableIOs);
      expect(lookup.visitedNodeIds.length).toBe(lookup.pageIOs);
      expect(lookup.steps.some(s => s.includes('回表'))).toBe(true);

      const miss = BPlusTree.lookupBySecondary(secTree, pkTree, 99);
      expect(miss.found).toBe(false);
      expect(miss.rows).toEqual([]);
      expect(miss.backToTableIOs).toBe(0);
      expect(miss.pageIOs).toBe(secTree.search(99).pageIOs);
    });
  });

  describe('固定种子随机插删压力测试 (#10)', () => {
    it.each([
      { order: 3, uniqueKeys: true, seed: 1001 },
      { order: 4, uniqueKeys: true, seed: 1002 },
      { order: 5, uniqueKeys: true, seed: 1003 },
      { order: 3, uniqueKeys: false, seed: 2001 },
      { order: 4, uniqueKeys: false, seed: 2002 },
      { order: 5, uniqueKeys: false, seed: 2003 },
    ])('order=$order, uniqueKeys=$uniqueKeys, seed=$seed 全程满足所有不变量', ({ order, uniqueKeys, seed }) => {
      const rng = createMulberry32(seed);
      const tree = new BPlusTree(uniqueKeys ? r => r.id : r => r.age, { uniqueKeys, order });
      const rowMap = new Map<number, TableRow>();

      for (let step = 0; step < 260; step++) {
        const doInsert = rowMap.size === 0 || rng() < 0.62;
        if (doInsert) {
          const id = Math.floor(rng() * 55) + 1;
          const age = Math.floor(rng() * 12) + 18;
          const row: TableRow = { id, name: `U${id}_${step}`, age };

          // Keep rowMap consistent with secondary index composite key replacement semantics
          if (!uniqueKeys && rowMap.has(id)) {
            const old = rowMap.get(id)!;
            if (old.age !== age) {
              tree.delete(old.age, old);
            }
          }
          tree.insert(row);
          rowMap.set(id, row);
        } else {
          const ids = Array.from(rowMap.keys());
          const targetId = ids[Math.floor(rng() * ids.length)];
          const target = rowMap.get(targetId)!;
          if (uniqueKeys) {
            tree.delete(target.id);
            rowMap.delete(target.id);
          } else {
            tree.delete(target.age, target);
            rowMap.delete(target.id);
          }
        }

        assertTreeInvariants(tree, Array.from(rowMap.values()));
      }
    });
  });

  describe('变更事件追踪 (insertWithEvents / deleteWithEvents)', () => {
    function collectAllNodeIds(node: BPlusTreeNode): Set<string> {
      const ids = new Set<string>([node.id]);
      if (!node.isLeaf) {
        for (const child of node.children) {
          for (const id of collectAllNodeIds(child)) {
            ids.add(id);
          }
        }
      }
      return ids;
    }

    it('insertWithEvents 准确追踪 insert 与 split（含叶子与内部节点分裂）且节点 ID 合法', () => {
      const tree = new BPlusTree(r => r.id, { uniqueKeys: true, order: 4 });
      const sawSplitKeys: number[] = [];
      let splitCount = 0;

      for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
        const res = tree.insertWithEvents({ id, name: `U${id}`, age: 20 + id });
        expect(res.mutated).toBe(true);
        expect(res.events.some(e => e.kind === 'insert' && e.keys.includes(id))).toBe(true);

        const liveIds = collectAllNodeIds(tree.root);
        for (const ev of res.events) {
          expect(ev.nodeIds.length).toBeGreaterThan(0);
          expect(ev.summary.length).toBeGreaterThan(0);
          for (const nid of ev.nodeIds) {
            expect(nid).toMatch(/^node_\d+$/);
          }
          if (ev.kind === 'split') {
            splitCount++;
            expect(ev.nodeIds.length).toBe(2);
            expect(liveIds.has(ev.nodeIds[0])).toBe(true);
            expect(liveIds.has(ev.nodeIds[1])).toBe(true);
            sawSplitKeys.push(...ev.keys);
          }
        }
      }

      expect(splitCount).toBeGreaterThanOrEqual(4); // 含内部节点分裂形成 3 层树
      expect(sawSplitKeys.length).toBe(splitCount);
      expect(tree.getStats().height).toBe(3);
    });

    it('deleteWithEvents 准确追踪 delete / borrow / merge 及未命中返回 mutated=false', () => {
      const rows = makeRows([1, 2, 3, 4, 5]);
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true, order: 4 });

      const miss = tree.deleteWithEvents(999);
      expect(miss).toEqual({ mutated: false, events: [] });

      // Borrow from left: leaves [1,2], [3,4,5] -> delete 3, 4, 5
      tree.deleteWithEvents(3);
      tree.deleteWithEvents(4);
      const borrowLeftRes = tree.deleteWithEvents(5);
      expect(borrowLeftRes.mutated).toBe(true);
      const borrowEvent = borrowLeftRes.events.find(e => e.kind === 'borrow');
      expect(borrowEvent).toBeDefined();
      expect(borrowEvent!.nodeIds.length).toBe(2);
      const liveAfterBorrow = collectAllNodeIds(tree.root);
      for (const nid of borrowEvent!.nodeIds) {
        expect(liveAfterBorrow.has(nid)).toBe(true);
      }

      // Merge: build fresh [1,2,3,4], delete 1 -> [2], delete 3 -> [4], delete 4 -> mergeWithLeft
      const mergeTree = BPlusTree.fromRows(makeRows([1, 2, 3, 4]), r => r.id, {
        uniqueKeys: true,
        order: 4,
      });
      mergeTree.deleteWithEvents(1);
      mergeTree.deleteWithEvents(3);
      const mergeRes = mergeTree.deleteWithEvents(4);
      expect(mergeRes.mutated).toBe(true);
      const mergeEvent = mergeRes.events.find(e => e.kind === 'merge');
      expect(mergeEvent).toBeDefined();
      expect(mergeEvent!.nodeIds.length).toBe(1);
      expect(collectAllNodeIds(mergeTree.root).has(mergeEvent!.nodeIds[0])).toBe(true);
      expect(mergeEvent!.keys.length).toBe(1);
    });
  });

  describe('树统计信息 (getStats)', () => {
    it('空树与多层树均精确计算所有统计字段', () => {
      const empty = new BPlusTree(r => r.id, { order: 4 });
      expect(empty.getStats()).toEqual({
        order: 4,
        height: 1,
        totalPages: 1,
        leafPages: 1,
        internalPages: 0,
        totalKeys: 0,
        avgFillFactor: 0,
      });

      const rows = makeRows(Array.from({ length: 10 }, (_, i) => (i + 1) * 10));
      const tree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true, order: 4 });
      const stats = tree.getStats();
      const leaves = collectLeavesDFS(tree.root);

      expect(stats.order).toBe(4);
      expect(stats.height).toBe(3);
      expect(stats.leafPages).toBe(leaves.length);
      expect(stats.internalPages).toBeGreaterThan(0);
      expect(stats.totalPages).toBe(stats.leafPages + stats.internalPages);
      expect(stats.totalKeys).toBe(rows.length + collectInternalKeys(tree.root).length);
      expect(stats.avgFillFactor).toBeCloseTo(
        stats.totalKeys / (stats.totalPages * (stats.order - 1)),
        6
      );
      expect(stats.avgFillFactor).toBeGreaterThan(0);
      expect(stats.avgFillFactor).toBeLessThanOrEqual(1);
    });
  });

  describe('查询追踪与覆盖索引标记 (traceSteps / coveringIndexEligible)', () => {
    it('聚簇索引 search 与 rangeSearch 标记 primary 与 coveringIndexEligible=false', () => {
      const rows = makeRows([10, 20, 30, 40, 50, 60, 70, 80]);
      const pkTree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });

      const hit = pkTree.search(50);
      expect(hit.coveringIndexEligible).toBe(false);
      expect(hit.primaryVisitedNodeIds).toEqual(hit.visitedNodeIds);
      expect(hit.secondaryVisitedNodeIds).toEqual([]);
      expect(hit.traceSteps).toBeDefined();
      expect(hit.traceSteps!.length).toBe(hit.visitedNodeIds.length);
      expect(hit.traceSteps!.every(s => s.tree === 'primary')).toBe(true);
      expect(hit.traceSteps![hit.traceSteps!.length - 1].matchedKeys).toEqual([50]);

      const range = pkTree.rangeSearch(20, 50);
      expect(range.coveringIndexEligible).toBe(false);
      expect(range.primaryVisitedNodeIds).toEqual(range.visitedNodeIds);
      expect(range.secondaryVisitedNodeIds).toEqual([]);
      expect(range.traceSteps!.every(s => s.tree === 'primary')).toBe(true);
      const matched = range.traceSteps!.flatMap(s => s.matchedKeys ?? []);
      expect(matched).toEqual([20, 30, 40, 50]);

      const invalidRange = pkTree.rangeSearch(50, 20);
      expect(invalidRange.primaryVisitedNodeIds).toEqual([]);
      expect(invalidRange.secondaryVisitedNodeIds).toEqual([]);
      expect(invalidRange.traceSteps).toEqual([]);
      expect(invalidRange.coveringIndexEligible).toBe(false);
    });

    it('二级索引 search / rangeSearch 与 lookupBySecondary 正确区分 secondary/primary 与回表步骤', () => {
      const rows: TableRow[] = [
        { id: 1, name: 'A', age: 20 },
        { id: 2, name: 'B', age: 25 },
        { id: 3, name: 'C', age: 30 },
        { id: 4, name: 'D', age: 25 },
        { id: 5, name: 'E', age: 25 },
        { id: 6, name: 'F', age: 25 },
        { id: 7, name: 'G', age: 40 },
        { id: 8, name: 'H', age: 25 },
      ];
      const pkTree = BPlusTree.fromRows(rows, r => r.id, { uniqueKeys: true });
      const secTree = BPlusTree.fromRows(rows, r => r.age, { uniqueKeys: false });

      const secHit = secTree.search(25);
      expect(secHit.coveringIndexEligible).toBe(true);
      expect(secHit.primaryVisitedNodeIds).toEqual([]);
      expect(secHit.secondaryVisitedNodeIds).toEqual(secHit.visitedNodeIds);
      expect(secHit.traceSteps!.every(s => s.tree === 'secondary')).toBe(true);
      expect(secHit.traceSteps!.flatMap(s => s.matchedKeys ?? [])).toEqual([25, 25, 25, 25, 25]);

      const secRange = secTree.rangeSearch(20, 30);
      expect(secRange.coveringIndexEligible).toBe(true);
      expect(secRange.primaryVisitedNodeIds).toEqual([]);
      expect(secRange.secondaryVisitedNodeIds).toEqual(secRange.visitedNodeIds);
      expect(secRange.traceSteps!.every(s => s.tree === 'secondary')).toBe(true);

      const lookup = BPlusTree.lookupBySecondary(secTree, pkTree, 25);
      expect(lookup.coveringIndexEligible).toBe(true);
      expect(lookup.secondaryVisitedNodeIds).toEqual(secHit.visitedNodeIds);
      expect(lookup.primaryVisitedNodeIds!.length).toBe(lookup.backToTableIOs);
      expect(lookup.visitedNodeIds).toEqual([
        ...lookup.secondaryVisitedNodeIds!,
        ...lookup.primaryVisitedNodeIds!,
      ]);

      const secSteps = lookup.traceSteps!.filter(s => s.tree === 'secondary');
      const backSteps = lookup.traceSteps!.filter(s => s.tree === 'primary');
      expect(secSteps.length).toBe(secHit.traceSteps!.length);
      expect(backSteps.length).toBe(lookup.backToTableIOs);
      expect(backSteps.every(s => s.isBackToTable === true)).toBe(true);

      const miss = BPlusTree.lookupBySecondary(secTree, pkTree, 99);
      expect(miss.coveringIndexEligible).toBe(true);
      expect(miss.primaryVisitedNodeIds).toEqual([]);
      expect(miss.secondaryVisitedNodeIds!.length).toBe(miss.pageIOs);
      expect(miss.traceSteps!.every(s => s.tree === 'secondary' && !s.isBackToTable)).toBe(true);
    });
  });

  describe('教学预设场景 (PRESET_SCENARIOS)', () => {
    it('包含 3 个约定预设且结构合法', () => {
      expect(PRESET_SCENARIOS.map(p => p.id)).toEqual([
        'sequential-15',
        'duplicate-age-split',
        'three-level-merge',
      ]);

      const seq = PRESET_SCENARIOS.find(p => p.id === 'sequential-15')!;
      expect(seq.rows.length).toBe(15);
      expect(seq.recommendedOrder).toBe(4);
      expect(seq.recommendedView).toBe('clustered');
      expect(seq.rows.map(r => r.id)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));

      const seqTree = BPlusTree.fromRows(seq.rows, r => r.id, { uniqueKeys: true, order: 4 });
      assertTreeInvariants(seqTree, seq.rows);
    });

    it('duplicate-age-split 在二级索引中真实触发页分裂并保持复合键有序', () => {
      const preset = PRESET_SCENARIOS.find(p => p.id === 'duplicate-age-split')!;
      expect(preset.rows.length).toBe(12);
      expect(preset.rows.filter(r => r.age === 25).length).toBeGreaterThanOrEqual(8);
      expect(preset.recommendedView).toBe('secondary');

      const secTree = new BPlusTree(r => r.age, { uniqueKeys: false, order: 4 });
      let splitCount = 0;
      for (const row of preset.rows) {
        const res = secTree.insertWithEvents(row);
        splitCount += res.events.filter(e => e.kind === 'split').length;
      }
      expect(splitCount).toBeGreaterThanOrEqual(3);
      assertTreeInvariants(secTree, preset.rows);

      const expectedIds = preset.rows
        .filter(r => r.age === 25)
        .map(r => r.id)
        .sort((a, b) => a - b);
      expect(secTree.search(25).rows.map(r => r.id)).toEqual(expectedIds);
    });

    it('three-level-merge 构建 3 层树且删除 hint 提示的 ID 真实触发 borrow 或 merge', () => {
      const preset = PRESET_SCENARIOS.find(p => p.id === 'three-level-merge')!;
      expect(preset.hint).toBeTruthy();

      const tree = BPlusTree.fromRows(preset.rows, r => r.id, { uniqueKeys: true, order: 4 });
      expect(tree.getStats().height).toBeGreaterThanOrEqual(3);
      assertTreeInvariants(tree, preset.rows);

      // Extract IDs explicitly mentioned in hint (id=10, id=20, id=30, id=40, id=50)
      const hintedIds = Array.from(preset.hint!.matchAll(/id=(\d+)/g)).map(m => Number(m[1]));
      expect(hintedIds).toEqual([10, 20, 30, 40, 50]);

      // 10, 20 -> leaf borrow from right sibling
      const demoTree = tree.clone();
      const ev10 = demoTree.deleteWithEvents(10).events;
      const ev20 = demoTree.deleteWithEvents(20).events;
      expect([...ev10, ...ev20].some(e => e.kind === 'borrow')).toBe(true);

      // 30 -> leaf merge
      const ev30 = demoTree.deleteWithEvents(30).events;
      expect(ev30.some(e => e.kind === 'merge')).toBe(true);

      // 40 -> leaf borrow, 50 -> leaf merge + internal node borrow
      const ev40 = demoTree.deleteWithEvents(40).events;
      expect(ev40.some(e => e.kind === 'borrow')).toBe(true);
      const ev50 = demoTree.deleteWithEvents(50).events;
      expect(ev50.some(e => e.kind === 'merge')).toBe(true);
      expect(ev50.some(e => e.kind === 'borrow' && e.summary.includes('内部页'))).toBe(true);

      const remaining = preset.rows.filter(r => !hintedIds.includes(r.id));
      assertTreeInvariants(demoTree, remaining);
    });
  });
});
