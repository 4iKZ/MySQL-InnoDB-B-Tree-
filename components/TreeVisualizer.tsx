import React, { useMemo, useState, useRef, useEffect, useCallback, useId } from 'react';
import * as d3 from 'd3';
import { RotateCcw } from 'lucide-react';
import { BPlusTreeNode } from '../types';

interface TreeVisualizerProps {
  root: BPlusTreeNode;
  onNodeClick?: (nodeAttributes: any) => void;
  indexType: 'primary' | 'secondary';
}

interface HierarchyNodeData {
  name: string;
  attributes: {
    keys: number[];
    data?: any[][];
    isLeaf: boolean;
    nextId?: string | null;
    indexType: 'primary' | 'secondary';
  };
  children: HierarchyNodeData[];
}

const INTERNAL_NODE_HEIGHT = 60;
const LEAF_BASE_HEIGHT = 52;
const LEAF_RECORD_HEIGHT = 15;
const LEAF_PADDING = 14;
const HORIZONTAL_GAP = 40;
const VERTICAL_GAP = 80;
const LEAF_LINK_MARGIN = 5;
const FIT_PADDING = 50;
const MIN_SCALE = 0.1;
const MAX_SCALE = 3;

// Convert our B+ Tree Nodes to a D3 Hierarchy compatible format
const convertToHierarchy = (node: BPlusTreeNode, indexType: 'primary' | 'secondary'): HierarchyNodeData => {
  if (node.isLeaf) {
    return {
      name: `Leaf-${node.id}`,
      attributes: {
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
    attributes: { keys: node.keys, isLeaf: false, indexType },
    children: node.children.map(c => convertToHierarchy(c, indexType)),
  };
};

// Calculate node height dynamically based on data and rendered line height
const calculateNodeHeight = (node: d3.HierarchyPointNode<HierarchyNodeData>): number => {
  const { isLeaf, data: rowData } = node.data.attributes;
  if (!isLeaf) return INTERNAL_NODE_HEIGHT;

  let maxRecords = 0;
  if (rowData) {
    rowData.forEach((records: any[]) => {
      maxRecords = Math.max(maxRecords, records.length);
    });
  }

  return LEAF_BASE_HEIGHT + maxRecords * LEAF_RECORD_HEIGHT + LEAF_PADDING;
};

const TreeVisualizer: React.FC<TreeVisualizerProps> = ({ root, onNodeClick, indexType }) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const hasAutoFittedRef = useRef(false);
  const hasUserInteractedRef = useRef(false);
  const lastIndexTypeRef = useRef(indexType);
  const markerPrefix = useId().replace(/:/g, '');

  const arrowId = `${markerPrefix}-arrow`;
  const arrowBlueId = `${markerPrefix}-arrow-blue`;
  const arrowBlueReverseId = `${markerPrefix}-arrow-blue-reverse`;
  const arrowSelectedId = `${markerPrefix}-arrow-selected`;

  // Increased width to accommodate 3 keys (Order 4) without overflow
  const nodeWidth = indexType === 'primary' ? 220 : 180;

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  // D3 Layout Calculation with dynamic per-depth vertical spacing
  const { nodes, links, leafLinks, nodeHeights } = useMemo(() => {
    if (!root) {
      return {
        nodes: [] as d3.HierarchyPointNode<HierarchyNodeData>[],
        links: [] as d3.HierarchyPointLink<HierarchyNodeData>[],
        leafLinks: [] as Array<{
          source: d3.HierarchyPointNode<HierarchyNodeData>;
          target: d3.HierarchyPointNode<HierarchyNodeData>;
        }>,
        nodeHeights: new Map<d3.HierarchyPointNode<HierarchyNodeData>, number>(),
      };
    }

    const hierarchyData = convertToHierarchy(root, indexType);
    const rootHierarchy = d3.hierarchy<HierarchyNodeData>(hierarchyData);

    const treeLayout = d3.tree<HierarchyNodeData>().nodeSize([nodeWidth + HORIZONTAL_GAP, INTERNAL_NODE_HEIGHT + VERTICAL_GAP]);
    const treeData = treeLayout(rootHierarchy);

    const nodesArr = treeData.descendants();
    const heights = new Map<d3.HierarchyPointNode<HierarchyNodeData>, number>();
    const maxHeightByDepth = new Map<number, number>();

    nodesArr.forEach(node => {
      const h = calculateNodeHeight(node);
      heights.set(node, h);
      const prevMax = maxHeightByDepth.get(node.depth) ?? 0;
      if (h > prevMax) {
        maxHeightByDepth.set(node.depth, h);
      }
    });

    // Recompute y coordinates per depth so tall nodes never overlap the level below
    const maxDepth = nodesArr.reduce((acc, n) => Math.max(acc, n.depth), 0);
    const yByDepth = new Map<number, number>();
    let currentY = 0;
    for (let depth = 0; depth <= maxDepth; depth++) {
      yByDepth.set(depth, currentY);
      const depthHeight = maxHeightByDepth.get(depth) ?? INTERNAL_NODE_HEIGHT;
      currentY += depthHeight + VERTICAL_GAP;
    }

    nodesArr.forEach(node => {
      node.y = yByDepth.get(node.depth) ?? node.y;
    });

    const linksArr = treeData.links();
    const leaves = treeData.leaves();
    const leavesByName = new Map(leaves.map(l => [l.data.name, l]));
    const leafLinksArr: Array<{
      source: d3.HierarchyPointNode<HierarchyNodeData>;
      target: d3.HierarchyPointNode<HierarchyNodeData>;
    }> = [];

    for (const leaf of leaves) {
      const nextId = leaf.data.attributes?.nextId;
      if (nextId && leavesByName.has(nextId)) {
        leafLinksArr.push({ source: leaf, target: leavesByName.get(nextId)! });
      }
    }

    return { nodes: nodesArr, links: linksArr, leafLinks: leafLinksArr, nodeHeights: heights };
  }, [root, indexType, nodeWidth]);

  // Clear stale selection if the selected node no longer exists
  useEffect(() => {
    if (selectedNodeId !== null && !nodes.some(n => n.data.name === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [nodes, selectedNodeId]);

  // Keep latest layout data accessible inside ResizeObserver and imperative fit helper
  const layoutRef = useRef({ nodes, nodeHeights, nodeWidth });
  layoutRef.current = { nodes, nodeHeights, nodeWidth };

  const applyAutoFit = useCallback((animate: boolean): boolean => {
    const wrapperEl = wrapperRef.current;
    const svgEl = svgRef.current;
    const zoomBehavior = zoomBehaviorRef.current;
    const { nodes: currentNodes, nodeHeights: currentHeights, nodeWidth: currentNodeWidth } = layoutRef.current;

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
      const h = currentHeights.get(d) ?? INTERNAL_NODE_HEIGHT;
      if (d.x < minX) minX = d.x;
      if (d.x + currentNodeWidth > maxX) maxX = d.x + currentNodeWidth;
      if (d.y < minY) minY = d.y;
      if (d.y + h > maxY) maxY = d.y + h;
    });

    const treeLeft = minX;
    const treeRight = maxX;
    const treeTop = minY;
    const treeBottom = maxY;

    const treeWidth = Math.max(1, treeRight - treeLeft);
    const treeHeight = Math.max(1, treeBottom - treeTop);

    const availableWidth = Math.max(1, wrapperWidth - FIT_PADDING * 2);
    const availableHeight = Math.max(1, wrapperHeight - FIT_PADDING * 2);

    const scaleX = availableWidth / treeWidth;
    const scaleY = availableHeight / treeHeight;
    const scale = Math.max(MIN_SCALE, Math.min(1, scaleX, scaleY));

    const treeCenterX = treeLeft + treeWidth / 2;
    const treeCenterY = treeTop + treeHeight / 2;

    const translateX = wrapperWidth / 2 - treeCenterX * scale;
    const topAlignedY = FIT_PADDING - treeTop * scale;
    const centeredY = wrapperHeight / 2 - treeCenterY * scale;
    const translateY = treeHeight * scale <= availableHeight ? centeredY : topAlignedY;

    const targetTransform = d3.zoomIdentity.translate(translateX, translateY).scale(scale);
    const svg = d3.select(svgEl);
    svg.interrupt();

    if (animate) {
      svg.transition().duration(450).call(zoomBehavior.transform, targetTransform);
    } else {
      svg.call(zoomBehavior.transform, targetTransform);
    }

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
        g.attr('transform', event.transform.toString());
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

  // Auto-fit only on initial mount (when dimensions are valid) or when indexType changes
  useEffect(() => {
    const indexTypeChanged = lastIndexTypeRef.current !== indexType;
    if (indexTypeChanged) {
      lastIndexTypeRef.current = indexType;
      hasAutoFittedRef.current = false;
      hasUserInteractedRef.current = false;
      setSelectedNodeId(null);
    }

    if (!hasAutoFittedRef.current && nodes.length > 0) {
      if (applyAutoFit(false)) {
        hasAutoFittedRef.current = true;
      }
    }
  }, [indexType, nodes, applyAutoFit]);

  const handleResetView = () => {
    hasUserInteractedRef.current = false;
    if (applyAutoFit(true)) {
      hasAutoFittedRef.current = true;
    }
  };

  const handleNodeClick = (node: d3.HierarchyPointNode<HierarchyNodeData>) => {
    setSelectedNodeId(node.data.name);
    if (onNodeClick) {
      onNodeClick(node.data.attributes);
    }
  };

  return (
    <div ref={wrapperRef} className="w-full h-full bg-slate-50 border rounded-xl shadow-inner relative overflow-hidden">
      <div className="absolute top-2 left-2 text-xs text-gray-500 font-mono pointer-events-none z-10 bg-white/90 p-1.5 rounded border border-gray-200 shadow-sm backdrop-blur-sm">
        <span className="font-bold text-indigo-600">
          {indexType === 'primary' ? 'Clustered Index (PK: ID)' : 'Secondary Index (Key: Age)'}
        </span>
        <span className="mx-2 text-gray-300">|</span>
        <span className="text-gray-600">Page Capacity: 3 items (Order: 4)</span>
        <span className="mx-2 text-gray-300">|</span>
        <span className="text-gray-400">Scroll to Zoom, Drag to Pan</span>
      </div>

      <button
        type="button"
        onClick={handleResetView}
        className="absolute top-2 right-2 z-10 flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-gray-600 bg-white/90 hover:bg-white hover:text-indigo-600 border border-gray-200 rounded shadow-sm backdrop-blur-sm transition-colors"
        aria-label="重置视图"
        title="重置视图"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        重置视图
      </button>

      {/* SVG Container */}
      <svg
        ref={svgRef}
        className="w-full h-full block cursor-move active:cursor-grabbing"
        onClick={e => {
          if (!e.defaultPrevented) {
            setSelectedNodeId(null);
          }
        }}
      >
        <defs>
          {/* Standard Gray Arrow (Internal Nodes) */}
          <marker id={arrowId} markerWidth="6" markerHeight="6" refX="5" refY="2" orient="auto" markerUnits="strokeWidth">
            <path d="M0,0 L0,4 L5,2 z" fill="#94a3b8" />
          </marker>

          {/* Standard Blue Arrow (Forward) */}
          <marker id={arrowBlueId} markerWidth="6" markerHeight="6" refX="5" refY="2" orient="auto" markerUnits="strokeWidth">
            <path d="M0,0 L0,4 L5,2 z" fill="#3b82f6" />
          </marker>

          {/* Reverse Blue Arrow (Backward) */}
          <marker id={arrowBlueReverseId} markerWidth="6" markerHeight="6" refX="0" refY="2" orient="auto" markerUnits="strokeWidth">
            <path d="M5,0 L5,4 L0,2 z" fill="#3b82f6" />
          </marker>

          {/* Selected Arrow */}
          <marker id={arrowSelectedId} markerWidth="6" markerHeight="6" refX="5" refY="2" orient="auto" markerUnits="strokeWidth">
            <path d="M0,0 L0,4 L5,2 z" fill="#8b5cf6" />
          </marker>
        </defs>

        {/* Group that gets Transformed */}
        <g ref={gRef}>
          {/* Tree Links (Parent to Child) */}
          {links.map(link => {
            const sourceHeight = nodeHeights.get(link.source) ?? INTERNAL_NODE_HEIGHT;
            const sourceX = link.source.x + nodeWidth / 2;
            const sourceY = link.source.y + sourceHeight;
            const targetX = link.target.x + nodeWidth / 2;
            const targetY = link.target.y;

            const isHighlighted = selectedNodeId !== null && link.source.data.name === selectedNodeId;
            const strokeColor = isHighlighted ? '#8b5cf6' : '#cbd5e1';
            const strokeW = isHighlighted ? '3' : '2';
            const marker = isHighlighted ? `url(#${arrowSelectedId})` : `url(#${arrowId})`;

            const d = `M${sourceX},${sourceY} C${sourceX},${(sourceY + targetY) / 2} ${targetX},${(sourceY + targetY) / 2} ${targetX},${targetY}`;

            return (
              <path
                key={`${link.source.data.name}->${link.target.data.name}`}
                d={d}
                fill="none"
                stroke={strokeColor}
                strokeWidth={strokeW}
                markerEnd={marker}
                className="transition-all duration-300"
              />
            );
          })}

          {/* Leaf Node Links (Doubly Linked List) */}
          {leafLinks.map(link => {
            const sourceHeight = nodeHeights.get(link.source) ?? INTERNAL_NODE_HEIGHT;
            const targetHeight = nodeHeights.get(link.target) ?? INTERNAL_NODE_HEIGHT;
            const sourceX = link.source.x + nodeWidth + LEAF_LINK_MARGIN;
            const sourceY = link.source.y + sourceHeight / 2;
            const targetX = link.target.x - LEAF_LINK_MARGIN;
            const targetY = link.target.y + targetHeight / 2;

            const d = `M${sourceX},${sourceY} L${targetX},${targetY}`;

            return (
              <path
                key={`leaf-${link.source.data.name}->${link.target.data.name}`}
                d={d}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="1.5"
                strokeDasharray="3,3"
                markerStart={`url(#${arrowBlueReverseId})`}
                markerEnd={`url(#${arrowBlueId})`}
              />
            );
          })}

          {/* Nodes */}
          {nodes.map(node => {
            const { isLeaf, keys, data: rowData, indexType: idxType } = node.data.attributes;
            const currentHeight = nodeHeights.get(node) ?? INTERNAL_NODE_HEIGHT;

            const isSelected = selectedNodeId === node.data.name;
            const isChildOfSelected = selectedNodeId !== null && node.parent?.data.name === selectedNodeId;

            let rectFill = isLeaf ? '#ecfdf5' : '#eff6ff';
            let rectStroke = isLeaf ? '#10b981' : '#3b82f6';
            let rectStrokeWidth = '2';

            if (isSelected) {
              rectStroke = '#f59e0b';
              rectFill = '#fffbeb';
              rectStrokeWidth = '3';
            } else if (isChildOfSelected) {
              rectStroke = '#8b5cf6';
              rectFill = '#f5f3ff';
              rectStrokeWidth = '3';
            }

            return (
              <g
                key={node.data.name}
                transform={`translate(${node.x},${node.y})`}
                onClick={e => {
                  if (e.defaultPrevented) return;
                  e.stopPropagation();
                  handleNodeClick(node);
                }}
                className="cursor-pointer hover:opacity-90 transition-opacity"
              >
                {/* Node Container */}
                <rect
                  width={nodeWidth}
                  height={currentHeight}
                  rx={8}
                  fill={rectFill}
                  stroke={rectStroke}
                  strokeWidth={rectStrokeWidth}
                  className="shadow-sm transition-all duration-300"
                />

                {/* Node Label (Top Left) */}
                <text x="5" y="15" fontSize="10" fill={isLeaf ? '#059669' : '#1d4ed8'} fontWeight="bold">
                  {isLeaf ? 'Leaf Page' : 'Index Page'}
                </text>

                {/* Content Container */}
                <foreignObject x="0" y="20" width={nodeWidth} height={currentHeight - 20} style={{ pointerEvents: 'none' }}>
                  <div className="flex h-full items-center justify-around px-2">
                    {keys.map((k: number, ki: number) => (
                      <div key={ki} className="flex flex-col items-center flex-1 min-w-0 px-0.5">
                        <div
                          className={`w-full px-1 py-1 rounded text-xs font-mono font-bold border text-center overflow-hidden ${
                            isLeaf ? 'bg-white border-green-200 text-green-700' : 'bg-white border-blue-200 text-blue-700'
                          }`}
                        >
                          {/* The Key Value */}
                          <span className="text-sm block truncate" title={String(k)}>
                            {k}
                          </span>

                          {/* The "Payload" for Leaf Nodes - Support multiple records */}
                          {isLeaf && rowData && rowData[ki] && rowData[ki].length > 0 && (
                            <div className="text-[9px] font-normal text-gray-500 border-t border-gray-100 mt-1 pt-0.5">
                              {rowData[ki].map((r: any, ri: number) => {
                                const text = idxType === 'primary' ? `${r.name}, ${r.age}` : `PK: ${r.id}`;
                                return (
                                  <div
                                    key={ri}
                                    className="leading-[14px] truncate overflow-hidden"
                                    title={text}
                                  >
                                    {text}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                    {keys.length === 0 && <span className="text-xs text-gray-400 italic">Empty</span>}
                  </div>
                </foreignObject>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};

export default TreeVisualizer;
