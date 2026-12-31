import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AIConfig } from '../../types';
import { AIService, AIServiceError, isLocalBaseUrl, validateBaseUrl } from '../aiService';

describe('isLocalBaseUrl', () => {
  it('识别本机 HTTP / HTTPS 地址为 true', () => {
    expect(isLocalBaseUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLocalBaseUrl('https://localhost:8443/v1')).toBe(true);
    expect(isLocalBaseUrl('http://127.0.0.1:8080/v1')).toBe(true);
    expect(isLocalBaseUrl('http://[::1]:11434/v1')).toBe(true);
    expect(isLocalBaseUrl('  http://LOCALHOST:3000/v1  ')).toBe(true);
  });

  it('非本机地址、伪造域名、非 HTTP(S) 协议或解析失败时安全返回 false', () => {
    const cases = [
      '',
      '   ',
      '/v1',
      'not-a-valid-url',
      'https://api.example.com/v1',
      'http://example.com/v1',
      'http://localhost.evil.com/v1',
      'http://127.0.0.1.evil.com/v1',
      'ftp://localhost/v1',
      'javascript:alert(1)',
    ];
    for (const url of cases) {
      expect(isLocalBaseUrl(url)).toBe(false);
    }
  });
});

describe('validateBaseUrl', () => {
  it('拒绝空字符串、空白与相对路径', () => {
    expect(() => validateBaseUrl('')).toThrowError(AIServiceError);
    expect(() => validateBaseUrl('   ')).toThrowError(AIServiceError);
    expect(() => validateBaseUrl('/v1')).toThrowError(AIServiceError);
    expect(() => validateBaseUrl('/api/chat/completions')).toThrowError(AIServiceError);
  });

  it('拒绝非本机 HTTP、伪造 localhost 域名、非法协议与 query/hash', () => {
    const invalidUrls = [
      'http://example.com/v1',
      'http://api.example.com/v1',
      'http://localhost.evil.com/v1',
      'http://127.0.0.1.evil.com/v1',
      'ftp://example.com/v1',
      'javascript:alert(1)',
      'https://api.example.com/v1?foo=bar',
      'https://api.example.com/v1#section',
    ];

    for (const url of invalidUrls) {
      expect(() => validateBaseUrl(url)).toThrowError(AIServiceError);
    }
  });

  it('允许 HTTPS 及本机 HTTP 并剥离末尾斜杠与 /chat/completions', () => {
    expect(validateBaseUrl('https://api.example.com/v1///')).toBe(
      'https://api.example.com/v1'
    );
    expect(validateBaseUrl('https://api.example.com/v1/chat/completions')).toBe(
      'https://api.example.com/v1'
    );
    expect(validateBaseUrl('https://api.example.com/v1/chat/completions///')).toBe(
      'https://api.example.com/v1'
    );
    expect(validateBaseUrl('https://api.example.com/chat/completions/')).toBe(
      'https://api.example.com'
    );
    expect(validateBaseUrl('https://proxy.example.com/')).toBe(
      'https://proxy.example.com'
    );
    expect(validateBaseUrl('http://localhost:11434/v1/')).toBe(
      'http://localhost:11434/v1'
    );
    expect(validateBaseUrl('http://localhost:11434/v1/chat/completions/')).toBe(
      'http://localhost:11434/v1'
    );
    expect(validateBaseUrl('http://127.0.0.1:11434/v1///')).toBe(
      'http://127.0.0.1:11434/v1'
    );
    expect(validateBaseUrl('http://[::1]:11434/v1/')).toBe(
      'http://[::1]:11434/v1'
    );
  });
});

describe('AIService (OpenAI Compatible)', () => {
  const remoteConfig: AIConfig = {
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test-token',
    model: 'deepseek-chat',
  };

  const localConfig: AIConfig = {
    baseUrl: 'http://localhost:11434/v1',
    apiKey: '',
    model: 'custom-local-llm',
  };

  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it('远程 HTTPS 缺少 API Key 时抛出 AIServiceError(MISSING_API_KEY)', async () => {
    const service = new AIService({ ...remoteConfig, apiKey: '   ' });
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      name: 'AIServiceError',
      code: 'MISSING_API_KEY',
    });

    const emptyKeyService = new AIService({ ...remoteConfig, apiKey: '' });
    await expect(emptyKeyService.generateExplanation('p', 'c')).rejects.toMatchObject({
      name: 'AIServiceError',
      code: 'MISSING_API_KEY',
    });
  });

  it('模型名称为空时抛出 AIServiceError(INVALID_MODEL)', async () => {
    const service = new AIService({ ...remoteConfig, model: '   ' });
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      name: 'AIServiceError',
      code: 'INVALID_MODEL',
    });
  });

  it('Base URL 非法时抛出 AIServiceError(INVALID_BASE_URL)', async () => {
    const service = new AIService({ ...remoteConfig, baseUrl: 'http://remote.example.com/v1' });
    await expect(service.generateExplanation('p', 'c')).rejects.toMatchObject({
      name: 'AIServiceError',
      code: 'INVALID_BASE_URL',
    });
  });

  it('本机地址空 Key 与纯空白 Key 免校验且不发送 Authorization 头', async () => {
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
        ...localConfig,
        apiKey,
        baseUrl: 'http://localhost:11434/v1/chat/completions/',
      });
      const text = await service.generateExplanation('hi', 'ctx');
      expect(text).toBe('local ok');

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('http://localhost:11434/v1/chat/completions');
      expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
      expect(init.headers).not.toHaveProperty('Authorization');
    }
  });

  it('本机地址填写了非空 Key 时应附带 Authorization Bearer 头', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'local auth ok' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock;

    const service = new AIService({ ...localConfig, apiKey: 'local-secret' });
    const text = await service.generateExplanation('hi', 'ctx');
    expect(text).toBe('local auth ok');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer local-secret');
  });

  it('自动规范化末尾斜杠与 /chat/completions 并发送标准 OpenAI 请求', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'hello' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })
    );
    globalThis.fetch = fetchMock;

    const service = new AIService({
      ...remoteConfig,
      baseUrl: 'https://api.example.com/v1/chat/completions///',
      model: 'qwen-plus',
    });
    const text = await service.generateExplanation('解释 DDL', 'CREATE TABLE users (id INT);', {
      systemInstruction: '你是 SQL 专家',
    });

    expect(text).toBe('hello');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      Authorization: 'Bearer sk-test-token',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init.body)).toEqual({
      model: 'qwen-plus',
      messages: [
        { role: 'system', content: '你是 SQL 专家' },
        { role: 'user', content: '上下文数据:\nCREATE TABLE users (id INT);\n\n用户问题:\n解释 DDL' },
      ],
      stream: false,
    });
  });

  it('非 2xx 响应抛出 HTTP_ERROR 并截断超长错误体至 300 字符', async () => {
    const longBody = 'E'.repeat(500);
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(longBody, {
        status: 401,
        statusText: 'Unauthorized',
      })
    );

    const service = new AIService(remoteConfig);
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

  it('拒绝非 JSON content-type 与损坏 JSON', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response('<html>502 Bad Gateway</html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    );
    const service = new AIService(remoteConfig);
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

  it('响应体包含 data.error 或缺少 content 时抛出结构化错误', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'quota exceeded' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const service = new AIService(remoteConfig);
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
    const service = new AIService(remoteConfig);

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

  it('请求超过 timeoutMs 时抛出 AIServiceError(TIMEOUT)', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    });

    const service = new AIService(remoteConfig);
    const pending = service.generateExplanation('p', 'c', { timeoutMs: 250 });
    const assertion = expect(pending).rejects.toMatchObject({
      code: 'TIMEOUT',
      message: expect.stringContaining('250ms'),
    });

    await vi.advanceTimersByTimeAsync(250);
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

    it('正确处理跨 chunk 拆行、UTF-8 多字节、CRLF、注释行与 [DONE]', async () => {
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
      const service = new AIService({
        ...remoteConfig,
        baseUrl: 'https://api.example.com/v1/chat/completions/',
      });
      const result = await service.generateExplanationStream('解释', 'ctx', {
        onChunk: delta => deltas.push(delta),
      });

      expect(fetchMock.mock.calls[0][0]).toBe('https://api.example.com/v1/chat/completions');
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).stream).toBe(true);
      expect(deltas.join('')).toBe('InnoDB 聚簇索引');
      expect(result).toBe('InnoDB 聚簇索引');
    });

    it('SSE 遇到 data.error 或 HTTP 错误应抛出结构化错误', async () => {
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

      const service = new AIService(remoteConfig);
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

    it('流式请求收到普通 application/json 响应时兼容降级并回调 onChunk', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: 'fallback json text' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const deltas: string[] = [];
      const service = new AIService(remoteConfig);
      const result = await service.generateExplanationStream('p', 'c', {
        onChunk: delta => deltas.push(delta),
      });

      expect(deltas).toEqual(['fallback json text']);
      expect(result).toBe('fallback json text');
    });

    it('SSE 支持外部 Abort 取消进行中的流与 timeoutMs 超时', async () => {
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
      const service = new AIService(remoteConfig);
      const pending = service.generateExplanationStream('p', 'c', {
        signal: controller.signal,
        onChunk: delta => {
          deltas.push(delta);
          controller.abort();
        },
      });

      await expect(pending).rejects.toMatchObject({ code: 'ABORTED' });
      expect(deltas).toEqual(['part1']);

      vi.useFakeTimers();
      globalThis.fetch = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted.', 'AbortError'));
          });
        });
      });

      const timedPending = service.generateExplanationStream('p', 'c', {
        timeoutMs: 180,
        onChunk: () => {},
      });
      const assertion = expect(timedPending).rejects.toMatchObject({ code: 'TIMEOUT' });
      await vi.advanceTimersByTimeAsync(180);
      await assertion;
    });
  });
});
