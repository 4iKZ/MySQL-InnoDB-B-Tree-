// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import SettingsModal from '../SettingsModal';
import { DEFAULT_AI_CONFIG, type AIConfig } from '../../types';

describe('SettingsModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('不渲染任何供应商下拉框，仅包含 Base URL / API Key / 模型名称 3 个自由输入字段', () => {
    render(
      <SettingsModal
        isOpen={true}
        onClose={vi.fn()}
        config={DEFAULT_AI_CONFIG}
        onSave={vi.fn()}
      />
    );

    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByLabelText(/Base URL/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/API Key/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/模型名称/i)).toBeInTheDocument();
  });

  it('重新打开弹窗时应同步外部 config', () => {
    const savedConfig: AIConfig = {
      baseUrl: 'https://proxy.example.com/v1',
      apiKey: 'saved-remote-key',
      model: 'deepseek-chat',
    };

    const { rerender } = render(
      <SettingsModal
        isOpen={false}
        onClose={vi.fn()}
        config={DEFAULT_AI_CONFIG}
        onSave={vi.fn()}
      />
    );

    rerender(
      <SettingsModal
        isOpen={true}
        onClose={vi.fn()}
        config={savedConfig}
        onSave={vi.fn()}
      />
    );

    expect(screen.getByLabelText(/Base URL/i)).toHaveValue('https://proxy.example.com/v1');
    expect(screen.getByLabelText(/API Key/i)).toHaveValue('saved-remote-key');
    expect(screen.getByLabelText(/模型名称/i)).toHaveValue('deepseek-chat');
  });

  it('修改草稿后取消关闭，再次打开不应残留脏状态', () => {
    const onClose = vi.fn();
    const savedConfig: AIConfig = {
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'original-key',
      model: 'qwen-plus',
    };

    const { rerender } = render(
      <SettingsModal isOpen={true} onClose={onClose} config={savedConfig} onSave={vi.fn()} />
    );

    fireEvent.change(screen.getByLabelText(/Base URL/i), {
      target: { value: 'https://dirty.example.com/v1' },
    });
    fireEvent.change(screen.getByLabelText(/API Key/i), { target: { value: 'dirty-draft-key' } });
    fireEvent.change(screen.getByLabelText(/模型名称/i), { target: { value: 'dirty-model' } });
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <SettingsModal isOpen={false} onClose={onClose} config={savedConfig} onSave={vi.fn()} />
    );
    rerender(
      <SettingsModal isOpen={true} onClose={onClose} config={savedConfig} onSave={vi.fn()} />
    );

    expect(screen.getByLabelText(/Base URL/i)).toHaveValue('https://api.example.com/v1');
    expect(screen.getByLabelText(/API Key/i)).toHaveValue('original-key');
    expect(screen.getByLabelText(/模型名称/i)).toHaveValue('qwen-plus');
  });

  it('拦截空 Base URL、非本机 HTTP、远程缺 Key 及空模型名', () => {
    const onSave = vi.fn();
    render(
      <SettingsModal
        isOpen={true}
        onClose={vi.fn()}
        config={DEFAULT_AI_CONFIG}
        onSave={onSave}
      />
    );

    // 1. 空 Base URL
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Base URL 不能为空');
    expect(onSave).not.toHaveBeenCalled();

    // 2. 非本机 HTTP
    fireEvent.change(screen.getByLabelText(/Base URL/i), {
      target: { value: 'http://evil.example.com/v1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('HTTPS');
    expect(onSave).not.toHaveBeenCalled();

    // 3. 远程 HTTPS 缺 Key
    fireEvent.change(screen.getByLabelText(/Base URL/i), {
      target: { value: 'https://api.example.com/v1' },
    });
    fireEvent.change(screen.getByLabelText(/模型名称/i), { target: { value: 'deepseek-chat' } });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('API Key');
    expect(onSave).not.toHaveBeenCalled();

    // 4. 空模型名
    fireEvent.change(screen.getByLabelText(/API Key/i), { target: { value: 'sk-valid' } });
    fireEvent.change(screen.getByLabelText(/模型名称/i), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('模型名称不能为空');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('本机 HTTP 地址允许免 Key 保存，并动态切换 API Key 为可选', () => {
    const onSave = vi.fn();
    render(
      <SettingsModal
        isOpen={true}
        onClose={vi.fn()}
        config={DEFAULT_AI_CONFIG}
        onSave={onSave}
      />
    );

    fireEvent.change(screen.getByLabelText(/Base URL/i), {
      target: { value: 'http://localhost:11434/v1/chat/completions/' },
    });
    expect(screen.getByLabelText(/API Key（可选）/)).toBeInTheDocument();
    expect(screen.getByText(/本机服务可留空/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/模型名称/i), {
      target: { value: 'custom-local-llm' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));

    expect(onSave).toHaveBeenCalledWith({
      baseUrl: 'http://localhost:11434/v1',
      apiKey: '',
      model: 'custom-local-llm',
    });
  });

  it('规范化末尾 /chat/completions/ 并支持任意自定义模型名保存与 Escape 关闭', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <SettingsModal
        isOpen={true}
        onClose={onClose}
        config={DEFAULT_AI_CONFIG}
        onSave={onSave}
      />
    );

    fireEvent.change(screen.getByLabelText(/Base URL/i), {
      target: { value: 'https://llm-gateway.example.com/openai/v1/chat/completions///' },
    });
    fireEvent.change(screen.getByLabelText(/API Key/i), { target: { value: '  sk-any-key  ' } });
    fireEvent.change(screen.getByLabelText(/模型名称/i), { target: { value: '  qwen-plus  ' } });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));

    expect(onSave).toHaveBeenCalledWith({
      baseUrl: 'https://llm-gateway.example.com/openai/v1',
      apiKey: 'sk-any-key',
      model: 'qwen-plus',
    });

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
