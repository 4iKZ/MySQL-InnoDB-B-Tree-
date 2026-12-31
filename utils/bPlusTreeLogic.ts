import {
  BPlusTreeNode,
  SearchResult,
  SearchTraceStep,
  SecondaryLeafEntry,
  SerializableBPlusTreeNode,
  TableRow,
  TreeMutationEvent,
  TreeStats,
} from '../types';

const DEFAULT_ORDER = 4;

export type KeySelector = (row: TableRow) => number;
export interface BPlusTreeOptions {
  uniqueKeys?: boolean;
  order?: number;
}

export interface TreeMutationResult {
  mutated: boolean;
  events: TreeMutationEvent[];
}

interface CompositeKey {
  key: number;
  pk: number;
}

function assertFiniteKey(value: number, label = 'key'): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new RangeError(`Invalid B+ tree ${label}: expected a finite number, received ${String(value)}`);
  }
}

function compareComposite(a: CompositeKey, b: CompositeKey): number {
  if (a.key !== b.key) {
    return a.key - b.key;
  }
  return a.pk - b.pk;
}

export class BPlusTree {
  root: BPlusTreeNode;
  keySelector: KeySelector;
  uniqueKeys: boolean;
  readonly order: number;
  readonly minKeys: number;
  private nodeIdCounter = 0;

  constructor(keySelector: KeySelector, options: BPlusTreeOptions = {}) {
    const order = options.order ?? DEFAULT_ORDER;
    if (!Number.isInteger(order) || order < 3) {
      throw new RangeError(`Invalid B+ tree order: expected an integer >= 3, received ${String(order)}`);
    }

    this.order = order;
    this.minKeys = Math.ceil(order / 2) - 1;
    this.uniqueKeys = options.uniqueKeys ?? true;
    this.keySelector = keySelector;
    this.root = this.createNode(true, null);
  }

  private generateId(): string {
    return `node_${this.nodeIdCounter++}`;
  }

  createNode(isLeaf: boolean, parent: BPlusTreeNode | null): BPlusTreeNode {
    const node: BPlusTreeNode = {
      keys: [],
      children: [],
      isLeaf,
      next: null,
      prev: null,
      data: [],
      id: this.generateId(),
      parent,
    };
    if (!isLeaf && !this.uniqueKeys) {
      node.separatorPks = [];
    }
    return node;
  }

  clone(): BPlusTree {
    const copy = new BPlusTree(this.keySelector, {
      uniqueKeys: this.uniqueKeys,
      order: this.order,
    });
    copy.nodeIdCounter = this.nodeIdCounter;

    const nodeMap = new Map<BPlusTreeNode, BPlusTreeNode>();
    const cloneSubtree = (node: BPlusTreeNode, parent: BPlusTreeNode | null): BPlusTreeNode => {
      const cloned: BPlusTreeNode = {
        keys: [...node.keys],
        children: [],
        isLeaf: node.isLeaf,
        next: null,
        prev: null,
        data: node.data.map(bucket => bucket.map(row => ({ ...row }))),
        id: node.id,
        parent,
      };
      if (!node.isLeaf && !this.uniqueKeys) {
        cloned.separatorPks = node.separatorPks ? [...node.separatorPks] : [];
      }
      nodeMap.set(node, cloned);
      if (!node.isLeaf) {
        cloned.children = node.children.map(child => cloneSubtree(child, cloned));
      }
      return cloned;
    };

    copy.root = cloneSubtree(this.root, null);

    // Rewire doubly linked list pointers across cloned leaves
    let leaf: BPlusTreeNode | null = this.getLeftmostLeaf(this.root);
    while (leaf) {
      const clonedLeaf = nodeMap.get(leaf)!;
      clonedLeaf.next = leaf.next ? (nodeMap.get(leaf.next) ?? null) : null;
      clonedLeaf.prev = leaf.prev ? (nodeMap.get(leaf.prev) ?? null) : null;
      leaf = leaf.next;
    }

    return copy;
  }

  // ==================== STATS ====================

  getStats(): TreeStats {
    let height = 0;
    let totalPages = 0;
    let leafPages = 0;
    let internalPages = 0;
    let totalKeys = 0;

    const visit = (node: BPlusTreeNode, depth: number): void => {
      totalPages += 1;
      totalKeys += node.keys.length;
      if (depth > height) {
        height = depth;
      }
      if (node.isLeaf) {
        leafPages += 1;
        return;
      }
      internalPages += 1;
      for (const child of node.children) {
        visit(child, depth + 1);
      }
    };

    visit(this.root, 1);

    const maxCapacity = totalPages * (this.order - 1);
    const avgFillFactor = totalKeys === 0 || maxCapacity === 0 ? 0 : totalKeys / maxCapacity;

    return {
      order: this.order,
      height,
      totalPages,
      leafPages,
      internalPages,
      totalKeys,
      avgFillFactor,
    };
  }

  // ==================== INSERT OPERATIONS (BOTTOM-UP) ====================

  insert(row: TableRow): void {
    this.insertInternal(row);
  }

  insertWithEvents(row: TableRow): TreeMutationResult {
    const events: TreeMutationEvent[] = [];
    const mutated = this.insertInternal(row, events);
    return { mutated, events };
  }

  private insertInternal(row: TableRow, events?: TreeMutationEvent[]): boolean {
    const key = this.keySelector(row);
    assertFiniteKey(key, 'key');
    if (!this.uniqueKeys) {
      assertFiniteKey(row.id, 'primary key (row.id)');
    }

    const leaf = this.findLeafForComposite(key, row.id);
    const insertIdx = this.findSlotIndexInLeaf(leaf, key, row.id);

    // Handle duplicate key (or duplicate composite key for secondary indexes) in place without splitting
    if (insertIdx < leaf.keys.length && leaf.keys[insertIdx] === key) {
      if (this.uniqueKeys || (leaf.data[insertIdx]?.[0]?.id === row.id)) {
        leaf.data[insertIdx] = [row];
        events?.push({
          kind: 'insert',
          nodeIds: [leaf.id],
          keys: [key],
          summary: `原地更新叶子页 ${leaf.id} 中的键 ${key}`,
        });
        return true;
      }
    }

    leaf.keys.splice(insertIdx, 0, key);
    leaf.data.splice(insertIdx, 0, [row]);
    events?.push({
      kind: 'insert',
      nodeIds: [leaf.id],
      keys: [key],
      summary: `向叶子页 ${leaf.id} 插入键 ${key}`,
    });

    if (leaf.keys.length > this.order - 1) {
      this.splitLeafAndPropagate(leaf, events);
    }
    return true;
  }

  private findSlotIndexInLeaf(leaf: BPlusTreeNode, key: number, pk: number): number {
    let i = 0;
    while (i < leaf.keys.length) {
      if (this.uniqueKeys) {
        if (key <= leaf.keys[i]) break;
      } else {
        const existingPk = leaf.data[i][0].id;
        if (compareComposite({ key, pk }, { key: leaf.keys[i], pk: existingPk }) <= 0) break;
      }
      i++;
    }
    return i;
  }

  private splitLeafAndPropagate(leaf: BPlusTreeNode, events?: TreeMutationEvent[]): void {
    const splitPoint = Math.floor(leaf.keys.length / 2);
    const newLeaf = this.createNode(true, leaf.parent);

    newLeaf.keys = leaf.keys.splice(splitPoint);
    newLeaf.data = leaf.data.splice(splitPoint);

    // Maintain leaf doubly linked list
    newLeaf.next = leaf.next;
    newLeaf.prev = leaf;
    if (leaf.next) {
      leaf.next.prev = newLeaf;
    }
    leaf.next = newLeaf;

    const promotedKey = newLeaf.keys[0];
    const promotedPk = newLeaf.data[0][0].id;
    events?.push({
      kind: 'split',
      nodeIds: [leaf.id, newLeaf.id],
      keys: [promotedKey],
      summary: `叶子页 ${leaf.id} 分裂出 ${newLeaf.id}，提升分隔键 ${promotedKey}`,
    });

    this.insertIntoParent(leaf, promotedKey, promotedPk, newLeaf, events);
  }

  private insertIntoParent(
    leftNode: BPlusTreeNode,
    promotedKey: number,
    promotedPk: number,
    rightNode: BPlusTreeNode,
    events?: TreeMutationEvent[]
  ): void {
    const parent: BPlusTreeNode | null = leftNode.parent;
    if (!parent) {
      const newRoot = this.createNode(false, null);
      newRoot.keys = [promotedKey];
      if (!this.uniqueKeys) {
        newRoot.separatorPks = [promotedPk];
      }
      newRoot.children = [leftNode, rightNode];
      leftNode.parent = newRoot;
      rightNode.parent = newRoot;
      this.root = newRoot;
      return;
    }

    const childIdx = parent.children.indexOf(leftNode);
    parent.keys.splice(childIdx, 0, promotedKey);
    if (!this.uniqueKeys) {
      parent.separatorPks = parent.separatorPks ?? [];
      parent.separatorPks.splice(childIdx, 0, promotedPk);
    }
    parent.children.splice(childIdx + 1, 0, rightNode);
    rightNode.parent = parent;

    if (parent.keys.length > this.order - 1) {
      this.splitInternalAndPropagate(parent, events);
    }
  }

  private splitInternalAndPropagate(node: BPlusTreeNode, events?: TreeMutationEvent[]): void {
    const splitPoint = Math.floor(node.keys.length / 2);
    const promotedKey = node.keys[splitPoint];
    const promotedPk = !this.uniqueKeys ? (node.separatorPks?.[splitPoint] ?? 0) : 0;

    const newInternal = this.createNode(false, node.parent);
    newInternal.keys = node.keys.splice(splitPoint + 1);
    node.keys.splice(splitPoint, 1);

    if (!this.uniqueKeys) {
      node.separatorPks = node.separatorPks ?? [];
      newInternal.separatorPks = node.separatorPks.splice(splitPoint + 1);
      node.separatorPks.splice(splitPoint, 1);
    }

    newInternal.children = node.children.splice(splitPoint + 1);
    newInternal.children.forEach(child => {
      child.parent = newInternal;
    });

    events?.push({
      kind: 'split',
      nodeIds: [node.id, newInternal.id],
      keys: [promotedKey],
      summary: `内部页 ${node.id} 分裂出 ${newInternal.id}，提升分隔键 ${promotedKey}`,
    });

    this.insertIntoParent(node, promotedKey, promotedPk, newInternal, events);
  }

  // ==================== ROUTING & SEARCH OPERATIONS ====================

  private compareRoutingKey(node: BPlusTreeNode, sepIdx: number, key: number, pk: number): number {
    const sepKey = node.keys[sepIdx];
    if (this.uniqueKeys) {
      return key - sepKey;
    }
    const sepPk = node.separatorPks?.[sepIdx] ?? -Infinity;
    return compareComposite({ key, pk }, { key: sepKey, pk: sepPk });
  }

  private findLeafForComposite(key: number, pk: number): BPlusTreeNode {
    let current = this.root;
    while (!current.isLeaf) {
      let i = 0;
      while (i < current.keys.length && this.compareRoutingKey(current, i, key, pk) >= 0) {
        i++;
      }
      current = current.children[i];
    }
    return current;
  }

  private findLowerBoundLeaf(
    key: number,
    visitedNodeIds?: string[],
    steps?: string[],
    traceSteps?: SearchTraceStep[]
  ): BPlusTreeNode {
    const treeKind: 'primary' | 'secondary' = this.uniqueKeys ? 'primary' : 'secondary';
    let current = this.root;
    while (!current.isLeaf) {
      visitedNodeIds?.push(current.id);
      let i = 0;
      while (i < current.keys.length) {
        const shouldGoRight = this.uniqueKeys ? key >= current.keys[i] : key > current.keys[i];
        if (!shouldGoRight) break;
        i++;
      }
      const nextChild = current.children[i];
      const message = `访问内部页 ${current.id} (keys: [${current.keys.join(', ')}]) -> 路由至子节点 ${nextChild.id}`;
      steps?.push(message);
      traceSteps?.push({
        tree: treeKind,
        nodeId: current.id,
        message,
      });
      current = nextChild;
    }
    visitedNodeIds?.push(current.id);
    return current;
  }

  private getLeftmostLeaf(node: BPlusTreeNode): BPlusTreeNode {
    let current = node;
    while (!current.isLeaf) {
      current = current.children[0];
    }
    return current;
  }

  search(key: number): SearchResult {
    assertFiniteKey(key, 'key');

    const treeKind: 'primary' | 'secondary' = this.uniqueKeys ? 'primary' : 'secondary';
    const visitedNodeIds: string[] = [];
    const steps: string[] = [];
    const traceSteps: SearchTraceStep[] = [];
    const rows: TableRow[] = [];

    let leaf: BPlusTreeNode | null = this.findLowerBoundLeaf(
      key,
      visitedNodeIds,
      steps,
      traceSteps
    );

    if (this.uniqueKeys) {
      const idx = leaf.keys.indexOf(key);
      if (idx !== -1) {
        rows.push(...leaf.data[idx]);
        const message = `访问叶子页 ${leaf.id} (keys: [${leaf.keys.join(', ')}]) -> 命中 key=${key}`;
        steps.push(message);
        traceSteps.push({
          tree: treeKind,
          nodeId: leaf.id,
          message,
          matchedKeys: [key],
        });
      } else {
        const message = `访问叶子页 ${leaf.id} (keys: [${leaf.keys.join(', ')}]) -> 未命中 key=${key}`;
        steps.push(message);
        traceSteps.push({
          tree: treeKind,
          nodeId: leaf.id,
          message,
        });
      }
    } else {
      let isFirstLeaf = true;
      while (leaf) {
        let hitCount = 0;
        let passedTarget = false;
        const matchedKeys: number[] = [];
        for (let i = 0; i < leaf.keys.length; i++) {
          const k = leaf.keys[i];
          if (k > key) {
            passedTarget = true;
            break;
          }
          if (k === key) {
            rows.push(...leaf.data[i]);
            matchedKeys.push(k);
            hitCount++;
          }
        }
        const prefix = isFirstLeaf ? '访问叶子页' : '沿叶子链表 next 访问';
        const message = `${prefix} ${leaf.id} (keys: [${leaf.keys.join(', ')}]) -> ${
          hitCount > 0 ? `命中 ${hitCount} 条` : '无匹配记录'
        }`;
        steps.push(message);
        traceSteps.push({
          tree: treeKind,
          nodeId: leaf.id,
          message,
          ...(matchedKeys.length > 0 ? { matchedKeys } : {}),
        });
        if (passedTarget || !leaf.next) {
          break;
        }
        leaf = leaf.next;
        visitedNodeIds.push(leaf.id);
        isFirstLeaf = false;
      }
    }

    return {
      found: rows.length > 0,
      rows,
      visitedNodeIds,
      pageIOs: visitedNodeIds.length,
      backToTableIOs: 0,
      steps,
      primaryVisitedNodeIds: this.uniqueKeys ? [...visitedNodeIds] : [],
      secondaryVisitedNodeIds: this.uniqueKeys ? [] : [...visitedNodeIds],
      traceSteps,
      coveringIndexEligible: !this.uniqueKeys,
    };
  }

  rangeSearch(min: number, max: number): SearchResult {
    assertFiniteKey(min, 'range min');
    assertFiniteKey(max, 'range max');

    if (min > max) {
      return {
        found: false,
        rows: [],
        visitedNodeIds: [],
        pageIOs: 0,
        backToTableIOs: 0,
        steps: [`范围无效：min (${min}) 大于 max (${max})`],
        primaryVisitedNodeIds: [],
        secondaryVisitedNodeIds: [],
        traceSteps: [],
        coveringIndexEligible: !this.uniqueKeys,
      };
    }

    const treeKind: 'primary' | 'secondary' = this.uniqueKeys ? 'primary' : 'secondary';
    const visitedNodeIds: string[] = [];
    const steps: string[] = [];
    const traceSteps: SearchTraceStep[] = [];
    const rows: TableRow[] = [];

    let leaf: BPlusTreeNode | null = this.findLowerBoundLeaf(
      min,
      visitedNodeIds,
      steps,
      traceSteps
    );
    let isFirstLeaf = true;

    while (leaf) {
      let hitCount = 0;
      let passedMax = false;
      const matchedKeys: number[] = [];
      for (let i = 0; i < leaf.keys.length; i++) {
        const k = leaf.keys[i];
        if (k > max) {
          passedMax = true;
          break;
        }
        if (k >= min) {
          rows.push(...leaf.data[i]);
          matchedKeys.push(k);
          hitCount++;
        }
      }
      const prefix = isFirstLeaf ? '访问起始叶子页' : '沿叶子链表 next 扫描';
      const message = `${prefix} ${leaf.id} (keys: [${leaf.keys.join(', ')}]) -> 收集 ${hitCount} 条`;
      steps.push(message);
      traceSteps.push({
        tree: treeKind,
        nodeId: leaf.id,
        message,
        ...(matchedKeys.length > 0 ? { matchedKeys } : {}),
      });
      if (passedMax || !leaf.next) {
        break;
      }
      leaf = leaf.next;
      visitedNodeIds.push(leaf.id);
      isFirstLeaf = false;
    }

    return {
      found: rows.length > 0,
      rows,
      visitedNodeIds,
      pageIOs: visitedNodeIds.length,
      backToTableIOs: 0,
      steps,
      primaryVisitedNodeIds: this.uniqueKeys ? [...visitedNodeIds] : [],
      secondaryVisitedNodeIds: this.uniqueKeys ? [] : [...visitedNodeIds],
      traceSteps,
      coveringIndexEligible: !this.uniqueKeys,
    };
  }

  static lookupBySecondary(secTree: BPlusTree, pkTree: BPlusTree, age: number): SearchResult {
    assertFiniteKey(age, 'age');

    const secResult = secTree.search(age);
    const visitedNodeIds = [...secResult.visitedNodeIds];
    const secondaryVisitedNodeIds = [...secResult.visitedNodeIds];
    const primaryVisitedNodeIds: string[] = [];
    const steps = secResult.steps.map(step => `[二级索引] ${step}`);
    const traceSteps: SearchTraceStep[] = (secResult.traceSteps ?? []).map(step => ({
      ...step,
      tree: 'secondary',
      message: `[二级索引] ${step.message}`,
    }));

    if (!secResult.found) {
      steps.push(`二级索引未命中 age=${age}，无需回表（逻辑读 ${secResult.pageIOs} 页）`);
      return {
        found: false,
        rows: [],
        visitedNodeIds,
        pageIOs: secResult.pageIOs,
        backToTableIOs: 0,
        steps,
        primaryVisitedNodeIds,
        secondaryVisitedNodeIds,
        traceSteps,
        coveringIndexEligible: true,
      };
    }

    const seenPks = new Set<number>();
    const pks: number[] = [];
    for (const row of secResult.rows) {
      if (!seenPks.has(row.id)) {
        seenPks.add(row.id);
        pks.push(row.id);
      }
    }

    steps.push(
      `[二级索引命中] 获取主键列表 [${pks.join(', ')}]（若为覆盖索引仅需 ${secResult.pageIOs} 次逻辑读）`
    );

    const rows: TableRow[] = [];
    let backToTableIOs = 0;

    for (const pk of pks) {
      const pkResult = pkTree.search(pk);
      backToTableIOs += pkResult.pageIOs;
      visitedNodeIds.push(...pkResult.visitedNodeIds);
      primaryVisitedNodeIds.push(...pkResult.visitedNodeIds);
      steps.push(`[回表 PK=${pk}] ${pkResult.steps.join(' -> ')}`);
      for (const pkStep of pkResult.traceSteps ?? []) {
        traceSteps.push({
          ...pkStep,
          tree: 'primary',
          isBackToTable: true,
          message: `[回表 PK=${pk}] ${pkStep.message}`,
        });
      }
      rows.push(...pkResult.rows);
    }

    const totalPageIOs = secResult.pageIOs + backToTableIOs;
    steps.push(
      `[I/O 汇总] 二级索引读 ${secResult.pageIOs} 页 + 回表 ${pks.length} 次读聚簇索引 ${backToTableIOs} 页 = 共 ${totalPageIOs} 页逻辑读`
    );

    return {
      found: rows.length > 0,
      rows,
      visitedNodeIds,
      pageIOs: totalPageIOs,
      backToTableIOs,
      steps,
      primaryVisitedNodeIds,
      secondaryVisitedNodeIds,
      traceSteps,
      coveringIndexEligible: true,
    };
  }

  // ==================== DELETE OPERATIONS ====================

  delete(key: number, row?: TableRow): void {
    this.deleteInternal(key, row);
  }

  deleteWithEvents(key: number, row?: TableRow): TreeMutationResult {
    const events: TreeMutationEvent[] = [];
    const mutated = this.deleteInternal(key, row, events);
    return { mutated, events };
  }

  private deleteInternal(key: number, row?: TableRow, events?: TreeMutationEvent[]): boolean {
    assertFiniteKey(key, 'key');
    if (row && !this.uniqueKeys) {
      assertFiniteKey(row.id, 'primary key (row.id)');
    }

    if (row) {
      const leaf = this.findLeafForComposite(key, row.id);
      const deleted = this.deleteSpecificRowFromLeaf(leaf, key, row);
      if (!deleted) return false;
      events?.push({
        kind: 'delete',
        nodeIds: [leaf.id],
        keys: [key],
        summary: `从叶子页 ${leaf.id} 删除键 ${key}`,
      });
      this.rebalanceAndRefreshAfterDelete(leaf, events);
      return true;
    }

    // Delete all entries with this key (for secondary indexes, matching keys may span multiple leaves)
    if (this.uniqueKeys) {
      const leaf = this.findLeafForComposite(key, 0);
      const deleted = this.deleteKeyFromLeaf(leaf, key);
      if (!deleted) return false;
      events?.push({
        kind: 'delete',
        nodeIds: [leaf.id],
        keys: [key],
        summary: `从叶子页 ${leaf.id} 删除键 ${key}`,
      });
      this.rebalanceAndRefreshAfterDelete(leaf, events);
      return true;
    }

    let deletedAny = false;
    while (true) {
      const target = this.findFirstEntryForKey(key);
      if (!target) break;
      const { leaf, index } = target;
      leaf.keys.splice(index, 1);
      leaf.data.splice(index, 1);
      deletedAny = true;
      events?.push({
        kind: 'delete',
        nodeIds: [leaf.id],
        keys: [key],
        summary: `从叶子页 ${leaf.id} 删除键 ${key}`,
      });
      this.rebalanceAndRefreshAfterDelete(leaf, events);
    }
    return deletedAny;
  }

  private findFirstEntryForKey(key: number): { leaf: BPlusTreeNode; index: number } | null {
    let leaf: BPlusTreeNode | null = this.findLowerBoundLeaf(key);
    while (leaf) {
      for (let i = 0; i < leaf.keys.length; i++) {
        if (leaf.keys[i] === key) {
          return { leaf, index: i };
        }
        if (leaf.keys[i] > key) {
          return null;
        }
      }
      leaf = leaf.next;
    }
    return null;
  }

  private deleteSpecificRowFromLeaf(leaf: BPlusTreeNode, key: number, row: TableRow): boolean {
    for (let i = 0; i < leaf.keys.length; i++) {
      if (leaf.keys[i] === key) {
        const rowIdx = leaf.data[i].findIndex(r => r.id === row.id);
        if (rowIdx !== -1) {
          leaf.data[i].splice(rowIdx, 1);
          if (leaf.data[i].length === 0) {
            leaf.keys.splice(i, 1);
            leaf.data.splice(i, 1);
          }
          return true;
        }
      }
    }
    return false;
  }

  private deleteKeyFromLeaf(leaf: BPlusTreeNode, key: number): boolean {
    const idx = leaf.keys.indexOf(key);
    if (idx === -1) return false;
    leaf.keys.splice(idx, 1);
    leaf.data.splice(idx, 1);
    return true;
  }

  private rebalanceAndRefreshAfterDelete(
    leaf: BPlusTreeNode,
    events?: TreeMutationEvent[]
  ): void {
    const affectedNodes: BPlusTreeNode[] = [leaf];

    if (leaf.keys.length < this.minKeys && leaf !== this.root) {
      const underflowAffected = this.handleUnderflow(leaf, events);
      affectedNodes.push(...underflowAffected);
    }

    // Shrink root if internal root becomes empty
    if (this.root.keys.length === 0 && !this.root.isLeaf && this.root.children.length > 0) {
      const oldRoot = this.root;
      this.root = oldRoot.children[0];
      this.root.parent = null;
      oldRoot.children = [];
    }

    // Refresh ancestor separators AFTER underflow handling and root contraction
    for (const node of affectedNodes) {
      if (this.isAttachedToRoot(node)) {
        this.refreshSeparatorsUpward(node);
      }
    }
  }

  private isAttachedToRoot(node: BPlusTreeNode): boolean {
    let cur: BPlusTreeNode | null = node;
    while (cur) {
      if (cur === this.root) return true;
      cur = cur.parent;
    }
    return false;
  }

  private handleUnderflow(
    startNode: BPlusTreeNode,
    events?: TreeMutationEvent[]
  ): BPlusTreeNode[] {
    const affected: BPlusTreeNode[] = [];
    let node: BPlusTreeNode | null = startNode;

    while (node && node !== this.root && node.keys.length < this.minKeys) {
      const parent: BPlusTreeNode | null = node.parent;
      if (!parent) break;

      const childIdx = parent.children.indexOf(node);
      if (childIdx < 0) break;

      if (childIdx > 0 && parent.children[childIdx - 1].keys.length > this.minKeys) {
        const leftSibling = parent.children[childIdx - 1];
        const borrowedKey = leftSibling.keys[leftSibling.keys.length - 1];
        this.borrowFromLeft(parent, childIdx);
        events?.push({
          kind: 'borrow',
          nodeIds: [node.id, leftSibling.id],
          keys: borrowedKey !== undefined ? [borrowedKey] : [],
          summary: `${node.isLeaf ? '叶子页' : '内部页'} ${node.id} 从左兄弟 ${leftSibling.id} 借入键 ${borrowedKey}`,
        });
        affected.push(node, parent);
        break;
      }

      if (childIdx < parent.children.length - 1 && parent.children[childIdx + 1].keys.length > this.minKeys) {
        const rightSibling = parent.children[childIdx + 1];
        const borrowedKey = rightSibling.keys[0];
        this.borrowFromRight(parent, childIdx);
        events?.push({
          kind: 'borrow',
          nodeIds: [node.id, rightSibling.id],
          keys: borrowedKey !== undefined ? [borrowedKey] : [],
          summary: `${node.isLeaf ? '叶子页' : '内部页'} ${node.id} 从右兄弟 ${rightSibling.id} 借入键 ${borrowedKey}`,
        });
        affected.push(node, rightSibling, parent);
        break;
      }

      if (childIdx > 0) {
        const leftSibling = parent.children[childIdx - 1];
        const mergedKey = parent.keys[childIdx - 1];
        const removedId = node.id;
        this.mergeWithLeft(parent, childIdx);
        events?.push({
          kind: 'merge',
          nodeIds: [leftSibling.id],
          keys: mergedKey !== undefined ? [mergedKey] : [],
          summary: `${node.isLeaf ? '叶子页' : '内部页'} ${removedId} 并入左兄弟 ${leftSibling.id}（移除分隔键 ${mergedKey}）`,
        });
        affected.push(leftSibling, parent);
      } else {
        const rightSibling = parent.children[childIdx + 1];
        const mergedKey = parent.keys[childIdx];
        const removedId = rightSibling.id;
        this.mergeWithRight(parent, childIdx);
        events?.push({
          kind: 'merge',
          nodeIds: [node.id],
          keys: mergedKey !== undefined ? [mergedKey] : [],
          summary: `${node.isLeaf ? '叶子页' : '内部页'} ${removedId} 并入左节点 ${node.id}（移除分隔键 ${mergedKey}）`,
        });
        affected.push(node, parent);
      }

      node = parent;
    }

    return affected;
  }

  private borrowFromLeft(parent: BPlusTreeNode, childIdx: number): void {
    const node = parent.children[childIdx];
    const leftSibling = parent.children[childIdx - 1];

    if (node.isLeaf) {
      const borrowedKey = leftSibling.keys.pop()!;
      const borrowedData = leftSibling.data.pop()!;

      node.keys.unshift(borrowedKey);
      node.data.unshift(borrowedData);
      this.setSeparatorFromChild(parent, childIdx - 1, node);
    } else {
      const borrowedChild = leftSibling.children.pop()!;
      leftSibling.keys.pop();
      if (!this.uniqueKeys) {
        leftSibling.separatorPks?.pop();
      }

      const oldFirstChild = node.children[0];
      node.children.unshift(borrowedChild);
      borrowedChild.parent = node;

      const sep = this.getSubtreeMinComposite(oldFirstChild)!;
      node.keys.unshift(sep.key);
      if (!this.uniqueKeys) {
        node.separatorPks = node.separatorPks ?? [];
        node.separatorPks.unshift(sep.pk);
      }

      this.setSeparatorFromChild(parent, childIdx - 1, node);
    }
  }

  private borrowFromRight(parent: BPlusTreeNode, childIdx: number): void {
    const node = parent.children[childIdx];
    const rightSibling = parent.children[childIdx + 1];

    if (node.isLeaf) {
      const borrowedKey = rightSibling.keys.shift()!;
      const borrowedData = rightSibling.data.shift()!;

      node.keys.push(borrowedKey);
      node.data.push(borrowedData);
      // rightSibling is guaranteed non-empty because borrowFromRight requires keys.length > minKeys >= 1
      this.setSeparatorFromChild(parent, childIdx, rightSibling);
    } else {
      const borrowedChild = rightSibling.children.shift()!;
      rightSibling.keys.shift();
      if (!this.uniqueKeys) {
        rightSibling.separatorPks?.shift();
      }

      node.children.push(borrowedChild);
      borrowedChild.parent = node;

      const sep = this.getSubtreeMinComposite(borrowedChild)!;
      node.keys.push(sep.key);
      if (!this.uniqueKeys) {
        node.separatorPks = node.separatorPks ?? [];
        node.separatorPks.push(sep.pk);
      }

      this.setSeparatorFromChild(parent, childIdx, rightSibling);
    }
  }

  private mergeWithLeft(parent: BPlusTreeNode, childIdx: number): void {
    const node = parent.children[childIdx];
    const leftSibling = parent.children[childIdx - 1];

    if (node.isLeaf) {
      leftSibling.keys.push(...node.keys);
      leftSibling.data.push(...node.data);
      leftSibling.next = node.next;
      if (node.next) {
        node.next.prev = leftSibling;
      }
      node.next = null;
      node.prev = null;
      node.parent = null;
    } else {
      // Derive pulled-down separator from live subtree minimum to avoid propagating stale parent keys
      const bridge = this.getSubtreeMinComposite(node.children[0])!;
      leftSibling.keys.push(bridge.key, ...node.keys);
      if (!this.uniqueKeys) {
        leftSibling.separatorPks = leftSibling.separatorPks ?? [];
        leftSibling.separatorPks.push(bridge.pk, ...(node.separatorPks ?? []));
      }
      leftSibling.children.push(...node.children);
      node.children.forEach(child => {
        child.parent = leftSibling;
      });
      node.children = [];
      node.parent = null;
    }

    parent.keys.splice(childIdx - 1, 1);
    if (!this.uniqueKeys) {
      parent.separatorPks?.splice(childIdx - 1, 1);
    }
    parent.children.splice(childIdx, 1);
  }

  private mergeWithRight(parent: BPlusTreeNode, childIdx: number): void {
    const node = parent.children[childIdx];
    const rightSibling = parent.children[childIdx + 1];

    if (node.isLeaf) {
      node.keys.push(...rightSibling.keys);
      node.data.push(...rightSibling.data);
      node.next = rightSibling.next;
      if (rightSibling.next) {
        rightSibling.next.prev = node;
      }
      rightSibling.next = null;
      rightSibling.prev = null;
      rightSibling.parent = null;
    } else {
      const bridge = this.getSubtreeMinComposite(rightSibling.children[0])!;
      node.keys.push(bridge.key, ...rightSibling.keys);
      if (!this.uniqueKeys) {
        node.separatorPks = node.separatorPks ?? [];
        node.separatorPks.push(bridge.pk, ...(rightSibling.separatorPks ?? []));
      }
      node.children.push(...rightSibling.children);
      rightSibling.children.forEach(child => {
        child.parent = node;
      });
      rightSibling.children = [];
      rightSibling.parent = null;
    }

    parent.keys.splice(childIdx, 1);
    if (!this.uniqueKeys) {
      parent.separatorPks?.splice(childIdx, 1);
    }
    parent.children.splice(childIdx + 1, 1);
  }

  private getSubtreeMinComposite(node: BPlusTreeNode): CompositeKey | undefined {
    const leftmost = this.getLeftmostLeaf(node);
    if (leftmost.keys.length === 0) return undefined;
    return {
      key: leftmost.keys[0],
      pk: leftmost.data[0][0].id,
    };
  }

  private setSeparatorFromChild(parent: BPlusTreeNode, sepIdx: number, rightChild: BPlusTreeNode): void {
    const minComp = this.getSubtreeMinComposite(rightChild);
    if (!minComp) return;
    parent.keys[sepIdx] = minComp.key;
    if (!this.uniqueKeys) {
      parent.separatorPks = parent.separatorPks ?? [];
      parent.separatorPks[sepIdx] = minComp.pk;
    }
  }

  private refreshSeparatorsUpward(startNode: BPlusTreeNode): void {
    let node: BPlusTreeNode | null = startNode;

    while (node && node.parent) {
      const parent: BPlusTreeNode = node.parent;
      const idx = parent.children.indexOf(node);
      if (idx < 0) return;

      if (idx > 0) {
        this.setSeparatorFromChild(parent, idx - 1, node);
      }

      node = parent;
    }
  }

  // ==================== SERIALIZATION & FACTORY ====================

  toSerializableTree(indexType: 'primary' | 'secondary'): SerializableBPlusTreeNode {
    const serializeNode = (node: BPlusTreeNode): SerializableBPlusTreeNode => {
      const base: SerializableBPlusTreeNode = {
        id: node.id,
        isLeaf: node.isLeaf,
        keys: [...node.keys],
        next: node.next ? { id: node.next.id, isLeaf: node.next.isLeaf } : null,
        prev: node.prev ? { id: node.prev.id, isLeaf: node.prev.isLeaf } : null,
      };

      if (node.isLeaf) {
        if (indexType === 'secondary') {
          const secondaryData: SecondaryLeafEntry[][] = node.data.map(bucket =>
            bucket.map(row => ({ key: this.keySelector(row), pk: row.id }))
          );
          base.data = secondaryData;
        } else {
          base.data = node.data.map(bucket =>
            bucket.map(row => ({ id: row.id, name: row.name, age: row.age }))
          );
        }
      } else {
        if (!this.uniqueKeys && node.separatorPks) {
          base.separatorPks = [...node.separatorPks];
        }
        base.children = node.children.map(serializeNode);
      }

      return base;
    };

    return serializeNode(this.root);
  }

  static fromRows(
    rows: TableRow[],
    keySelector: KeySelector = r => r.id,
    options: BPlusTreeOptions = {}
  ): BPlusTree {
    const tree = new BPlusTree(keySelector, options);
    for (const row of rows) {
      tree.insert(row);
    }
    return tree;
  }
}
