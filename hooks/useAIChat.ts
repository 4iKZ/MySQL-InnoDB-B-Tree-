import { useState, useRef, useCallback, useEffect } from 'react';
import { BPlusTree } from '../utils/bPlusTreeLogic';
import { AIService, AIServiceError, isLocalBaseUrl, validateBaseUrl } from '../services/aiService';
import type { ToastVariant } from '../components/Toast';
import { AIConfig, DEFAULT_AI_CONFIG, TableRow } from '../types';

export const AI_CONFIG_STORAGE_KEY = 'innodb_viz_ai_config';
export const MAX_CONTEXT_JSON_LENGTH = 12_000;

export const CLUSTERED_SYSTEM_INSTRUCTION =
  '你是一个精通 MySQL InnoDB 数据库内核的专家。请结合提供的聚簇索引（Clustered Index，主键 ID）B+ 树 JSON 数据，使用通俗易懂的中文向用户解释根节点、非叶子节点与叶子节点的关系，说明为什么叶子节点保存完整行数据以及 B+ 树如何减少 IO 并支持范围查询，并结合数据中的具体 ID 举例。';

export const SECONDARY_SYSTEM_INSTRUCTION =
  '你是一个精通 MySQL InnoDB 数据库内核的专家。请结合提供的非聚簇索引（Secondary Index，Age）B+ 树 JSON 数据，使用通俗易懂的中文向用户解释根节点、非叶子节点与叶子节点的关系，说明为什么叶子节点只保存索引键和主键 ID、什么是回表查询（Row Lookup），并结合数据中的具体 Age 和 ID 举例。';

export const DDL_SYSTEM_INSTRUCTION =
  '你是一个精通 MySQL InnoDB 数据库内核的专家。请根据提供的 SQL（CREATE TABLE、CREATE INDEX 与 INSERT 语句），使用通俗易懂的中文解释表定义、聚簇索引与辅助索引在 InnoDB 中的存储方式及作用，并结合语句中的字段与数据举例说明。';

export type AIViewMode = 'clustered' | 'secondary' | 'ddl';

export const loadSavedConfig = (): AIConfig => {
  const fallback: AIConfig = { ...DEFAULT_AI_CONFIG };
  try {
    const savedConfig = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!savedConfig) return fallback;
    const parsed: unknown = JSON.parse(savedConfig);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return fallback;
    }
    const record = parsed as Record<string, unknown>;
    return {
      baseUrl: typeof record.baseUrl === 'string' ? record.baseUrl : '',
      apiKey: typeof record.apiKey === 'string' ? record.apiKey : '',
      model: typeof record.model === 'string' ? record.model : '',
    };
  } catch (e) {
    console.error('Failed to load saved AI config:', e);
    return fallback;
  }
};

export const escapeSqlString = (value: string): string =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "''")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');

export const generateDdlSql = (rows: TableRow[]): string => `-- 创建用户表 (聚簇索引结构由 PRIMARY KEY 决定)
CREATE TABLE users (
    id INT NOT NULL,
    name VARCHAR(255),
    age INT,
    PRIMARY KEY (id)  -- 聚簇索引 (Clustered Index)
) ENGINE=InnoDB;

-- 创建辅助索引 (B+树叶子节点存储 age 和 id)
CREATE INDEX idx_age ON users(age); -- 非聚簇索引 (Secondary Index)

-- 当前数据插入语句:
${rows.map(r => `INSERT INTO users (id, name, age) VALUES (${r.id}, '${escapeSqlString(r.name)}', ${r.age});`).join('\n')}
`;

export const serializeWithLimit = (value: unknown, maxLength = MAX_CONTEXT_JSON_LENGTH): string => {
  const compact = JSON.stringify(value, (key, val) => {
    if (key === 'next') {
      return val ? { id: val.id, isLeaf: val.isLeaf } : null;
    }
    if (key === 'parent') {
      return undefined; // Ignore parent reference to avoid circular references
    }
    return val;
  });
  if (!compact) return '';
  if (compact.length <= maxLength) return compact;
  return `${compact.slice(0, maxLength)}...(已截断，原始长度 ${compact.length} 字符)`;
};

export interface UseAIChatOptions {
  onNotify?: (message: string, variant?: ToastVariant) => void;
  onOpenPanel?: () => void;
}

export interface UseAIChatResult {
  aiConfig: AIConfig;
  saveAiConfig: (newConfig: AIConfig) => void;
  isConfigMissing: boolean;
  isApiKeyMissing: boolean;
  isSettingsOpen: boolean;
  setIsSettingsOpen: (open: boolean) => void;
  aiResponse: string;
  isThinking: boolean;
  isStreaming: boolean;
  askAI: (
    viewMode: AIViewMode,
    pkTree: BPlusTree,
    secTree: BPlusTree,
    ddlSql: string
  ) => Promise<void>;
  explainLeafNode: (nodeAttrs: any) => Promise<void>;
  stopStreaming: () => void;
  clearResponse: () => void;
}

export function useAIChat(options: UseAIChatOptions = {}): UseAIChatResult {
  const { onNotify, onOpenPanel } = options;

  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const onOpenPanelRef = useRef(onOpenPanel);
  onOpenPanelRef.current = onOpenPanel;

  const [aiConfig, setAiConfig] = useState<AIConfig>(() => loadSavedConfig());
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [aiResponse, setAiResponse] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);

  const isBaseUrlValid = (() => {
    try {
      validateBaseUrl(aiConfig.baseUrl ?? '');
      return true;
    } catch {
      return false;
    }
  })();
  const isModelMissing = !aiConfig.model?.trim();
  const isLocalEndpoint = isBaseUrlValid && isLocalBaseUrl(aiConfig.baseUrl);
  const isApiKeyMissing = isBaseUrlValid && !isLocalEndpoint && !aiConfig.apiKey?.trim();
  const isConfigMissing = !isBaseUrlValid || isModelMissing || isApiKeyMissing;

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    };
  }, []);

  const saveAiConfig = useCallback((newConfig: AIConfig) => {
    setAiConfig(newConfig);
    setIsSettingsOpen(false);
    try {
      localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(newConfig));
    } catch (e) {
      console.error('Failed to save AI config:', e);
      onNotifyRef.current?.(
        '配置已应用，但保存到本地存储失败（存储不可用或空间已满）。',
        'error'
      );
    }
  }, []);

  const stopStreaming = useCallback(() => {
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsThinking(false);
    setIsStreaming(false);
  }, []);

  const clearResponse = useCallback(() => {
    stopStreaming();
    setAiResponse('');
  }, [stopStreaming]);

  const requireValidConfigOrPrompt = useCallback(
    (includePrivacyHint = false): boolean => {
      if (!isConfigMissing) {
        return true;
      }
      let message: string;
      if (!isBaseUrlValid || isModelMissing) {
        message = '请先配置 Base URL 与模型名称。';
      } else {
        message = '请填写远程服务 API Key。';
      }
      if (includePrivacyHint) {
        message += '\n您的配置仅存储在本地浏览器中。';
      }
      setIsSettingsOpen(true);
      onNotifyRef.current?.(message, 'error');
      return false;
    },
    [isConfigMissing, isBaseUrlValid, isModelMissing]
  );

  const runAIRequest = useCallback(
    async (
      prompt: string,
      contextData: string,
      systemInstruction: string,
      loadingMessage: string,
      fallbackErrorMessage: string
    ) => {
      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const requestId = ++requestIdRef.current;

      setIsThinking(true);
      setIsStreaming(false);
      setAiResponse(loadingMessage);

      let receivedFirstChunk = false;

      try {
        const service = new AIService(aiConfig);
        const answer = await service.generateExplanationStream(prompt, contextData, {
          signal: controller.signal,
          systemInstruction,
          onChunk: delta => {
            if (controller.signal.aborted || requestIdRef.current !== requestId) {
              return;
            }
            if (!receivedFirstChunk) {
              receivedFirstChunk = true;
              setIsStreaming(true);
              setAiResponse(delta);
            } else {
              setAiResponse(prev => prev + delta);
            }
          },
        });
        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }
        if (!receivedFirstChunk && answer) {
          setAiResponse(answer);
        }
      } catch (e: unknown) {
        if (
          controller.signal.aborted ||
          requestIdRef.current !== requestId ||
          (e instanceof AIServiceError && e.code === 'ABORTED')
        ) {
          return;
        }
        if (
          e instanceof AIServiceError &&
          (e.code === 'MISSING_API_KEY' ||
            e.code === 'INVALID_BASE_URL' ||
            e.code === 'INVALID_MODEL')
        ) {
          setIsSettingsOpen(true);
          setAiResponse(e.message);
        } else if (e instanceof AIServiceError) {
          setAiResponse(e.message);
        } else {
          setAiResponse(fallbackErrorMessage);
        }
      } finally {
        if (requestIdRef.current === requestId) {
          abortControllerRef.current = null;
          setIsThinking(false);
          setIsStreaming(false);
        }
      }
    },
    [aiConfig]
  );

  const askAI = useCallback(
    async (
      viewMode: AIViewMode,
      pkTree: BPlusTree,
      secTree: BPlusTree,
      ddlSql: string
    ) => {
      if (!requireValidConfigOrPrompt(true)) {
        return;
      }

      onOpenPanelRef.current?.();

      if (viewMode === 'ddl') {
        await runAIRequest(
          '请解释一下以下 CREATE TABLE、CREATE INDEX 和 INSERT 语句的含义，以及它们在 MySQL InnoDB 中是如何工作的。',
          ddlSql,
          DDL_SYSTEM_INSTRUCTION,
          '',
          '请求出错，请检查设置中的 API 配置是否正确。'
        );
        return;
      }

      const isPrimary = viewMode === 'clustered';
      const activeTree = isPrimary ? pkTree : secTree;
      const treeJson = serializeWithLimit(
        activeTree.toSerializableTree(isPrimary ? 'primary' : 'secondary')
      );
      const contextStr = `当前查看的是: ${
        isPrimary
          ? '聚簇索引 (Clustered Index, Key=ID)'
          : '非聚簇索引 (Secondary Index, Key=Age)'
      }\nTree Structure (compact JSON):\n${treeJson}`;
      const prompt =
        '请解释当前的B+树结构，指出根节点是什么，叶子节点有哪些，以及它们是如何链接的。特别说明一下这种索引类型的特点。';

      await runAIRequest(
        prompt,
        contextStr,
        isPrimary ? CLUSTERED_SYSTEM_INSTRUCTION : SECONDARY_SYSTEM_INSTRUCTION,
        '',
        '请求出错，请检查设置中的 API 配置是否正确。'
      );
    },
    [requireValidConfigOrPrompt, runAIRequest]
  );

  const explainLeafNode = useCallback(
    async (nodeAttrs: any) => {
      if (!nodeAttrs?.isLeaf) {
        return;
      }
      if (!requireValidConfigOrPrompt(false)) {
        return;
      }

      onOpenPanelRef.current?.();

      const isPrimary = nodeAttrs.indexType === 'primary';
      const sanitizedNodeAttrs = isPrimary
        ? nodeAttrs
        : {
            ...nodeAttrs,
            data: Array.isArray(nodeAttrs.data)
              ? nodeAttrs.data.map((bucket: any[], bucketIdx: number) =>
                  bucket.map((r: any) => ({
                    key: nodeAttrs.keys?.[bucketIdx] ?? r.age,
                    pk: r.id,
                  }))
                )
              : nodeAttrs.data,
          };
      const nodeDataStr = serializeWithLimit(sanitizedNodeAttrs);
      const keysLabel = Array.isArray(nodeAttrs.keys) ? nodeAttrs.keys.join(', ') : '';
      const prompt = `
        用户点击了 ${
          isPrimary ? '聚簇索引 (Primary Key)' : '非聚簇索引 (Secondary Index)'
        } 的一个叶子节点。
        数据: ${keysLabel}

        请解释：
        1. 为什么这些数据被聚集在这个节点？
        2. ${
          isPrimary
            ? '为什么聚簇索引的叶子节点包含完整行数据？'
            : '为什么非聚簇索引的叶子节点只包含索引键和主键(PK)？什么是回表(Row Lookup)？'
        }
        3. 这种结构对查询性能的影响。
      `;

      await runAIRequest(
        prompt,
        `选中的叶子节点详情:\n${nodeDataStr}`,
        isPrimary ? CLUSTERED_SYSTEM_INSTRUCTION : SECONDARY_SYSTEM_INSTRUCTION,
        '正在分析选中的叶子节点数据...',
        '无法分析该节点。请检查 API 配置。'
      );
    },
    [requireValidConfigOrPrompt, runAIRequest]
  );

  return {
    aiConfig,
    saveAiConfig,
    isConfigMissing,
    isApiKeyMissing,
    isSettingsOpen,
    setIsSettingsOpen,
    aiResponse,
    isThinking,
    isStreaming,
    askAI,
    explainLeafNode,
    stopStreaming,
    clearResponse,
  };
}
