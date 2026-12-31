import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AIProvider, type AIConfig } from '../../types';

const { googleGenAIMock, generateContentMock, generateContentStreamMock } = vi.hoisted(() => ({
  googleGenAIMock: vi.fn(),
  generateContentMock: vi.fn(),
  generateContentStreamMock: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  GoogleGenAI: googleGenAIMock,
}));

import { AIService, AIServiceError, validateBaseUrl } from '../aiService';

describe('validateBaseUrl', () => {
  it('Gemini 模式允许空字符串并原样返回', () => {
    expect(validateBaseUrl('', AIProvider.GEMINI)).toBe('');
    expect(validateBaseUrl('   ', AIProvider.GEMINI)).toBe('');
  });

  it('OpenAI 兼容模式拒绝空字符串与相对路径', () => {
    expect(() => validateBaseUrl('', AIProvider.SILICONFLOW)).toThrowError(AIServiceError);
    expect(() => validateBaseUrl('   ', AIProvider.OLLAMA)).toThrowError(AIServiceError);
    expect(() => validateBaseUrl('/v1', AIProvider.SILICONFLOW)).toThrowError(AIServiceError);
    expect(() => validateBaseUrl('/api/chat', AIProvider.GEMINI)).toThrowError(AIServiceError);
  });

  it('应拒绝非本机 HTTP、伪造 localhost 域名、非法协议与 query/hash', () => {
    const invalidUrls = [
      'http://example.com/v1',
      'http://api.siliconflow.cn/v1',
      'http://localhost.evil.com/v1',
      'http://127.0.0.1.evil.com/v1',
      'ftp://example.com/v1',
      'javascript:alert(1)',
      'https://api.siliconflow.cn/v1?foo=bar',
      'https://api.siliconflow.cn/v1#section',
    ];

    for (const url of invalidUrls) {
      expect(() => validateBaseUrl(url, AIProvider.SILICONFLOW)).toThrowError(AIServiceError);
    }
  });

  it('应允许 HTTPS 及本机 localhost / 127.0.0.1 / [::1] 的 HTTP 并去除末尾斜杠', () => {
    expect(validateBaseUrl('https://api.siliconflow.cn/v1///', AIProvider.SILICONFLOW)).toBe(
      'https://api.siliconflow.cn/v1'
    );
    expect(validateBaseUrl('https://proxy.example.com/', AIProvider.GEMINI)).toBe(
      'https://proxy.example.com'
    );
    expect(validateBaseUrl('http://localhost:11434/v1/', AIProvider.OLLAMA)).toBe(
      'http://localhost:11434/v1'
    );
    expect(validateBaseUrl('http://127.0.0.1:11434/v1///', AIProvider.OLLAMA)).toBe(
      'http://127.0.0.1:11434/v1'
    );
    expect(validateBaseUrl('http://[::1]:11434/v1/', AIProvider.OLLAMA)).toBe(
      'http://[::1]:11434/v1'
    );
  });
});

describe('AIService', () => {
  const siliconFlowConfig: AIConfig = {
    provider: AIProvider.SILICONFLOW,
    apiKey: 'sk-test',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'deepseek-ai/DeepSeek-V3',
  };

  const geminiConfig: AIConfig = {
    provider: AIProvider.GEMINI,
    apiKey: 'gemini-key',
    baseUrl: '',
    model: 'gemini-2.5-flash',
  };

  const ollamaConfig: AIConfig = {
    provider: AIProvider.OLLAMA,
    apiKey: '',
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3',
  };

  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    googleGenAIMock.mockImplementation(function GoogleGenAIStub() {
      return {
        models: {
          generateContent: generateContentMock,
          generateContentStream: generateContentStreamMock,
        },
      };
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it('非 Ollama 缺少 API Key 时应抛出 AIServiceError(MISSING_API_KEY)', async () => {
    const service = new AIService({ ...siliconFlowConfig, apiKey: '   ' });
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      name: 'AIServiceError',
      code: 'MISSING_API_KEY',
    });

    const geminiService = new AIService({ ...geminiConfig, apiKey: '' });
    await expect(geminiService.generateExplanation('p', 'c')).rejects.toMatchObject({
      name: 'AIServiceError',
      code: 'MISSING_API_KEY',
    });
  });

  it('模型名称为空时应抛出 AIServiceError(INVALID_MODEL)', async () => {
    const service = new AIService({ ...siliconFlowConfig, model: '   ' });
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      name: 'AIServiceError',
      code: 'INVALID_MODEL',
    });
  });

  it('Gemini 分支应真实调用 @google/genai 并在 baseUrl 为空时省略 httpOptions.baseUrl', async () => {
    generateContentMock.mockResolvedValue({ text: 'gemini reply' });
    const service = new AIService(geminiConfig);

    const text = await service.generateExplanation('问题', '上下文', {
      systemInstruction: '自定义系统提示',
      timeoutMs: 15_000,
    });

    expect(text).toBe('gemini reply');
    expect(googleGenAIMock).toHaveBeenCalledTimes(1);
    expect(googleGenAIMock).toHaveBeenCalledWith({
      apiKey: 'gemini-key',
      httpOptions: { timeout: 15_000 },
    });
    expect(generateContentMock).toHaveBeenCalledWith({
      model: 'gemini-2.5-flash',
      contents: '上下文数据:\n上下文\n\n用户问题:\n问题',
      config: expect.objectContaining({
        systemInstruction: '自定义系统提示',
        abortSignal: expect.any(AbortSignal),
      }),
    });
  });

  it('Gemini 分支应校验并透传归一化后的 httpOptions.baseUrl', async () => {
    generateContentMock.mockResolvedValue({ text: 'proxy reply' });
    const service = new AIService({
      ...geminiConfig,
      baseUrl: 'https://proxy.example.com///',
    });

    const text = await service.generateExplanation('p', 'c');
    expect(text).toBe('proxy reply');
    expect(googleGenAIMock).toHaveBeenCalledWith({
      apiKey: 'gemini-key',
      httpOptions: {
        baseUrl: 'https://proxy.example.com',
        timeout: 30_000,
      },
    });
  });

  it('Gemini 分支应拒绝非法 baseUrl', async () => {
    const service = new AIService({
      ...geminiConfig,
      baseUrl: 'http://example.com/proxy',
    });
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      code: 'INVALID_BASE_URL',
    });
    expect(googleGenAIMock).not.toHaveBeenCalled();
  });

  it('Gemini 分支异常应抛出结构化 AIServiceError 且保留 status', async () => {
    const sdkError = Object.assign(new Error('invalid api key'), { status: 403 });
    generateContentMock.mockRejectedValue(sdkError);
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const service = new AIService(geminiConfig);
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      name: 'AIServiceError',
      code: 'HTTP_ERROR',
      status: 403,
      message: expect.stringContaining('invalid api key'),
    });
    consoleSpy.mockRestore();
  });

  it('Gemini 分支返回空文本时应抛出 INVALID_RESPONSE', async () => {
    generateContentMock.mockResolvedValue({ text: '   ' });
    const service = new AIService(geminiConfig);
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('Ollama 空 Key 与纯空白 Key 均免校验且不发送 Authorization 头', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: 'local ok' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock;

    for (const apiKey of ['', '   ']) {
      fetchMock.mockClear();
      const service = new AIService({
        ...ollamaConfig,
        apiKey,
        baseUrl: 'http://localhost:11434/v1/',
      });
      const text = await service.generateExplanation('hi', 'ctx');
      expect(text).toBe('local ok');

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('http://localhost:11434/v1/chat/completions');
      expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
      expect(init.headers).not.toHaveProperty('Authorization');
    }
  });

  it('Ollama 配置了非空 Key 时应附带 Authorization Bearer 头', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'ollama auth ok' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock;

    const service = new AIService({ ...ollamaConfig, apiKey: 'ollama' });
    const text = await service.generateExplanation('hi', 'ctx');
    expect(text).toBe('ollama auth ok');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer ollama');
  });

  it('OpenAI-compatible 应归一化 URL 并发送正确的 Headers 与 Body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'hello' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    );
    globalThis.fetch = fetchMock;

    const service = new AIService({
      ...siliconFlowConfig,
      baseUrl: 'https://api.siliconflow.cn/v1///',
    });
    const text = await service.generateExplanation('解释 DDL', 'CREATE TABLE users (id INT);', {
      systemInstruction: '你是 SQL 专家',
    });

    expect(text).toBe('hello');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.siliconflow.cn/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer sk-test',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({
      model: 'deepseek-ai/DeepSeek-V3',
      messages: [
        { role: 'system', content: '你是 SQL 专家' },
        { role: 'user', content: '上下文数据:\nCREATE TABLE users (id INT);\n\n用户问题:\n解释 DDL' },
      ],
      stream: false,
    });
  });

  it('OpenAI-compatible 非 2xx 响应应抛出 HTTP_ERROR 并截断超长错误体', async () => {
    const longBody = 'E'.repeat(500);
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(longBody, {
        status: 401,
        statusText: 'Unauthorized',
      })
    );

    const service = new AIService(siliconFlowConfig);
    await expect(service.generateExplanation('p', 'c')).rejects.toSatisfy((error: unknown) => {
      if (!(error instanceof AIServiceError)) return false;
      expect(error.code).toBe('HTTP_ERROR');
      expect(error.status).toBe(401);
      expect(error.message).toContain('401');
      expect(error.message.length).toBeLessThan(360);
      expect(error.message.endsWith('...')).toBe(true);
      return true;
    });
  });

  it('OpenAI-compatible 应拒绝非 JSON content-type 与损坏 JSON', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response('<html>502 Bad Gateway</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    );
    const service = new AIService(siliconFlowConfig);
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      message: expect.stringContaining('text/html'),
    });

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response('{not-json', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      message: expect.stringContaining('JSON'),
    });
  });

  it('OpenAI-compatible 响应体包含 data.error 或缺少 content 时应抛出结构化错误', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const service = new AIService(siliconFlowConfig);
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      code: 'API_ERROR',
      message: expect.stringContaining('quota exceeded'),
    });

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    });
  });

  it('支持外部 AbortSignal 预取消与进行中取消', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;
    const service = new AIService(siliconFlowConfig);

    const alreadyAborted = new AbortController();
    alreadyAborted.abort();
    await expect(
      service.generateExplanation('p', 'c', { signal: alreadyAborted.signal })
    ).rejects.toMatchObject({ code: 'ABORTED' });
    expect(fetchMock).not.toHaveBeenCalled();

    const controller = new AbortController();
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    });

    const pending = service.generateExplanation('p', 'c', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('请求超过 timeoutMs 时应抛出 AIServiceError(TIMEOUT)', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    });

    const service = new AIService(siliconFlowConfig);
    const pending = service.generateExplanation('p', 'c', { timeoutMs: 250 });
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'TIMEOUT',
      message: expect.stringContaining('250ms'),
    });

    await vi.advanceTimersByTimeAsync(250);
    await assertion;
  });

  it('Gemini SDK 挂起未响应 abortSignal 时也应在 timeoutMs 后超时', async () => {
    vi.useFakeTimers();
    generateContentMock.mockImplementation(() => new Promise(() => {}));

    const service = new AIService(geminiConfig);
    const pending = service.generateExplanation('p', 'c', { timeoutMs: 200 });
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'TIMEOUT',
      message: expect.stringContaining('200ms'),
    });

    await vi.advanceTimersByTimeAsync(200);
    await assertion;
  });

  describe('generateExplanationStream', () => {
    function createChunkedStream(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
      return new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) {
            controller.enqueue(chunk);
          }
          controller.close();
        },
      });
    }

    it('Gemini generateContentStream 逐块回调并拼接完整文本', async () => {
      async function* fakeStream() {
        yield { text: '你好' };
        yield { text: '' };
        yield { text: '，B+ 树' };
        yield { text: '已分析完成。' };
      }
      generateContentStreamMock.mockResolvedValue(fakeStream());

      const deltas: string[] = [];
      const service = new AIService(geminiConfig);
      const result = await service.generateExplanationStream('解释结构', 'ctx', {
        systemInstruction: 'sys',
        onChunk: delta => deltas.push(delta),
      });

      expect(deltas).toEqual(['你好', '，B+ 树', '已分析完成。']);
      expect(result).toBe('你好，B+ 树已分析完成。');
      expect(generateContentStreamMock).toHaveBeenCalledWith({
        model: 'gemini-2.5-flash',
        contents: '上下文数据:\nctx\n\n用户问题:\n解释结构',
        config: expect.objectContaining({
          systemInstruction: 'sys',
          abortSignal: expect.any(AbortSignal),
        }),
      });
    });

    it('Gemini 流式返回空内容时应抛出 INVALID_RESPONSE', async () => {
      async function* emptyStream() {
        yield { text: '   ' };
      }
      generateContentStreamMock.mockResolvedValue(emptyStream());

      const service = new AIService(geminiConfig);
      await expect(
        service.generateExplanationStream('p', 'c', { onChunk: () => {} })
      ).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    });

    it('Gemini 流式支持外部 AbortSignal 中止与 timeoutMs 超时', async () => {
      const controller = new AbortController();
      async function* slowStream() {
        yield { text: '第一段' };
        controller.abort();
        yield { text: '不应到达' };
      }
      generateContentStreamMock.mockResolvedValue(slowStream());

      const deltas: string[] = [];
      const service = new AIService(geminiConfig);
      await expect(
        service.generateExplanationStream('p', 'c', {
          signal: controller.signal,
          onChunk: delta => deltas.push(delta),
        })
      ).rejects.toMatchObject({ code: 'ABORTED' });
      expect(deltas).toEqual(['第一段']);

      vi.useFakeTimers();
      generateContentStreamMock.mockImplementation(() => new Promise(() => {}));
      const pending = service.generateExplanationStream('p', 'c', {
        timeoutMs: 180,
        onChunk: () => {},
      });
      const assertion = expect(pending).rejects.toMatchObject({ code: 'TIMEOUT' });
      await vi.advanceTimersByTimeAsync(180);
      await assertion;
    });

    it('OpenAI SSE 正确处理跨 chunk 拆行、UTF-8 多字节、CRLF、注释行与 [DONE]', async () => {
      const encoder = new TextEncoder();
      const rawSse = [
        ': keep-alive\r\n',
        'data: {"choices":[{"delta":{"content":"InnoDB "}}]}\r\n',
        '\r\n',
        'data: {"choices":[{"delta":{"content":"聚簇索引"}}]}\r\n',
        'data: {"choices":[{"delta":{}}]}\r\n',
        'data: [DONE]\r\n',
        'data: {"choices":[{"delta":{"content":"不应读取"}}]}\r\n',
      ].join('');
      const bytes = encoder.encode(rawSse);

      // Slice into small arbitrary chunks to split CRLF, JSON lines, and multi-byte UTF-8 chars
      const chunks: Uint8Array[] = [];
      for (let i = 0; i < bytes.length; i += 7) {
        chunks.push(bytes.slice(i, i + 7));
      }

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(createChunkedStream(chunks), {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        })
      );
      globalThis.fetch = fetchMock;

      const deltas: string[] = [];
      const service = new AIService(siliconFlowConfig);
      const result = await service.generateExplanationStream('解释', 'ctx', {
        onChunk: delta => deltas.push(delta),
      });

      expect(JSON.parse(fetchMock.mock.calls[0][1].body).stream).toBe(true);
      expect(deltas.join('')).toBe('InnoDB 聚簇索引');
      expect(result).toBe('InnoDB 聚簇索引');
    });

    it('OpenAI SSE 遇到 data.error 或 HTTP 错误应抛出结构化错误', async () => {
      const encoder = new TextEncoder();
      globalThis.fetch = vi.fn().mockResolvedValueOnce(
        new Response(
          createChunkedStream([encoder.encode('data: {"error":{"message":"rate limit"}}\n\n')]),
          {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          }
        )
      );

      const service = new AIService(siliconFlowConfig);
      await expect(
        service.generateExplanationStream('p', 'c', { onChunk: () => {} })
      ).rejects.toMatchObject({
        code: 'API_ERROR',
        message: expect.stringContaining('rate limit'),
      });

      globalThis.fetch = vi.fn().mockResolvedValueOnce(
        new Response('Server Busy', {
          status: 503,
          statusText: 'Service Unavailable',
        })
      );
      await expect(
        service.generateExplanationStream('p', 'c', { onChunk: () => {} })
      ).rejects.toMatchObject({
        code: 'HTTP_ERROR',
        status: 503,
      });
    });

    it('OpenAI 流式请求收到普通 application/json 响应时兼容降级并回调 onChunk', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: 'fallback json text' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const deltas: string[] = [];
      const service = new AIService(siliconFlowConfig);
      const result = await service.generateExplanationStream('p', 'c', {
        onChunk: delta => deltas.push(delta),
      });

      expect(deltas).toEqual(['fallback json text']);
      expect(result).toBe('fallback json text');
    });

    it('OpenAI SSE 支持外部 Abort 取消进行中的流', async () => {
      const encoder = new TextEncoder();
      const controller = new AbortController();
      const stream = new ReadableStream<Uint8Array>({
        start(streamCtrl) {
          streamCtrl.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"part1"}}]}\n\n'));
        },
      });

      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        })
      );

      const deltas: string[] = [];
      const service = new AIService(siliconFlowConfig);
      const pending = service.generateExplanationStream('p', 'c', {
        signal: controller.signal,
        onChunk: delta => {
          deltas.push(delta);
          controller.abort();
        },
      });

      await expect(pending).rejects.toMatchObject({ code: 'ABORTED' });
      expect(deltas).toEqual(['part1']);
    });
  });
});
