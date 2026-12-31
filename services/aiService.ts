import { AIConfig, AIProvider } from "../types";

export const DEFAULT_TIMEOUT_MS = 30_000;
export const MAX_ERROR_TEXT_LENGTH = 300;

const LOCAL_HTTP_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const DEFAULT_SYSTEM_INSTRUCTION =
  "你是一个精通 MySQL InnoDB 数据库内核的专家，请使用通俗易懂的中文回答用户关于索引结构或 SQL 语句的问题，并紧扣提供的上下文进行分析。";

export type AIServiceErrorCode =
  | "MISSING_API_KEY"
  | "INVALID_MODEL"
  | "INVALID_BASE_URL"
  | "TIMEOUT"
  | "ABORTED"
  | "HTTP_ERROR"
  | "INVALID_RESPONSE"
  | "API_ERROR"
  | "NETWORK_ERROR";

export class AIServiceError extends Error {
  readonly code: AIServiceErrorCode;
  readonly status?: number;

  constructor(code: AIServiceErrorCode, message: string, status?: number) {
    super(message);
    this.name = "AIServiceError";
    this.code = code;
    this.status = status;
  }
}

export interface GenerateExplanationOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  systemInstruction?: string;
}

export interface GenerateExplanationStreamOptions extends GenerateExplanationOptions {
  onChunk: (delta: string) => void;
}

interface PreparedRequest {
  apiKey: string;
  model: string;
  baseUrl: string;
  timeoutMs: number;
  systemInstruction: string;
  userContent: string;
}

function truncateText(text: string, maxLength = MAX_ERROR_TEXT_LENGTH): string {
  const normalized = text.trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength)}...`;
}

function isAbortError(error: unknown): boolean {
  if (typeof DOMException !== "undefined" && error instanceof DOMException && error.name === "AbortError") {
    return true;
  }
  if (error instanceof Error && error.name === "AbortError") {
    return true;
  }
  return false;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === "string" && error) {
    return error;
  }
  return "未知错误";
}

function getErrorStatus(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error) {
    const status = (error as { status?: unknown }).status;
    if (typeof status === "number" && Number.isFinite(status)) {
      return status;
    }
  }
  return undefined;
}

function extractApiErrorMessage(errorObj: unknown): string {
  if (typeof errorObj === "string") {
    return errorObj;
  }
  if (
    errorObj &&
    typeof errorObj === "object" &&
    "message" in errorObj &&
    typeof (errorObj as { message?: unknown }).message === "string"
  ) {
    return (errorObj as { message: string }).message;
  }
  return JSON.stringify(errorObj);
}

export function validateBaseUrl(rawUrl: string, provider: AIProvider): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    if (provider === AIProvider.GEMINI) {
      return "";
    }
    throw new AIServiceError("INVALID_BASE_URL", "Base URL 不能为空。");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AIServiceError("INVALID_BASE_URL", "Base URL 格式无效，请填写完整的 http(s):// 地址。");
  }

  if (parsed.protocol === "https:") {
    // Allowed for any host
  } else if (parsed.protocol === "http:") {
    if (!LOCAL_HTTP_HOSTS.has(parsed.hostname.toLowerCase())) {
      throw new AIServiceError(
        "INVALID_BASE_URL",
        "仅本机地址（localhost / 127.0.0.1 / [::1]）允许使用明文 HTTP，其他服务请使用 HTTPS。"
      );
    }
  } else {
    throw new AIServiceError("INVALID_BASE_URL", "Base URL 仅支持 HTTPS 或本机 HTTP 协议。");
  }

  if (parsed.search || parsed.hash) {
    throw new AIServiceError("INVALID_BASE_URL", "Base URL 不能包含查询参数或片段（#）。");
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  return `${parsed.origin}${normalizedPath}`;
}

async function runWithAbortSignal<T>(
  operation: Promise<T>,
  signal: AbortSignal,
  createAbortError: () => AIServiceError
): Promise<T> {
  if (signal.aborted) {
    operation.catch(() => {});
    throw createAbortError();
  }

  let onAbort: (() => void) | undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => {
      operation.catch(() => {});
      reject(createAbortError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

  try {
    return await Promise.race([operation, abortPromise]);
  } finally {
    if (onAbort) {
      signal.removeEventListener("abort", onAbort);
    }
  }
}

export class AIService {
  private config: AIConfig;

  constructor(config: AIConfig) {
    this.config = config;
  }

  private prepareRequest(
    prompt: string,
    contextData: string,
    options?: GenerateExplanationOptions
  ): PreparedRequest {
    const apiKey = this.config.apiKey?.trim() ?? "";
    if (this.config.provider !== AIProvider.OLLAMA && !apiKey) {
      throw new AIServiceError("MISSING_API_KEY", "请先配置 API Key。");
    }

    const model = this.config.model?.trim() ?? "";
    if (!model) {
      throw new AIServiceError("INVALID_MODEL", "模型名称不能为空。");
    }

    const baseUrl = validateBaseUrl(this.config.baseUrl ?? "", this.config.provider);
    const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const systemInstruction = options?.systemInstruction?.trim() || DEFAULT_SYSTEM_INSTRUCTION;
    const userContent = contextData ? `上下文数据:\n${contextData}\n\n用户问题:\n${prompt}` : prompt;

    return {
      apiKey,
      model,
      baseUrl,
      timeoutMs,
      systemInstruction,
      userContent,
    };
  }

  private async executeWithLifecycle(
    prepared: PreparedRequest,
    options: GenerateExplanationOptions | undefined,
    runner: (signal: AbortSignal, createAbortError: () => AIServiceError) => Promise<string>
  ): Promise<string> {
    const { timeoutMs } = prepared;
    const controller = new AbortController();
    let timedOut = false;

    const createAbortError = () =>
      timedOut
        ? new AIServiceError("TIMEOUT", `请求超时（超过 ${timeoutMs}ms）。`)
        : new AIServiceError("ABORTED", "请求已取消。");

    const onExternalAbort = () => {
      controller.abort(options?.signal?.reason);
    };

    if (options?.signal) {
      if (options.signal.aborted) {
        throw createAbortError();
      }
      options.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    const timeoutId =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, timeoutMs)
        : undefined;

    try {
      const request = runner(controller.signal, createAbortError);
      return await runWithAbortSignal(request, controller.signal, createAbortError);
    } catch (error: unknown) {
      if (error instanceof AIServiceError) {
        throw error;
      }
      if (timedOut) {
        throw new AIServiceError("TIMEOUT", `请求超时（超过 ${timeoutMs}ms）。`);
      }
      if (options?.signal?.aborted || isAbortError(error)) {
        throw new AIServiceError("ABORTED", "请求已取消。");
      }

      const status = getErrorStatus(error);
      const message = truncateText(getErrorMessage(error));
      console.error("AI Service Error:", error);
      if (status !== undefined) {
        throw new AIServiceError("HTTP_ERROR", `AI 请求失败 (${status}): ${message}`, status);
      }
      throw new AIServiceError("NETWORK_ERROR", `AI 调用失败: ${message}`);
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      options?.signal?.removeEventListener("abort", onExternalAbort);
    }
  }

  async generateExplanation(
    prompt: string,
    contextData: string,
    options?: GenerateExplanationOptions
  ): Promise<string> {
    const prepared = this.prepareRequest(prompt, contextData, options);
    return this.executeWithLifecycle(prepared, options, signal =>
      this.config.provider === AIProvider.GEMINI
        ? this.callGemini(
            prepared.userContent,
            prepared.apiKey,
            prepared.model,
            prepared.baseUrl,
            prepared.systemInstruction,
            signal,
            prepared.timeoutMs
          )
        : this.callOpenAICompatible(
            prepared.userContent,
            prepared.apiKey,
            prepared.model,
            prepared.baseUrl,
            prepared.systemInstruction,
            signal
          )
    );
  }

  async generateExplanationStream(
    prompt: string,
    contextData: string,
    options: GenerateExplanationStreamOptions
  ): Promise<string> {
    const prepared = this.prepareRequest(prompt, contextData, options);
    return this.executeWithLifecycle(prepared, options, (signal, createAbortError) =>
      this.config.provider === AIProvider.GEMINI
        ? this.callGeminiStream(
            prepared.userContent,
            prepared.apiKey,
            prepared.model,
            prepared.baseUrl,
            prepared.systemInstruction,
            signal,
            prepared.timeoutMs,
            options.onChunk,
            createAbortError
          )
        : this.callOpenAICompatibleStream(
            prepared.userContent,
            prepared.apiKey,
            prepared.model,
            prepared.baseUrl,
            prepared.systemInstruction,
            signal,
            options.onChunk,
            createAbortError
          )
    );
  }

  private async createGeminiClient(apiKey: string, baseUrl: string, timeoutMs: number) {
    const { GoogleGenAI } = await import("@google/genai");

    const httpOptions: { baseUrl?: string; timeout?: number } = {};
    if (baseUrl) {
      httpOptions.baseUrl = baseUrl;
    }
    if (timeoutMs > 0) {
      httpOptions.timeout = timeoutMs;
    }

    return new GoogleGenAI({
      apiKey,
      ...(Object.keys(httpOptions).length > 0 ? { httpOptions } : {}),
    });
  }

  private async callGemini(
    userContent: string,
    apiKey: string,
    model: string,
    baseUrl: string,
    systemInstruction: string,
    signal: AbortSignal,
    timeoutMs: number
  ): Promise<string> {
    const ai = await this.createGeminiClient(apiKey, baseUrl, timeoutMs);

    const response = await ai.models.generateContent({
      model,
      contents: userContent,
      config: {
        systemInstruction,
        abortSignal: signal,
      },
    });

    const text = response?.text;
    if (typeof text !== "string" || !text.trim()) {
      throw new AIServiceError("INVALID_RESPONSE", "Gemini 未返回有效文本内容。");
    }

    return text;
  }

  private async callGeminiStream(
    userContent: string,
    apiKey: string,
    model: string,
    baseUrl: string,
    systemInstruction: string,
    signal: AbortSignal,
    timeoutMs: number,
    onChunk: (delta: string) => void,
    createAbortError: () => AIServiceError
  ): Promise<string> {
    const ai = await this.createGeminiClient(apiKey, baseUrl, timeoutMs);

    const stream = await ai.models.generateContentStream({
      model,
      contents: userContent,
      config: {
        systemInstruction,
        abortSignal: signal,
      },
    });

    let fullText = "";
    for await (const chunk of stream) {
      if (signal.aborted) {
        throw createAbortError();
      }
      const text = chunk?.text;
      if (typeof text === "string" && text.length > 0) {
        fullText += text;
        onChunk(text);
      }
    }

    if (signal.aborted) {
      throw createAbortError();
    }

    if (!fullText.trim()) {
      throw new AIServiceError("INVALID_RESPONSE", "Gemini 未返回有效文本内容。");
    }

    return fullText;
  }

  private buildOpenAIHeaders(apiKey: string): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) {
      headers["Authorization"] = `Bearer ${apiKey}`;
    }
    return headers;
  }

  private async assertResponseOk(response: Response): Promise<void> {
    if (!response.ok) {
      let errText = "";
      try {
        errText = await response.text();
      } catch {
        errText = "";
      }
      const summary = truncateText(errText) || response.statusText || "未知错误";
      throw new AIServiceError("HTTP_ERROR", `API 请求失败 (${response.status}): ${summary}`, response.status);
    }
  }

  private async parseOpenAIJsonResponse(response: Response): Promise<string> {
    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new AIServiceError("INVALID_RESPONSE", "响应 JSON 解析失败，请检查 Base URL 是否指向兼容接口。");
    }

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new AIServiceError("INVALID_RESPONSE", "AI 服务返回了无效的数据结构。");
    }

    const record = data as Record<string, unknown>;
    if (record.error) {
      throw new AIServiceError("API_ERROR", `AI 服务返回错误: ${truncateText(extractApiErrorMessage(record.error))}`);
    }

    const choices = record.choices;
    const firstChoice = Array.isArray(choices) ? choices[0] : undefined;
    const message =
      firstChoice && typeof firstChoice === "object" ? (firstChoice as Record<string, unknown>).message : undefined;
    const content =
      message && typeof message === "object" ? (message as Record<string, unknown>).content : undefined;

    if (typeof content !== "string" || !content.trim()) {
      throw new AIServiceError("INVALID_RESPONSE", "未收到有效回复内容。");
    }

    return content;
  }

  private async callOpenAICompatible(
    userContent: string,
    apiKey: string,
    model: string,
    baseUrl: string,
    systemInstruction: string,
    signal: AbortSignal
  ): Promise<string> {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: this.buildOpenAIHeaders(apiKey),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemInstruction },
          { role: "user", content: userContent },
        ],
        stream: false,
      }),
      signal,
    });

    await this.assertResponseOk(response);

    const contentType = response.headers?.get?.("content-type") ?? "";
    if (contentType && !/json/i.test(contentType)) {
      let rawText = "";
      try {
        rawText = await response.text();
      } catch {
        rawText = "";
      }
      const summary = truncateText(rawText);
      throw new AIServiceError(
        "INVALID_RESPONSE",
        `服务返回了非 JSON 响应 (${contentType})${summary ? `: ${summary}` : ""}`
      );
    }

    return this.parseOpenAIJsonResponse(response);
  }

  private async callOpenAICompatibleStream(
    userContent: string,
    apiKey: string,
    model: string,
    baseUrl: string,
    systemInstruction: string,
    signal: AbortSignal,
    onChunk: (delta: string) => void,
    createAbortError: () => AIServiceError
  ): Promise<string> {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: this.buildOpenAIHeaders(apiKey),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemInstruction },
          { role: "user", content: userContent },
        ],
        stream: true,
      }),
      signal,
    });

    await this.assertResponseOk(response);

    const contentType = response.headers?.get?.("content-type") ?? "";
    // Graceful fallback when server responds with regular JSON instead of SSE
    if (/json/i.test(contentType)) {
      const content = await this.parseOpenAIJsonResponse(response);
      if (signal.aborted) {
        throw createAbortError();
      }
      onChunk(content);
      return content;
    }

    if (contentType && !/text\/event-stream/i.test(contentType)) {
      let rawText = "";
      try {
        rawText = await response.text();
      } catch {
        rawText = "";
      }
      const summary = truncateText(rawText);
      throw new AIServiceError(
        "INVALID_RESPONSE",
        `服务返回了非流式响应 (${contentType})${summary ? `: ${summary}` : ""}`
      );
    }

    const reader = response.body?.getReader?.();
    if (!reader) {
      const content = await this.parseOpenAIJsonResponse(response);
      if (signal.aborted) {
        throw createAbortError();
      }
      onChunk(content);
      return content;
    }

    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let fullText = "";
    let done = false;

    const handleAbort = () => {
      reader.cancel().catch(() => {});
    };
    signal.addEventListener("abort", handleAbort, { once: true });

    const processLine = (rawLine: string): void => {
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith(":") || !trimmed.startsWith("data:")) {
        return;
      }

      const payload = trimmed.slice(5).trim();
      if (!payload) {
        return;
      }
      if (payload === "[DONE]") {
        done = true;
        return;
      }

      let data: unknown;
      try {
        data = JSON.parse(payload);
      } catch {
        throw new AIServiceError("INVALID_RESPONSE", `SSE 数据 JSON 解析失败: ${truncateText(payload)}`);
      }

      if (!data || typeof data !== "object" || Array.isArray(data)) {
        throw new AIServiceError("INVALID_RESPONSE", "AI 服务返回了无效的流式数据结构。");
      }

      const record = data as Record<string, unknown>;
      if (record.error) {
        throw new AIServiceError("API_ERROR", `AI 服务返回错误: ${truncateText(extractApiErrorMessage(record.error))}`);
      }

      const choices = record.choices;
      const firstChoice = Array.isArray(choices) ? choices[0] : undefined;
      const deltaObj =
        firstChoice && typeof firstChoice === "object" ? (firstChoice as Record<string, unknown>).delta : undefined;
      const deltaContent =
        deltaObj && typeof deltaObj === "object" ? (deltaObj as Record<string, unknown>).content : undefined;

      if (typeof deltaContent === "string" && deltaContent.length > 0) {
        fullText += deltaContent;
        if (!signal.aborted) {
          onChunk(deltaContent);
        }
      }
    };

    try {
      while (!done) {
        if (signal.aborted) {
          throw createAbortError();
        }
        const { value, done: streamDone } = await reader.read();
        if (streamDone) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx = buffer.indexOf("\n");
        while (newlineIdx !== -1 && !done) {
          const line = buffer.slice(0, newlineIdx);
          buffer = buffer.slice(newlineIdx + 1);
          processLine(line);
          newlineIdx = buffer.indexOf("\n");
        }
      }

      if (done) {
        reader.cancel().catch(() => {});
      } else {
        buffer += decoder.decode();
        if (buffer.length > 0) {
          for (const trailingLine of buffer.split("\n")) {
            if (done) break;
            processLine(trailingLine);
          }
        }
      }
    } finally {
      signal.removeEventListener("abort", handleAbort);
      try {
        reader.releaseLock();
      } catch {
        // Ignore release errors when stream is already closed/errored
      }
    }

    if (signal.aborted) {
      throw createAbortError();
    }

    if (!fullText.trim()) {
      throw new AIServiceError("INVALID_RESPONSE", "未收到有效回复内容。");
    }

    return fullText;
  }
}
