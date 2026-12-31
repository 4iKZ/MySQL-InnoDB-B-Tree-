// Data Structure Types
export interface TableRow {
  id: number;
  name: string;
  age: number;
}

export interface SecondaryLeafEntry {
  key: number;
  pk: number;
}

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
  avgFillFactor: number; // 0 ~ 1
}

export interface SearchTraceStep {
  tree: 'primary' | 'secondary';
  nodeId: string;
  message: string;
  matchedKeys?: number[];
  isBackToTable?: boolean;
}

export interface BPlusTreeNode {
  keys: number[]; // The index keys (IDs or Ages)
  children: BPlusTreeNode[]; // Pointers to child nodes (for internal nodes)
  isLeaf: boolean;
  next: BPlusTreeNode | null; // Pointer to next leaf (for doubly linked list)
  prev: BPlusTreeNode | null; // Pointer to previous leaf (for doubly linked list)
  data: TableRow[][]; // Actual row data slots (1 record per slot; kept 2D for visualizer compatibility)
  id: string; // Unique ID for visualization mapping
  parent: BPlusTreeNode | null;
  separatorPks?: number[]; // Primary key tie-breakers aligned with internal keys for non-unique secondary indexes
}

export interface SerializableBPlusTreeNode {
  id: string;
  isLeaf: boolean;
  keys: number[];
  next: { id: string; isLeaf: boolean } | null;
  prev: { id: string; isLeaf: boolean } | null;
  separatorPks?: number[];
  data?: TableRow[][] | SecondaryLeafEntry[][];
  children?: SerializableBPlusTreeNode[];
}

export interface SearchResult {
  found: boolean;
  rows: TableRow[];
  visitedNodeIds: string[];
  pageIOs: number;
  backToTableIOs: number;
  steps: string[];
  primaryVisitedNodeIds?: string[];
  secondaryVisitedNodeIds?: string[];
  traceSteps?: SearchTraceStep[];
  coveringIndexEligible?: boolean;
}

export interface PresetScenario {
  id: 'sequential-15' | 'duplicate-age-split' | 'three-level-merge';
  name: string;
  description: string;
  recommendedOrder?: OrderOption;
  recommendedView?: 'clustered' | 'secondary';
  hint?: string;
  rows: TableRow[];
}

// AI Configuration Types
export enum AIProvider {
  GEMINI = 'GEMINI',
  SILICONFLOW = 'SILICONFLOW',
  OLLAMA = 'OLLAMA',
}

export interface AIConfig {
  provider: AIProvider;
  apiKey: string; // For Gemini and SiliconFlow
  baseUrl: string; // Primarily for Ollama (e.g., http://localhost:11434/v1) or SiliconFlow
  model: string;
}

export const DEFAULT_AI_CONFIG: Record<AIProvider, AIConfig> = {
  [AIProvider.GEMINI]: {
    provider: AIProvider.GEMINI,
    apiKey: '',
    baseUrl: '',
    model: 'gemini-2.5-flash',
  },
  [AIProvider.SILICONFLOW]: {
    provider: AIProvider.SILICONFLOW,
    apiKey: '',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V3', // Popular model on SiliconFlow
  },
  [AIProvider.OLLAMA]: {
    provider: AIProvider.OLLAMA,
    apiKey: 'ollama', // Not usually needed but required for some headers
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3',
  },
};
