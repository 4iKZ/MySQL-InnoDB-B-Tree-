// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AiTutorPanel, { type AiTutorPanelProps } from '../AiTutorPanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const createProps = (overrides: Partial<AiTutorPanelProps> = {}): AiTutorPanelProps => ({
  isOpen: true,
  onClose: vi.fn(),
  viewMode: 'clustered',
  aiResponse: '',
  isThinking: false,
  isStreaming: false,
  isConfigMissing: false,
  endpointLabel: 'OpenAI Compatible',
  modelLabel: 'custom-model',
  onAskAI: vi.fn(),
  onStop: vi.fn(),
  onOpenSettings: vi.fn(),
  ...overrides,
});

describe('AiTutorPanel', () => {
  it('renders markdown headings, bold text, lists, and code blocks as HTML tags', () => {
    const markdown = [
      '## 聚簇索引解析',
      '',
      '这是 **主键 ID** 的说明。',
      '',
      '- 第一点：叶子节点存放完整行',
      '- 第二点：双向链表支持范围扫描',
      '',
      '```sql',
      'SELECT * FROM users WHERE id = 5;',
      '```',
    ].join('\n');

    const { container } = render(<AiTutorPanel {...createProps({ aiResponse: markdown })} />);

    const prose = container.querySelector('.prose');
    expect(prose).toBeInTheDocument();

    const heading = prose!.querySelector('h2');
    expect(heading).toBeInTheDocument();
    expect(heading).toHaveTextContent('聚簇索引解析');

    const strong = prose!.querySelector('strong');
    expect(strong).toBeInTheDocument();
    expect(strong).toHaveTextContent('主键 ID');

    const items = prose!.querySelectorAll('li');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('叶子节点存放完整行');

    const code = prose!.querySelector('pre code');
    expect(code).toBeInTheDocument();
    expect(code).toHaveTextContent('SELECT * FROM users WHERE id = 5;');
  });

  it('does not render raw HTML or script tags (XSS protection)', () => {
    const unsafeMarkdown =
      '安全文本 <script>alert(1)</script> <img src="x" onerror="alert(2)" /> **加粗**';
    const { container } = render(
      <AiTutorPanel {...createProps({ aiResponse: unsafeMarkdown })} />
    );

    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('strong')).toHaveTextContent('加粗');
    expect(container.textContent).toContain('<script>alert(1)</script>');
  });

  it('supports copy button with clipboard API and feedback state', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    render(<AiTutorPanel {...createProps({ aiResponse: '复制这段 SQL 解析' })} />);

    fireEvent.click(screen.getByRole('button', { name: '一键复制' }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('复制这段 SQL 解析');
      expect(screen.getByRole('button', { name: '已复制' })).toBeInTheDocument();
    });
  });

  it('triggers onAskAI, onStop while streaming, and onOpenSettings when config missing', () => {
    const onAskAI = vi.fn();
    const onStop = vi.fn();
    const onOpenSettings = vi.fn();

    const { rerender } = render(
      <AiTutorPanel
        {...createProps({
          isConfigMissing: true,
          onAskAI,
          onStop,
          onOpenSettings,
        })}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '开始分析' }));
    expect(onAskAI).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '打开设置' }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);

    rerender(
      <AiTutorPanel
        {...createProps({
          aiResponse: '正在输出的内容',
          isThinking: true,
          isStreaming: true,
          onAskAI,
          onStop,
          onOpenSettings,
        })}
      />
    );

    expect(screen.getByTestId('streaming-cursor')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '停止生成' }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});
