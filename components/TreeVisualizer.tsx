import React, { useMemo, useState, useRef, useEffect, useCallback, useId } from 'react';
import * as d3 from 'd3';
import { RotateCcw, Download, Image as ImageIcon } from 'lucide-react';
import { BPlusTreeNode } from '../types';
import { exportPngFile, exportSvgFile } from '../utils/exportSvg';

export type OrderOption = 3 | 4 | 5;
export type DisplayDensity = 'detail' | 'compact';
export type ThemeMode = 'light' | 'dark';
export type TreeMutationKind = 'insert' | 'delete' | 'split' | 'borrow' | 'merge';

export interface TreeMutationEvent {
  kind: TreeMutationKind;
  nodeIds: string[];
  keys: number[];
  summary: string;
}

export interface TreeStats {
  order: number;
  height: number;
  totalPages: number;
  leafPages: number;
  internalPages: number;
  totalKeys: number;
  avgFillFactor: number;
}

export interface TreeVisualizerProps {
  root: BPlusTreeNode;
  onNodeClick?: (nodeAttributes: any) => void;
  indexType: 'primary' | 'secondary';
  title?: string;
  stats?: TreeStats;
  order?: OrderOption;
  onOrderChange?: (order: OrderOption) => void;
  displayMode?: DisplayDensity;
  onDisplayModeChange?: (mode: DisplayDensity) => void;
  theme?: ThemeMode;
  highlightedNodeIds?: string[];
  activeNodeId?: string | null;
  matchedKeys?: number[];
  mutationEvents?: TreeMutationEvent[];
  mutationVersion?: number;
}

interface HierarchyNodeData {
  name: string;
  rawId: string;
  attributes: {
    id: string;
    keys: number[];
    data?: any[][];
    separatorPks?: number[];
    isLeaf: boolean;
    nextId?: string | null;
    indexType: 'primary' | 'secondary';
  };
  children: HierarchyNodeData[];
}

interface ThemePalette {
  canvasBg: string;
  canvasGridDot: string;
  linkDefault: string;
  linkSelected: string;
  linkHighlighted: string;
  leafLinkStroke: string;
  leafBadgeBg: string;
  leafBadgeBorder: string;
  leafBadgeText: string;
  rangeBg: string;
  rangeBorder: string;
  rangeText: string;
  rangeBgHighlighted: string;
  rangeBorderHighlighted: string;
  rangeTextHighlighted: string;
  internalFill: string;
  internalStroke: string;
  internalHeaderText: string;
  internalSlotBg: string;
  internalSlotBorder: string;
  internalKeyText: string;
  internalSubText: string;
  leafFill: string;
  leafStroke: string;
  leafHeaderText: string;
  leafSlotBg: string;
  leafSlotBorder: string;
  leafKeyText: string;
  leafPayloadText: string;
  pageIdText: string;
  headerDivider: string;
  emptyText: string;
  selectedFill: string;
  selectedStroke: string;
  childSelectedFill: string;
  childSelectedStroke: string;
  highlightedFill: string;
  highlightedStroke: string;
  activeHaloStroke: string;
  matchedSlotBg: string;
  matchedSlotBorder: string;
  matchedKeyText: string;
  matchedPayloadText: string;
  focusRingStroke: string;
  pointerDotFill: string;
  pointerDotHighlighted: string;
}

const LIGHT_PALETTE: ThemePalette = {
  canvasBg: '#f8fafc',
  canvasGridDot: '#cbd5e1',
  linkDefault: '#cbd5e1',
  linkSelected: '#8b5cf6',
  linkHighlighted: '#4f46e5',
  leafLinkStroke: '#3b82f6',
  leafBadgeBg: '#eff6ff',
  leafBadgeBorder: '#93c5fd',
  leafBadgeText: '#1d4ed8',
  rangeBg: '#ffffff',
  rangeBorder: '#cbd5e1',
  rangeText: '#334155',
  rangeBgHighlighted: '#eef2ff',
  rangeBorderHighlighted: '#6366f1',
  rangeTextHighlighted: '#3730a3',
  internalFill: '#eff6ff',
  internalStroke: '#3b82f6',
  internalHeaderText: '#1d4ed8',
  internalSlotBg: '#ffffff',
  internalSlotBorder: '#bfdbfe',
  internalKeyText: '#1e40af',
  internalSubText: '#64748b',
  leafFill: '#ecfdf5',
  leafStroke: '#10b981',
  leafHeaderText: '#047857',
  leafSlotBg: '#ffffff',
  leafSlotBorder: '#a7f3d0',
  leafKeyText: '#065f46',
  leafPayloadText: '#475569',
  pageIdText: '#64748b',
  headerDivider: 'rgba(100, 116, 139, 0.22)',
  emptyText: '#94a3b8',
  selectedFill: '#fffbeb',
  selectedStroke: '#d97706',
  childSelectedFill: '#f5f3ff',
  childSelectedStroke: '#7c3aed',
  highlightedFill: '#eef2ff',
  highlightedStroke: '#4f46e5',
  activeHaloStroke: '#0ea5e9',
  matchedSlotBg: '#fef3c7',
  matchedSlotBorder: '#f59e0b',
  matchedKeyText: '#92400e',
  matchedPayloadText: '#78350f',
  focusRingStroke: '#6366f1',
  pointerDotFill: '#94a3b8',
  pointerDotHighlighted: '#4f46e5',
};

const DARK_PALETTE: ThemePalette = {
  canvasBg: '#0f172a',
  canvasGridDot: '#334155',
  linkDefault: '#475569',
  linkSelected: '#a78bfa',
  linkHighlighted: '#818cf8',
  leafLinkStroke: '#60a5fa',
  leafBadgeBg: '#1e293b',
  leafBadgeBorder: '#3b82f6',
  leafBadgeText: '#93c5fd',
  rangeBg: '#1e293b',
  rangeBorder: '#475569',
  rangeText: '#e2e8f0',
  rangeBgHighlighted: '#312e81',
  rangeBorderHighlighted: '#818cf8',
  rangeTextHighlighted: '#e0e7ff',
  internalFill: '#0c1e3d',
  internalStroke: '#60a5fa',
  internalHeaderText: '#93c5fd',
  internalSlotBg: '#172554',
  internalSlotBorder: '#3b82f6',
  internalKeyText: '#eff6ff',
  internalSubText: '#94a3b8',
  leafFill: '#062c22',
  leafStroke: '#34d399',
  leafHeaderText: '#6ee7b7',
  leafSlotBg: '#064e3b',
  leafSlotBorder: '#10b981',
  leafKeyText: '#ecfdf5',
  leafPayloadText: '#cbd5e1',
  pageIdText: '#94a3b8',
  headerDivider: 'rgba(148, 163, 184, 0.25)',
  emptyText: '#64748b',
  selectedFill: '#451a03',
  selectedStroke: '#fbbf24',
  childSelectedFill: '#2e1065',
  childSelectedStroke: '#a78bfa',
  highlightedFill: '#1e1b4b',
  highlightedStroke: '#818cf8',
  activeHaloStroke: '#38bdf8',
  matchedSlotBg: '#78350f',
  matchedSlotBorder: '#fbbf24',
  matchedKeyText: '#fef3c7',
  matchedPayloadText: '#fde68a',
  focusRingStroke: '#818cf8',
  pointerDotFill: '#64748b',
  pointerDotHighlighted: '#818cf8',
};

const MUTATION_PRIORITY: Record<TreeMutationKind, number> = {
  split: 5,
  merge: 4,
  borrow: 3,
  delete: 2,
  insert: 1,
};

const MUTATION_META: Record<
  TreeMutationKind,
  {
    label: string;
    strokeLight: string;
    fillLight: string;
    strokeDark: string;
    fillDark: string;
    badgeDot: string;
  }
> = {
  split: {
    label: '分裂',
    strokeLight: '#f59e0b',
    fillLight: '#fffbeb',
    strokeDark: '#fbbf24',
    fillDark: '#451a03',
    badgeDot: 'bg-amber-500',
  },
  borrow: {
    label: '借键',
    strokeLight: '#8b5cf6',
    fillLight: '#f5f3ff',
    strokeDark: '#a78bfa',
    fillDark: '#2e1065',
    badgeDot: 'bg-violet-500',
  },
  merge: {
    label: '合并',
    strokeLight: '#f43f5e',
    fillLight: '#fff1f2',
    strokeDark: '#fb7185',
    fillDark: '#4c0519',
    badgeDot: 'bg-rose-500',
  },
  insert: {
    label: '插入',
    strokeLight: '#10b981',
    fillLight: '#ecfdf5',
    strokeDark: '#34d399',
    fillDark: '#064e3b',
    badgeDot: 'bg-emerald-500',
  },
  delete: {
    label: '删除',
    strokeLight: '#ea580c',
    fillLight: '#fff7ed',
    strokeDark: '#fb923c',
    fillDark: '#431407',
    badgeDot: 'bg-orange-500',
  },
};

const ORDER_OPTIONS: OrderOption[] = [3, 4, 5];
const MIN_SCALE = 0.1;
const MAX_SCALE = 3;
const FIT_PADDING = 64;
const LEAF_LINK_MARGIN = 8;
const MUTATION_DISPLAY_MS = 3500;
const LEAF_BADGE_WIDTH = 66;
const LEAF_BADGE_HEIGHT = 18;
const RANGE_BADGE_HEIGHT = 18;
const RECORD_LINE_HEIGHT = 14;
const SEPARATOR_PK_HEIGHT = 12;

const MONO_FONT_FAMILY =
  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace';
const SANS_FONT_FAMILY =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

const convertToHierarchy = (
  node: BPlusTreeNode,
  indexType: 'primary' | 'secondary'
): HierarchyNodeData => {
  if (node.isLeaf) {
    return {
      name: `Leaf-${node.id}`,
      rawId: node.id,
      attributes: {
        id: node.id,
        keys: node.keys,
        data: node.data,
        isLeaf: true,
        nextId: node.next ? `Leaf-${node.next.id}` : null,
        indexType,
      },
      children: [],
    };
  }
  return {
    name: `Internal-${node.id}`,
    rawId: node.id,
    attributes: {
      id: node.id,
      keys: node.keys,
      separatorPks: node.separatorPks,
      isLeaf: false,
      indexType,
    },
    children: node.children.map(child => convertToHierarchy(child, indexType)),
  };
};

const computeFallbackStats = (root: BPlusTreeNode, order: number): TreeStats => {
  if (!root) {
    return {
      order,
      height: 0,
      totalPages: 0,
      leafPages: 0,
      internalPages: 0,
      totalKeys: 0,
      avgFillFactor: 0,
    };
  }

  let height = 0;
  let totalPages = 0;
  let leafPages = 0;
  let internalPages = 0;
  let totalKeys = 0;

  const visited = new Set<string>();
  const queue: Array<{ node: BPlusTreeNode; depth: number }> = [{ node: root, depth: 1 }];

  while (queue.length > 0) {
    const { node, depth } = queue.shift()!;
    if (visited.has(node.id)) continue;
    visited.add(node.id);

    totalPages += 1;
    totalKeys += node.keys.length;
    if (depth > height) height = depth;

    if (node.isLeaf) {
      leafPages += 1;
    } else {
      internalPages += 1;
      for (const child of node.children) {
        queue.push({ node: child, depth: depth + 1 });
      }
    }
  }

  const maxKeysPerPage = Math.max(1, order - 1);
  const avgFillFactor = totalPages > 0 ? totalKeys / (totalPages * maxKeysPerPage) : 0;

  return {
    order,
    height,
    totalPages,
    leafPages,
    internalPages,
    totalKeys,
    avgFillFactor,
  };
};

const formatFillPercent = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '0%';
  const pct = value <= 1 ? value * 100 : value;
  return `${Math.round(Math.max(0, Math.min(100, pct)))}%`;
};

const formatRangeLabel = (keys: number[], childIndex: number): string => {
  if (keys.length === 0) return '';
  if (childIndex === 0) return `< ${keys[0]}`;
  if (childIndex === keys.length) return `>= ${keys[keys.length - 1]}`;
  return `[${keys[childIndex - 1]}, ${keys[childIndex]})`;
};

const estimateCapsuleWidth = (text: string): number => {
  return Math.max(36, Math.ceil(text.length * 6.4 + 14));
};

const TreeVisualizer: React.FC<TreeVisualizerProps> = ({
  root,
  onNodeClick,
  indexType,
  title,
  stats,
  order,
  onOrderChange,
  displayMode,
  onDisplayModeChange,
  theme = 'light',
  highlightedNodeIds,
  activeNodeId = null,
  matchedKeys,
  mutationEvents,
  mutationVersion,
}) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const currentTransformRef = useRef<d3.ZoomTransform>(d3.zoomIdentity);
  const hasAutoFittedRef = useRef(false);
  const hasUserInteractedRef = useRef(false);
  const lastIndexTypeRef = useRef(indexType);
  const lastActiveNodeIdRef = useRef<string | null>(null);
  const lastLayoutModeRef = useRef<string>('');
  const nodeElementRefs = useRef<Map<string, SVGGElement>>(new Map());

  const mutationTimerRef = useRef<number | null>(null);
  const lastMutationVersionRef = useRef<number | undefined>(undefined);
  const lastMutationEventsRef = useRef<TreeMutationEvent[] | undefined>(undefined);

  const idPrefix = useId().replace(/:/g, '');
  const palette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  const isDark = theme === 'dark';

  const [internalDisplayMode, setInternalDisplayMode] = useState<DisplayDensity>('detail');
  const effectiveDisplayMode: DisplayDensity = displayMode ?? internalDisplayMode;
  const isCompact = effectiveDisplayMode === 'compact';

  const handleDisplayModeSwitch = useCallback(
    (nextMode: DisplayDensity) => {
      if (displayMode === undefined) {
        setInternalDisplayMode(nextMode);
      }
      onDisplayModeChange?.(nextMode);
    },
    [displayMode, onDisplayModeChange]
  );

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [zoomPercent, setZoomPercent] = useState<number>(100);
  const [activeMutationState, setActiveMutationState] = useState<{
    events: TreeMutationEvent[];
    nodeKindMap: Map<string, TreeMutationKind>;
    token: number;
  } | null>(null);

  const effectiveOrder = order ?? stats?.order ?? 4;

  const effectiveStats = useMemo<TreeStats>(() => {
    if (stats) return stats;
    return computeFallbackStats(root, effectiveOrder);
  }, [stats, root, effectiveOrder]);

  const highlightedSet = useMemo(
    () => new Set(highlightedNodeIds ?? []),
    [highlightedNodeIds]
  );
  const matchedKeySet = useMemo(() => new Set(matchedKeys ?? []), [matchedKeys]);

  // Clear mutation timer on unmount
  useEffect(() => {
    return () => {
      if (mutationTimerRef.current !== null) {
        window.clearTimeout(mutationTimerRef.current);
        mutationTimerRef.current = null;
      }
    };
  }, []);

  // Trigger brief semantic pulse + summary badge on new mutation events
  useEffect(() => {
    const hasEvents = Boolean(mutationEvents && mutationEvents.length > 0);
    if (!hasEvents) {
      if (mutationVersion !== undefined) {
        lastMutationVersionRef.current = mutationVersion;
      }
      lastMutationEventsRef.current = mutationEvents;
      return;
    }

    const versionChanged =
      mutationVersion !== undefined
        ? mutationVersion !== lastMutationVersionRef.current
        : mutationEvents !== lastMutationEventsRef.current;

    if (!versionChanged) return;

    lastMutationVersionRef.current = mutationVersion;
    lastMutationEventsRef.current = mutationEvents;

    const nodeKindMap = new Map<string, TreeMutationKind>();
    for (const evt of mutationEvents!) {
      for (const nodeId of evt.nodeIds) {
        const existing = nodeKindMap.get(nodeId);
        if (!existing || MUTATION_PRIORITY[evt.kind] > MUTATION_PRIORITY[existing]) {
          nodeKindMap.set(nodeId, evt.kind);
        }
      }
    }

    setActiveMutationState(prev => ({
      events: mutationEvents!,
      nodeKindMap,
      token: (prev?.token ?? 0) + 1,
    }));

    if (mutationTimerRef.current !== null) {
      window.clearTimeout(mutationTimerRef.current);
    }
    mutationTimerRef.current = window.setTimeout(() => {
      setActiveMutationState(null);
      mutationTimerRef.current = null;
    }, MUTATION_DISPLAY_MS);
  }, [mutationEvents, mutationVersion]);

  // Marker IDs isolated per instance via useId()
  const arrowId = `${idPrefix}-arrow`;
  const arrowHighlightedId = `${idPrefix}-arrow-highlighted`;
  const arrowSelectedId = `${idPrefix}-arrow-selected`;
  const arrowBlueId = `${idPrefix}-arrow-blue`;
  const arrowBlueReverseId = `${idPrefix}-arrow-blue-reverse`;

  const layoutMetrics = useMemo(() => {
    const headerHeight = isCompact ? 20 : 24;
    const bodyPadTop = isCompact ? 5 : 8;
    const bodyPadBottom = isCompact ? 5 : 8;
    const keyRowHeight = isCompact ? 22 : 24;
    const slotGap = isCompact ? 4 : 6;
    const padX = isCompact ? 8 : 10;
    const horizontalGap = isCompact ? 76 : 88;
    const verticalGap = isCompact ? 64 : 92;

    return {
      headerHeight,
      bodyPadTop,
      bodyPadBottom,
      keyRowHeight,
      slotGap,
      padX,
      horizontalGap,
      verticalGap,
      internalBaseHeight: headerHeight + bodyPadTop + keyRowHeight + bodyPadBottom,
    };
  }, [isCompact]);

  // D3 layout with dynamic per-depth spacing and uniform nodeWidth tailored to order & density
  const { nodes, links, leafLinks, nodeHeights, nodeWidth, nodesByDepth } = useMemo(() => {
    if (!root) {
      return {
        nodes: [] as d3.HierarchyPointNode<HierarchyNodeData>[],
        links: [] as d3.HierarchyPointLink<HierarchyNodeData>[],
        leafLinks: [] as Array<{
          source: d3.HierarchyPointNode<HierarchyNodeData>;
          target: d3.HierarchyPointNode<HierarchyNodeData>;
        }>,
        nodeHeights: new Map<d3.HierarchyPointNode<HierarchyNodeData>, number>(),
        nodeWidth: isCompact ? 160 : 220,
        nodesByDepth: new Map<number, d3.HierarchyPointNode<HierarchyNodeData>[]>(),
      };
    }

    const hierarchyData = convertToHierarchy(root, indexType);
    const rootHierarchy = d3.hierarchy<HierarchyNodeData>(hierarchyData);

    let maxKeysInTree = 0;
    rootHierarchy.each(d => {
      if (d.data.attributes.keys.length > maxKeysInTree) {
        maxKeysInTree = d.data.attributes.keys.length;
      }
    });

    const capacity = Math.max(effectiveOrder - 1, maxKeysInTree, 2);
    const slotMin = isCompact ? 42 : indexType === 'primary' ? 74 : 58;
    const minHeaderWidth = isCompact ? 156 : 190;
    const computedNodeWidth = Math.max(
      minHeaderWidth,
      capacity * slotMin + Math.max(0, capacity - 1) * layoutMetrics.slotGap + layoutMetrics.padX * 2
    );

    const treeLayout = d3
      .tree<HierarchyNodeData>()
      .nodeSize([computedNodeWidth + layoutMetrics.horizontalGap, layoutMetrics.internalBaseHeight + layoutMetrics.verticalGap]);
    const treeData = treeLayout(rootHierarchy);

    const nodesArr = treeData.descendants();
    const heights = new Map<d3.HierarchyPointNode<HierarchyNodeData>, number>();
    const maxHeightByDepth = new Map<number, number>();
    const depthGroups = new Map<number, d3.HierarchyPointNode<HierarchyNodeData>[]>();

    nodesArr.forEach(node => {
      const { isLeaf, data: rowData, separatorPks } = node.data.attributes;
      let h = layoutMetrics.internalBaseHeight;

      if (!isCompact) {
        if (!isLeaf && separatorPks && separatorPks.length > 0) {
          h += SEPARATOR_PK_HEIGHT + 2;
        } else if (isLeaf && rowData) {
          let maxRecords = 0;
          rowData.forEach((records: any[]) => {
            if (records && records.length > maxRecords) {
              maxRecords = records.length;
            }
          });
          if (maxRecords > 0) {
            h += 5 + maxRecords * RECORD_LINE_HEIGHT;
          }
        }
      }

      heights.set(node, h);
      const prevMax = maxHeightByDepth.get(node.depth) ?? 0;
      if (h > prevMax) {
        maxHeightByDepth.set(node.depth, h);
      }

      const group = depthGroups.get(node.depth);
      if (group) {
        group.push(node);
      } else {
        depthGroups.set(node.depth, [node]);
      }
    });

    // Recompute y coordinates per depth so tall nodes never overlap lower levels
    const maxDepth = nodesArr.reduce((acc, n) => Math.max(acc, n.depth), 0);
    const yByDepth = new Map<number, number>();
    let currentY = 0;
    for (let depth = 0; depth <= maxDepth; depth++) {
      yByDepth.set(depth, currentY);
      const depthHeight = maxHeightByDepth.get(depth) ?? layoutMetrics.internalBaseHeight;
      currentY += depthHeight + layoutMetrics.verticalGap;
    }

    nodesArr.forEach(node => {
      node.y = yByDepth.get(node.depth) ?? node.y;
    });

    depthGroups.forEach(group => {
      group.sort((a, b) => a.x - b.x);
    });

    const linksArr = treeData.links();
    const leaves = treeData.leaves();
    const leavesByName = new Map(leaves.map(l => [l.data.name, l]));
    const leafLinksArr: Array<{
      source: d3.HierarchyPointNode<HierarchyNodeData>;
      target: d3.HierarchyPointNode<HierarchyNodeData>;
    }> = [];

    for (const leaf of leaves) {
      const nextId = leaf.data.attributes.nextId;
      if (nextId && leavesByName.has(nextId)) {
        leafLinksArr.push({ source: leaf, target: leavesByName.get(nextId)! });
      }
    }

    return {
      nodes: nodesArr,
      links: linksArr,
      leafLinks: leafLinksArr,
      nodeHeights: heights,
      nodeWidth: computedNodeWidth,
      nodesByDepth: depthGroups,
    };
  }, [root, indexType, effectiveOrder, isCompact, layoutMetrics]);

  // Clear stale selection if selected node no longer exists
  useEffect(() => {
    if (selectedNodeId !== null && !nodes.some(n => n.data.name === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [nodes, selectedNodeId]);

  // Compute slot layout helper for pointer anchor alignment
  const getSlotGeometry = useCallback(
    (keyCount: number) => {
      const count = Math.max(1, keyCount);
      const innerWidth = nodeWidth - layoutMetrics.padX * 2;
      const totalGap = Math.max(0, count - 1) * layoutMetrics.slotGap;
      const slotWidth = Math.max(18, (innerWidth - totalGap) / count);
      return {
        startX: layoutMetrics.padX,
        slotWidth,
        gap: layoutMetrics.slotGap,
      };
    },
    [nodeWidth, layoutMetrics.padX, layoutMetrics.slotGap]
  );

  const getPointerAnchorX = useCallback(
    (parentNode: d3.HierarchyPointNode<HierarchyNodeData>, childIndex: number): number => {
      const keyCount = parentNode.data.attributes.keys.length;
      if (keyCount === 0) return parentNode.x + nodeWidth / 2;
      const { startX, slotWidth, gap } = getSlotGeometry(keyCount);
      let localX: number;
      if (childIndex === 0) {
        localX = Math.max(12, startX - gap / 2);
      } else if (childIndex >= keyCount) {
        localX = Math.min(nodeWidth - 12, startX + keyCount * slotWidth + (keyCount - 1) * gap + gap / 2);
      } else {
        localX = startX + childIndex * slotWidth + (childIndex - 0.5) * gap;
      }
      return parentNode.x + localX;
    },
    [getSlotGeometry, nodeWidth]
  );

  // Keep latest layout accessible inside ResizeObserver and imperative zoom helpers
  const layoutRef = useRef({ nodes, nodeHeights, nodeWidth, baseHeight: layoutMetrics.internalBaseHeight });
  layoutRef.current = { nodes, nodeHeights, nodeWidth, baseHeight: layoutMetrics.internalBaseHeight };

  const applyAutoFit = useCallback((animate: boolean): boolean => {
    const wrapperEl = wrapperRef.current;
    const svgEl = svgRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    const {
      nodes: currentNodes,
      nodeHeights: currentHeights,
      nodeWidth: currentNodeWidth,
      baseHeight,
    } = layoutRef.current;

    if (!wrapperEl || !svgEl || !zoomBehavior || currentNodes.length === 0) {
      return false;
    }

    const { width: wrapperWidth, height: wrapperHeight } = wrapperEl.getBoundingClientRect();
    if (wrapperWidth <= 0 || wrapperHeight <= 0) {
      return false;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;

    currentNodes.forEach(d => {
      const h = currentHeights.get(d) ?? baseHeight;
      if (d.x < minX) minX = d.x;
      if (d.x + currentNodeWidth > maxX) maxX = d.x + currentNodeWidth;
      if (d.y < minY) minY = d.y;
      if (d.y + h > maxY) maxY = d.y + h;
    });

    const treeWidth = Math.max(1, maxX - minX);
    const treeHeight = Math.max(1, maxY - minY);

    const topToolbarOffset = 68;
    const bottomOffset = 28;
    const availableWidth = Math.max(1, wrapperWidth - FIT_PADDING * 2);
    const availableHeight = Math.max(1, wrapperHeight - topToolbarOffset - bottomOffset);

    const scaleX = availableWidth / treeWidth;
    const scaleY = availableHeight / treeHeight;
    const scale = Math.max(MIN_SCALE, Math.min(1, scaleX, scaleY));

    const treeCenterX = minX + treeWidth / 2;
    const treeCenterY = minY + treeHeight / 2;

    const translateX = wrapperWidth / 2 - treeCenterX * scale;
    const usableCenterY = topToolbarOffset + availableHeight / 2;
    const topAlignedY = topToolbarOffset - minY * scale;
    const centeredY = usableCenterY - treeCenterY * scale;
    const translateY = treeHeight * scale <= availableHeight ? centeredY : topAlignedY;

    const targetTransform = d3.zoomIdentity.translate(translateX, translateY).scale(scale);
    const svg = d3.select(svgEl);
    svg.interrupt();

    if (animate) {
      svg.transition().duration(420).call(zoomBehavior.transform, targetTransform);
    } else {
      svg.call(zoomBehavior.transform, targetTransform);
    }

    return true;
  }, []);

  const focusNodeById = useCallback((targetRawId: string): boolean => {
    const wrapperEl = wrapperRef.current;
    const svgEl = svgRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    const {
      nodes: currentNodes,
      nodeHeights: currentHeights,
      nodeWidth: currentNodeWidth,
      baseHeight,
    } = layoutRef.current;

    if (!wrapperEl || !svgEl || !zoomBehavior) return false;
    const targetNode = currentNodes.find(n => n.data.rawId === targetRawId);
    if (!targetNode) return false;

    const { width: wrapperWidth, height: wrapperHeight } = wrapperEl.getBoundingClientRect();
    if (wrapperWidth <= 0 || wrapperHeight <= 0) return false;

    const nodeH = currentHeights.get(targetNode) ?? baseHeight;
    const nodeCenterX = targetNode.x + currentNodeWidth / 2;
    const nodeCenterY = targetNode.y + nodeH / 2;

    const currentScale = currentTransformRef.current.k;
    const targetScale = Math.max(
      MIN_SCALE,
      Math.min(MAX_SCALE, currentScale < 0.55 ? 0.8 : currentScale)
    );

    const translateX = wrapperWidth / 2 - nodeCenterX * targetScale;
    const translateY = wrapperHeight / 2 - nodeCenterY * targetScale;
    const targetTransform = d3.zoomIdentity.translate(translateX, translateY).scale(targetScale);

    const svg = d3.select(svgEl);
    svg.interrupt();
    svg.transition().duration(380).call(zoomBehavior.transform, targetTransform);
    return true;
  }, []);

  // Persist d3.zoom behavior once and observe container resizing
  useEffect(() => {
    const svgEl = svgRef.current;
    const gEl = gRef.current;
    const wrapperEl = wrapperRef.current;
    if (!svgEl || !gEl || !wrapperEl) return;

    const svg = d3.select(svgEl);
    const g = d3.select(gEl);

    const zoomBehavior = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([MIN_SCALE, MAX_SCALE])
      .on('zoom', event => {
        if (event.sourceEvent) {
          hasUserInteractedRef.current = true;
        }
        currentTransformRef.current = event.transform;
        g.attr('transform', event.transform.toString());
        const nextPercent = Math.round(event.transform.k * 100);
        setZoomPercent(prev => (prev === nextPercent ? prev : nextPercent));
      });

    zoomBehaviorRef.current = zoomBehavior;
    svg.on('.zoom', null);
    svg.call(zoomBehavior);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (!hasAutoFittedRef.current || !hasUserInteractedRef.current) {
          if (applyAutoFit(false)) {
            hasAutoFittedRef.current = true;
          }
        }
      });
      observer.observe(wrapperEl);
    }

    return () => {
      svg.interrupt();
      svg.on('.zoom', null);
      zoomBehaviorRef.current = null;
      if (observer) {
        observer.disconnect();
      }
    };
  }, [applyAutoFit]);

  // Auto-fit on mount, indexType change, or density/order change before user interaction
  useEffect(() => {
    const indexTypeChanged = lastIndexTypeRef.current !== indexType;
    if (indexTypeChanged) {
      lastIndexTypeRef.current = indexType;
      hasAutoFittedRef.current = false;
      hasUserInteractedRef.current = false;
      setSelectedNodeId(null);
      setFocusedNodeId(null);
    }

    const layoutModeKey = `${effectiveDisplayMode}-${effectiveOrder}`;
    const layoutModeChanged = lastLayoutModeRef.current !== layoutModeKey;
    if (layoutModeChanged) {
      lastLayoutModeRef.current = layoutModeKey;
      if (!hasUserInteractedRef.current) {
        hasAutoFittedRef.current = false;
      }
    }

    if (
      !hasAutoFittedRef.current &&
      nodes.length > 0 &&
      !(activeNodeId && nodes.some(n => n.data.rawId === activeNodeId))
    ) {
      if (applyAutoFit(false)) {
        hasAutoFittedRef.current = true;
      }
    }
  }, [indexType, nodes, effectiveDisplayMode, effectiveOrder, activeNodeId, applyAutoFit]);

  // Smoothly focus active step node inside viewport
  useEffect(() => {
    if (activeNodeId && activeNodeId !== lastActiveNodeIdRef.current) {
      lastActiveNodeIdRef.current = activeNodeId;
      focusNodeById(activeNodeId);
    } else if (!activeNodeId) {
      lastActiveNodeIdRef.current = null;
    }
  }, [activeNodeId, focusNodeById]);

  const handleResetView = useCallback(() => {
    hasUserInteractedRef.current = false;
    if (applyAutoFit(true)) {
      hasAutoFittedRef.current = true;
    }
  }, [applyAutoFit]);

  const handleExportSvg = useCallback(() => {
    if (!svgRef.current) return;
    exportSvgFile(svgRef.current, `innodb-${indexType}-bplustree.svg`, palette.canvasBg);
  }, [indexType, palette.canvasBg]);

  const handleExportPng = useCallback(() => {
    if (!svgRef.current) return;
    void exportPngFile(svgRef.current, `innodb-${indexType}-bplustree.png`, palette.canvasBg, 2).catch(
      () => {
        // Export failures in restricted environments should not cause unhandled rejections.
      }
    );
  }, [indexType, palette.canvasBg]);

  const handleNodeClick = useCallback(
    (node: d3.HierarchyPointNode<HierarchyNodeData>) => {
      setSelectedNodeId(node.data.name);
      onNodeClick?.(node.data.attributes);
    },
    [onNodeClick]
  );

  const moveFocusToNode = useCallback((rawId: string | undefined) => {
    if (!rawId) return;
    const el = nodeElementRefs.current.get(rawId);
    if (el) {
      el.focus();
    }
  }, []);

  const handleNodeKeyDown = useCallback(
    (event: React.KeyboardEvent<SVGGElement>, node: d3.HierarchyPointNode<HierarchyNodeData>) => {
      switch (event.key) {
        case 'Enter':
        case ' ': {
          event.preventDefault();
          event.stopPropagation();
          handleNodeClick(node);
          break;
        }
        case 'ArrowUp': {
          event.preventDefault();
          event.stopPropagation();
          moveFocusToNode(node.parent?.data.rawId);
          break;
        }
        case 'ArrowDown': {
          event.preventDefault();
          event.stopPropagation();
          moveFocusToNode(node.children?.[0]?.data.rawId);
          break;
        }
        case 'ArrowLeft': {
          event.preventDefault();
          event.stopPropagation();
          const sameDepth = nodesByDepth.get(node.depth) ?? [];
          const idx = sameDepth.findIndex(n => n.data.rawId === node.data.rawId);
          if (idx > 0) {
            moveFocusToNode(sameDepth[idx - 1].data.rawId);
          }
          break;
        }
        case 'ArrowRight': {
          event.preventDefault();
          event.stopPropagation();
          const sameDepth = nodesByDepth.get(node.depth) ?? [];
          const idx = sameDepth.findIndex(n => n.data.rawId === node.data.rawId);
          if (idx >= 0 && idx < sameDepth.length - 1) {
            moveFocusToNode(sameDepth[idx + 1].data.rawId);
          }
          break;
        }
        default:
          break;
      }
    },
    [handleNodeClick, moveFocusToNode, nodesByDepth]
  );

  const headerTitle =
    title ?? (indexType === 'primary' ? 'Clustered Index (PK: ID)' : 'Secondary Index (Key: Age)');

  const activePulseClass = `${idPrefix}-active-pulse`;
  const mutationPulseClass = `${idPrefix}-mutation-pulse`;

  return (
    <div
      ref={wrapperRef}
      data-theme={theme}
      style={{
        backgroundColor: palette.canvasBg,
        backgroundImage: `radial-gradient(${palette.canvasGridDot} 1px, transparent 1px)`,
        backgroundSize: '20px 20px',
      }}
      className={`w-full h-full border rounded-xl shadow-inner relative overflow-hidden transition-colors ${
        isDark ? 'border-slate-700' : 'border-slate-200'
      }`}
    >
      {/* Top-left floating bar: title + live stats + compact legend */}
      <div
        className={`absolute top-2.5 left-2.5 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-1.5 rounded-lg border shadow-sm backdrop-blur-sm text-[11px] pointer-events-auto max-w-[calc(100%-1.5rem)] ${
          isDark
            ? 'bg-slate-900/85 border-slate-700 text-slate-200'
            : 'bg-white/90 border-slate-200 text-slate-700'
        }`}
      >
        <span
          className={`font-semibold whitespace-nowrap ${
            isDark ? 'text-indigo-300' : 'text-indigo-600'
          }`}
        >
          {headerTitle}
        </span>

        <span className={isDark ? 'text-slate-600' : 'text-slate-300'} aria-hidden="true">
          |
        </span>

        <div className="flex items-center gap-2 font-mono tabular-nums whitespace-nowrap">
          <span>
            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Height </span>
            <strong className="font-semibold">{effectiveStats.height}</strong>
          </span>
          <span>
            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Pages </span>
            <strong className="font-semibold">{effectiveStats.totalPages}</strong>
          </span>
          <span>
            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>Fill </span>
            <strong className="font-semibold">{formatFillPercent(effectiveStats.avgFillFactor)}</strong>
          </span>
        </div>

        <span className={`hidden sm:inline ${isDark ? 'text-slate-600' : 'text-slate-300'}`} aria-hidden="true">
          |
        </span>

        <div className="hidden sm:flex items-center gap-2 whitespace-nowrap text-[10px]">
          <span className="inline-flex items-center gap-1">
            <span
              className="w-2 h-2 rounded-full border"
              style={{ backgroundColor: palette.internalFill, borderColor: palette.internalStroke }}
            />
            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>非叶</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="w-2 h-2 rounded-full border"
              style={{ backgroundColor: palette.leafFill, borderColor: palette.leafStroke }}
            />
            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>叶子</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="w-2 h-2 rounded-full border"
              style={{ backgroundColor: palette.highlightedFill, borderColor: palette.highlightedStroke }}
            />
            <span className={isDark ? 'text-slate-400' : 'text-slate-500'}>路径</span>
          </span>
        </div>
      </div>

      {/* Top-right floating bar: Order, density, zoom %, reset, SVG/PNG export */}
      <div
        className={`absolute top-2.5 right-2.5 z-10 flex flex-wrap items-center justify-end gap-1.5 px-2 py-1.5 rounded-lg border shadow-sm backdrop-blur-sm text-[11px] pointer-events-auto ${
          isDark
            ? 'bg-slate-900/85 border-slate-700 text-slate-200'
            : 'bg-white/90 border-slate-200 text-slate-700'
        }`}
      >
        {onOrderChange && (
          <div
            role="group"
            aria-label="B+树阶数"
            className={`inline-flex items-center rounded-md border p-0.5 ${
              isDark ? 'border-slate-700 bg-slate-800/80' : 'border-slate-200 bg-slate-100/80'
            }`}
          >
            <span className={`px-1.5 text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              Order
            </span>
            {ORDER_OPTIONS.map(opt => {
              const active = effectiveOrder === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onOrderChange(opt)}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono font-medium transition-colors ${
                    active
                      ? isDark
                        ? 'bg-indigo-500 text-white shadow-sm'
                        : 'bg-indigo-600 text-white shadow-sm'
                      : isDark
                        ? 'text-slate-300 hover:bg-slate-700'
                        : 'text-slate-600 hover:bg-white'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        )}

        <div
          role="group"
          aria-label="显示密度"
          className={`inline-flex items-center rounded-md border p-0.5 ${
            isDark ? 'border-slate-700 bg-slate-800/80' : 'border-slate-200 bg-slate-100/80'
          }`}
        >
          {(['detail', 'compact'] as const).map(mode => {
            const active = effectiveDisplayMode === mode;
            const label = mode === 'detail' ? '详情' : '紧凑';
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                onClick={() => handleDisplayModeSwitch(mode)}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  active
                    ? isDark
                      ? 'bg-slate-200 text-slate-900 shadow-sm'
                      : 'bg-white text-slate-900 shadow-sm'
                    : isDark
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <span
          aria-label="当前缩放比例"
          className={`px-1.5 py-0.5 rounded font-mono text-[11px] tabular-nums border ${
            isDark
              ? 'bg-slate-800 border-slate-700 text-slate-300'
              : 'bg-slate-50 border-slate-200 text-slate-600'
          }`}
        >
          {zoomPercent}%
        </span>

        <button
          type="button"
          onClick={handleResetView}
          aria-label="重置视图"
          title="重置视图"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium transition-colors ${
            isDark
              ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600 hover:text-indigo-600'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span className="hidden md:inline">重置视图</span>
        </button>

        <button
          type="button"
          onClick={handleExportSvg}
          aria-label="导出 SVG"
          title="导出 SVG"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium transition-colors ${
            isDark
              ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600 hover:text-indigo-600'
          }`}
        >
          <Download className="w-3.5 h-3.5" />
          <span>SVG</span>
        </button>

        <button
          type="button"
          onClick={handleExportPng}
          aria-label="导出 PNG"
          title="导出 PNG"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border font-medium transition-colors ${
            isDark
              ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
              : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600 hover:text-indigo-600'
          }`}
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span>PNG</span>
        </button>
      </div>

      {/* Bottom-left transient mutation summary badge */}
      {activeMutationState && activeMutationState.events.length > 0 && (
        <div
          key={activeMutationState.token}
          role="status"
          aria-live="polite"
          data-testid="mutation-summary"
          className={`absolute bottom-3 left-3 z-10 flex flex-col gap-1 px-3 py-2 rounded-lg border shadow-md backdrop-blur-sm text-xs max-w-sm pointer-events-none transition-opacity ${
            isDark
              ? 'bg-slate-900/90 border-slate-700 text-slate-100'
              : 'bg-white/95 border-slate-200 text-slate-800'
          }`}
        >
          {activeMutationState.events.slice(0, 3).map((evt, idx) => {
            const meta = MUTATION_META[evt.kind];
            return (
              <div key={`${evt.kind}-${idx}`} className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full shrink-0 ${meta.badgeDot}`} />
                <span className="font-semibold shrink-0">{meta.label}</span>
                <span className={isDark ? 'text-slate-300 truncate' : 'text-slate-600 truncate'}>
                  {evt.summary}
                </span>
              </div>
            );
          })}
          {activeMutationState.events.length > 3 && (
            <div className={`text-[10px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              另有 {activeMutationState.events.length - 3} 项结构变更
            </div>
          )}
        </div>
      )}

      {/* Pure SVG Canvas */}
      <svg
        ref={svgRef}
        role="img"
        aria-label={`${headerTitle} B+ 树结构视图`}
        className="w-full h-full block cursor-move active:cursor-grabbing"
        onClick={e => {
          if (!e.defaultPrevented) {
            setSelectedNodeId(null);
          }
        }}
      >
        <defs>
          <marker
            id={arrowId}
            markerWidth="6"
            markerHeight="6"
            refX="5"
            refY="2"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0,0 L0,4 L5,2 z" fill={palette.linkDefault} />
          </marker>

          <marker
            id={arrowHighlightedId}
            markerWidth="6"
            markerHeight="6"
            refX="5"
            refY="2"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0,0 L0,4 L5,2 z" fill={palette.linkHighlighted} />
          </marker>

          <marker
            id={arrowSelectedId}
            markerWidth="6"
            markerHeight="6"
            refX="5"
            refY="2"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0,0 L0,4 L5,2 z" fill={palette.linkSelected} />
          </marker>

          <marker
            id={arrowBlueId}
            markerWidth="6"
            markerHeight="6"
            refX="5"
            refY="2"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M0,0 L0,4 L5,2 z" fill={palette.leafLinkStroke} />
          </marker>

          <marker
            id={arrowBlueReverseId}
            markerWidth="6"
            markerHeight="6"
            refX="0"
            refY="2"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M5,0 L5,4 L0,2 z" fill={palette.leafLinkStroke} />
          </marker>

          {/* Per-slot clipPaths to strictly clip overflow text in pure SVG */}
          {nodes.map(node => {
            const { keys } = node.data.attributes;
            if (keys.length === 0) return null;
            const { slotWidth } = getSlotGeometry(keys.length);
            const clipWidth = Math.max(8, slotWidth - 6);
            const clipHeight = nodeHeights.get(node) ?? layoutMetrics.internalBaseHeight;
            const clipId = `${idPrefix}-clip-${node.data.rawId}`;
            return (
              <clipPath key={clipId} id={clipId}>
                <rect x="0" y="0" width={clipWidth} height={Math.max(16, clipHeight - layoutMetrics.headerHeight)} />
              </clipPath>
            );
          })}
        </defs>

        <style>{`
          @keyframes ${activePulseClass} {
            0%, 100% { stroke-opacity: 0.95; stroke-width: 3px; }
            50% { stroke-opacity: 0.35; stroke-width: 7px; }
          }
          .${activePulseClass} {
            animation: ${activePulseClass} 1.4s ease-in-out infinite;
          }
          @keyframes ${mutationPulseClass} {
            0% { stroke-opacity: 0.95; stroke-width: 4px; }
            50% { stroke-opacity: 0.4; stroke-width: 8px; }
            100% { stroke-opacity: 0; stroke-width: 10px; }
          }
          .${mutationPulseClass} {
            animation: ${mutationPulseClass} 1.2s ease-out 2 forwards;
          }
          @media (prefers-reduced-motion: reduce) {
            .${activePulseClass},
            .${mutationPulseClass} {
              animation: none;
            }
          }
        `}</style>

        <g ref={gRef} data-export-root="true">
          {/* Tree Links (Parent to Child) + Route Interval Labels */}
          {links.map(link => {
            const sourceHeight = nodeHeights.get(link.source) ?? layoutMetrics.internalBaseHeight;
            const childIndex = link.source.children?.indexOf(link.target) ?? 0;
            const sourceX = getPointerAnchorX(link.source, childIndex);
            const sourceY = link.source.y + sourceHeight;
            const targetX = link.target.x + nodeWidth / 2;
            const targetY = link.target.y;

            const isPathHighlighted =
              highlightedSet.has(link.source.data.rawId) && highlightedSet.has(link.target.data.rawId);
            const isSelectedLink = selectedNodeId !== null && link.source.data.name === selectedNodeId;

            const strokeColor = isPathHighlighted
              ? palette.linkHighlighted
              : isSelectedLink
                ? palette.linkSelected
                : palette.linkDefault;
            const strokeW = isPathHighlighted ? 3 : isSelectedLink ? 2.5 : 1.75;
            const marker = isPathHighlighted
              ? `url(#${arrowHighlightedId})`
              : isSelectedLink
                ? `url(#${arrowSelectedId})`
                : `url(#${arrowId})`;

            const midY = (sourceY + targetY) / 2;
            const midX = (sourceX + targetX) / 2;
            const d = `M${sourceX},${sourceY} C${sourceX},${midY} ${targetX},${midY} ${targetX},${targetY}`;
            const rangeText = formatRangeLabel(link.source.data.attributes.keys, childIndex);
            const capsuleW = estimateCapsuleWidth(rangeText);

            return (
              <g key={`${link.source.data.name}->${link.target.data.name}`}>
                <path
                  d={d}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  markerEnd={marker}
                  data-highlighted={isPathHighlighted ? 'true' : undefined}
                />
                {rangeText && (
                  <g
                    data-testid="range-label"
                    transform={`translate(${midX}, ${midY})`}
                    style={{ pointerEvents: 'none' }}
                  >
                    <rect
                      x={-capsuleW / 2}
                      y={-RANGE_BADGE_HEIGHT / 2}
                      width={capsuleW}
                      height={RANGE_BADGE_HEIGHT}
                      rx={RANGE_BADGE_HEIGHT / 2}
                      fill={isPathHighlighted ? palette.rangeBgHighlighted : palette.rangeBg}
                      stroke={isPathHighlighted ? palette.rangeBorderHighlighted : palette.rangeBorder}
                      strokeWidth={isPathHighlighted ? 1.5 : 1}
                    />
                    <text
                      x={0}
                      y={0.5}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="9.5"
                      fontFamily={MONO_FONT_FAMILY}
                      fontWeight={isPathHighlighted ? '700' : '500'}
                      fill={isPathHighlighted ? palette.rangeTextHighlighted : palette.rangeText}
                    >
                      {rangeText}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Leaf Doubly-Linked List Connectors + prev ⇄ next Badges */}
          {leafLinks.map(link => {
            const sourceHeight = nodeHeights.get(link.source) ?? layoutMetrics.internalBaseHeight;
            const targetHeight = nodeHeights.get(link.target) ?? layoutMetrics.internalBaseHeight;
            const sourceX = link.source.x + nodeWidth + LEAF_LINK_MARGIN;
            const sourceY = link.source.y + sourceHeight / 2;
            const targetX = link.target.x - LEAF_LINK_MARGIN;
            const targetY = link.target.y + targetHeight / 2;

            const isPathHighlighted =
              highlightedSet.has(link.source.data.rawId) && highlightedSet.has(link.target.data.rawId);
            const midX = (sourceX + targetX) / 2;
            const midY = (sourceY + targetY) / 2;
            const d = `M${sourceX},${sourceY} L${targetX},${targetY}`;

            return (
              <g key={`leaf-${link.source.data.name}->${link.target.data.name}`}>
                <path
                  d={d}
                  fill="none"
                  stroke={isPathHighlighted ? palette.linkHighlighted : palette.leafLinkStroke}
                  strokeWidth={isPathHighlighted ? 2.2 : 1.5}
                  strokeDasharray="4,3"
                  markerStart={`url(#${arrowBlueReverseId})`}
                  markerEnd={`url(#${arrowBlueId})`}
                />
                <g transform={`translate(${midX}, ${midY})`} style={{ pointerEvents: 'none' }}>
                  <rect
                    x={-LEAF_BADGE_WIDTH / 2}
                    y={-LEAF_BADGE_HEIGHT / 2}
                    width={LEAF_BADGE_WIDTH}
                    height={LEAF_BADGE_HEIGHT}
                    rx={LEAF_BADGE_HEIGHT / 2}
                    fill={palette.leafBadgeBg}
                    stroke={palette.leafBadgeBorder}
                    strokeWidth="1"
                  />
                  <text
                    x={0}
                    y={0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="8.5"
                    fontFamily={MONO_FONT_FAMILY}
                    fontWeight="600"
                    fill={palette.leafBadgeText}
                  >
                    prev ⇄ next
                  </text>
                </g>
              </g>
            );
          })}

          {/* Pure SVG B+ Tree Page Nodes */}
          {nodes.map(node => {
            const { id: rawId, isLeaf, keys, data: rowData, separatorPks, indexType: idxType } =
              node.data.attributes;
            const currentHeight = nodeHeights.get(node) ?? layoutMetrics.internalBaseHeight;
            const isSelected = selectedNodeId === node.data.name;
            const isFocused = focusedNodeId === rawId;
            const isChildOfSelected = selectedNodeId !== null && node.parent?.data.name === selectedNodeId;
            const isHighlighted = highlightedSet.has(rawId);
            const isActive = activeNodeId === rawId;
            const mutationKind = activeMutationState?.nodeKindMap.get(rawId);
            const mutationStyle = mutationKind ? MUTATION_META[mutationKind] : null;

            let rectFill = isLeaf ? palette.leafFill : palette.internalFill;
            let rectStroke = isLeaf ? palette.leafStroke : palette.internalStroke;
            let rectStrokeWidth = 1.75;

            if (isSelected) {
              rectFill = palette.selectedFill;
              rectStroke = palette.selectedStroke;
              rectStrokeWidth = 2.75;
            } else if (mutationStyle) {
              rectFill = isDark ? mutationStyle.fillDark : mutationStyle.fillLight;
              rectStroke = isDark ? mutationStyle.strokeDark : mutationStyle.strokeLight;
              rectStrokeWidth = 2.75;
            } else if (isHighlighted) {
              rectFill = palette.highlightedFill;
              rectStroke = palette.highlightedStroke;
              rectStrokeWidth = 2.75;
            } else if (isChildOfSelected) {
              rectFill = palette.childSelectedFill;
              rectStroke = palette.childSelectedStroke;
              rectStrokeWidth = 2.5;
            }

            const { startX, slotWidth, gap } = getSlotGeometry(keys.length);
            const clipId = `${idPrefix}-clip-${rawId}`;
            const ariaLabel = `${isLeaf ? '叶子页' : '非叶子页'} ${rawId}，键值: ${
              keys.length > 0 ? keys.join(', ') : '空'
            }`;

            const showSeparatorPks = !isCompact && !isLeaf && Boolean(separatorPks && separatorPks.length > 0);
            const headerY = layoutMetrics.headerHeight / 2 + 0.5;
            const slotAreaTop = layoutMetrics.headerHeight + layoutMetrics.bodyPadTop;
            const slotHeight = Math.max(
              layoutMetrics.keyRowHeight,
              currentHeight - slotAreaTop - layoutMetrics.bodyPadBottom
            );

            return (
              <g
                key={node.data.name}
                ref={el => {
                  if (el) {
                    nodeElementRefs.current.set(rawId, el);
                  } else {
                    nodeElementRefs.current.delete(rawId);
                  }
                }}
                transform={`translate(${node.x},${node.y})`}
                role="button"
                tabIndex={0}
                aria-label={ariaLabel}
                data-node-id={rawId}
                data-node-type={isLeaf ? 'leaf' : 'internal'}
                data-highlighted={isHighlighted ? 'true' : undefined}
                data-active={isActive ? 'true' : undefined}
                data-mutation={mutationKind ?? undefined}
                onFocus={() => setFocusedNodeId(rawId)}
                onBlur={() => setFocusedNodeId(prev => (prev === rawId ? null : prev))}
                onKeyDown={e => handleNodeKeyDown(e, node)}
                onClick={e => {
                  if (e.defaultPrevented) return;
                  e.stopPropagation();
                  handleNodeClick(node);
                }}
                style={{ outline: 'none' }}
                className="cursor-pointer"
              >
                {/* Active Step Pulsing Halo */}
                {isActive && (
                  <rect
                    x={-5}
                    y={-5}
                    width={nodeWidth + 10}
                    height={currentHeight + 10}
                    rx={12}
                    fill="none"
                    stroke={palette.activeHaloStroke}
                    strokeWidth={3}
                    className={activePulseClass}
                    style={{ pointerEvents: 'none' }}
                  />
                )}

                {/* Mutation Semantic Pulse Halo */}
                {mutationStyle && (
                  <rect
                    key={`${rawId}-${activeMutationState?.token ?? 0}`}
                    x={-4}
                    y={-4}
                    width={nodeWidth + 8}
                    height={currentHeight + 8}
                    rx={11}
                    fill="none"
                    stroke={isDark ? mutationStyle.strokeDark : mutationStyle.strokeLight}
                    strokeWidth={4}
                    className={mutationPulseClass}
                    style={{ pointerEvents: 'none' }}
                  />
                )}

                {/* Keyboard Focus Ring */}
                {isFocused && (
                  <rect
                    x={-3}
                    y={-3}
                    width={nodeWidth + 6}
                    height={currentHeight + 6}
                    rx={10}
                    fill="none"
                    stroke={palette.focusRingStroke}
                    strokeWidth={2}
                    strokeDasharray="4,2"
                    style={{ pointerEvents: 'none' }}
                  />
                )}

                {/* Node Card Body */}
                <rect
                  width={nodeWidth}
                  height={currentHeight}
                  rx={8}
                  fill={rectFill}
                  stroke={rectStroke}
                  strokeWidth={rectStrokeWidth}
                />

                {/* Page Header Divider */}
                <line
                  x1={0}
                  y1={layoutMetrics.headerHeight}
                  x2={nodeWidth}
                  y2={layoutMetrics.headerHeight}
                  stroke={palette.headerDivider}
                  strokeWidth={1}
                />

                {/* Header Left: Page Type */}
                <text
                  x={8}
                  y={headerY}
                  dominantBaseline="central"
                  fontSize={isCompact ? '9.5' : '10'}
                  fontFamily={SANS_FONT_FAMILY}
                  fontWeight="700"
                  fill={isLeaf ? palette.leafHeaderText : palette.internalHeaderText}
                >
                  {isLeaf ? 'Leaf Page' : 'Index Page'}
                </text>

                {/* Header Right: Page ID */}
                <text
                  x={nodeWidth - 8}
                  y={headerY}
                  textAnchor="end"
                  dominantBaseline="central"
                  fontSize={isCompact ? '8.5' : '9.5'}
                  fontFamily={MONO_FONT_FAMILY}
                  fontWeight="500"
                  fill={palette.pageIdText}
                >
                  {rawId}
                </text>

                {/* Key Slots */}
                {keys.length > 0 ? (
                  keys.map((keyVal: number, ki: number) => {
                    const slotX = startX + ki * (slotWidth + gap);
                    const isMatched = isLeaf && matchedKeySet.has(keyVal);
                    const records = isLeaf && rowData && rowData[ki] ? rowData[ki] : [];
                    const sepPk = showSeparatorPks && separatorPks ? separatorPks[ki] : undefined;

                    const slotFill = isMatched
                      ? palette.matchedSlotBg
                      : isLeaf
                        ? palette.leafSlotBg
                        : palette.internalSlotBg;
                    const slotBorder = isMatched
                      ? palette.matchedSlotBorder
                      : isLeaf
                        ? palette.leafSlotBorder
                        : palette.internalSlotBorder;
                    const keyColor = isMatched
                      ? palette.matchedKeyText
                      : isLeaf
                        ? palette.leafKeyText
                        : palette.internalKeyText;
                    const payloadColor = isMatched
                      ? palette.matchedPayloadText
                      : palette.leafPayloadText;

                    const keyTextY = slotHeight > layoutMetrics.keyRowHeight + 2
                      ? layoutMetrics.keyRowHeight / 2
                      : slotHeight / 2 + 0.5;

                    return (
                      <g
                        key={`${rawId}-slot-${ki}`}
                        transform={`translate(${slotX}, ${slotAreaTop})`}
                        data-matched={isMatched ? 'true' : undefined}
                      >
                        <rect
                          width={slotWidth}
                          height={slotHeight}
                          rx={5}
                          fill={slotFill}
                          stroke={slotBorder}
                          strokeWidth={isMatched ? 2 : 1}
                        />

                        {/* Clipped text container */}
                        <g transform="translate(3, 0)" clipPath={`url(#${clipId})`}>
                          <g>
                            <title>{String(keyVal)}</title>
                            <text
                              x={(slotWidth - 6) / 2}
                              y={keyTextY}
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontSize={isCompact ? '11' : '12.5'}
                              fontFamily={MONO_FONT_FAMILY}
                              fontWeight="700"
                              fill={keyColor}
                            >
                              {keyVal}
                            </text>
                          </g>

                          {/* Non-unique secondary internal separator PK tie-breaker */}
                          {showSeparatorPks && sepPk !== undefined && (
                            <g>
                              <title>{`PK: ${sepPk}`}</title>
                              <text
                                x={(slotWidth - 6) / 2}
                                y={layoutMetrics.keyRowHeight + 5}
                                textAnchor="middle"
                                dominantBaseline="central"
                                fontSize="8.5"
                                fontFamily={MONO_FONT_FAMILY}
                                fill={palette.internalSubText}
                              >
                                {`pk:${sepPk}`}
                              </text>
                            </g>
                          )}

                          {/* Leaf record slots in detail mode */}
                          {!isCompact && isLeaf && records.length > 0 && (
                            <>
                              <line
                                x1={0}
                                y1={layoutMetrics.keyRowHeight}
                                x2={Math.max(0, slotWidth - 6)}
                                y2={layoutMetrics.keyRowHeight}
                                stroke={slotBorder}
                                strokeWidth={0.8}
                                strokeOpacity={0.7}
                              />
                              {records.map((r: any, ri: number) => {
                                const payloadText =
                                  idxType === 'primary' ? `${r.name}, ${r.age}` : `PK: ${r.id}`;
                                const lineY =
                                  layoutMetrics.keyRowHeight + 4 + ri * RECORD_LINE_HEIGHT + RECORD_LINE_HEIGHT / 2;
                                return (
                                  <g key={`${rawId}-rec-${ki}-${ri}`}>
                                    <title>{payloadText}</title>
                                    <text
                                      x={(slotWidth - 6) / 2}
                                      y={lineY}
                                      textAnchor="middle"
                                      dominantBaseline="central"
                                      fontSize="9"
                                      fontFamily={MONO_FONT_FAMILY}
                                      fill={payloadColor}
                                    >
                                      {payloadText}
                                    </text>
                                  </g>
                                );
                              })}
                            </>
                          )}
                        </g>
                      </g>
                    );
                  })
                ) : (
                  <text
                    x={nodeWidth / 2}
                    y={slotAreaTop + slotHeight / 2}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize="11"
                    fontFamily={SANS_FONT_FAMILY}
                    fontStyle="italic"
                    fill={palette.emptyText}
                  >
                    Empty
                  </text>
                )}

                {/* Bottom pointer anchor dots for internal nodes */}
                {!isLeaf &&
                  (node.children ?? []).map((child, ci) => {
                    const anchorLocalX = getPointerAnchorX(node, ci) - node.x;
                    const dotHighlighted = highlightedSet.has(rawId) && highlightedSet.has(child.data.rawId);
                    return (
                      <circle
                        key={`${rawId}-ptr-${ci}`}
                        cx={anchorLocalX}
                        cy={currentHeight}
                        r={dotHighlighted ? 3.5 : 2.5}
                        fill={dotHighlighted ? palette.pointerDotHighlighted : palette.pointerDotFill}
                        style={{ pointerEvents: 'none' }}
                      />
                    );
                  })}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};

const MemoizedTreeVisualizer = React.memo(TreeVisualizer);
MemoizedTreeVisualizer.displayName = 'TreeVisualizer';

export default MemoizedTreeVisualizer;
