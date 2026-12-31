// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import SettingsModal from '../SettingsModal';
import { AIProvider, DEFAULT_AI_CONFIG, type AIConfig } from '../../types';

describe('SettingsModal', () => {
  afterEach(() => {
    cleanup();
  });

  it('重新打开弹窗时应同步外部 config（模拟刷新恢复 localStorage）', () => {
    const onClose = vi.fn();
    const onSave = vi.fn();
    const savedGemini: AIConfig = {
      provider: AIProvider.GEMINI,
      apiKey: 'saved-gemini-key',
      baseUrl: 'https://proxy.example.com',
      model: 'gemini-2.5-flash',
    };

    const { rerender } = render(
      <SettingsModal
        isOpen={false}
        onClose={onClose}
        config={DEFAULT_AI_CONFIG[AIProvider.GEMINI]}
        onSave={onSave}
      />
    );

    rerender(
      <SettingsModal
        isOpen={true}
        onClose={onClose}
        config={savedGemini}
        onSave={onSave}
      />
    );

    expect(screen.getByLabelText(/API Key/i)).toHaveValue('saved-gemini-key');
    expect(screen.getByLabelText('Base URL')).toHaveValue('https://proxy.example.com');
    expect(screen.getByLabelText('模型名称')).toHaveValue('gemini-2.5-flash');
    expect(screen.getByText(/可选：自定义代理地址，留空使用官方 API/)).toBeInTheDocument();
  });

  it('修改草稿后取消关闭，再次打开不应残留脏状态', () => {
    const onClose = vi.fn();
    const onSave = vi.fn();
    const savedGemini: AIConfig = {
      provider: AIProvider.GEMINI,
      apiKey: 'original-key',
      baseUrl: '',
      model: 'gemini-2.5-flash',
    };

    const { rerender } = render(
      <SettingsModal isOpen={true} onClose={onClose} config={savedGemini} onSave={onSave} />
    );

    fireEvent.change(screen.getByLabelText(/API Key/i), { target: { value: 'dirty-draft-key' } });
    fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: 'dirty-model' } });
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <SettingsModal isOpen={false} onClose={onClose} config={savedGemini} onSave={onSave} />
    );
    rerender(
      <SettingsModal isOpen={true} onClose={onClose} config={savedGemini} onSave={onSave} />
    );

    expect(screen.getByLabelText(/API Key/i)).toHaveValue('original-key');
    expect(screen.getByLabelText('模型名称')).toHaveValue('gemini-2.5-flash');
  });

  it('切换服务商时应隔离 API Key，切换至 Ollama 不泄露密钥且不覆盖默认配置', () => {
    const onClose = vi.fn();
    const onSave = vi.fn();
    const geminiConfig: AIConfig = {
      provider: AIProvider.GEMINI,
      apiKey: 'secret-gemini-key',
      baseUrl: '',
      model: 'gemini-2.5-flash',
    };

    render(<SettingsModal isOpen={true} onClose={onClose} config={geminiConfig} onSave={onSave} />);

    // 切到 SiliconFlow：不应携带 Gemini Key
    fireEvent.change(screen.getByLabelText('AI 模型服务商'), {
      target: { value: AIProvider.SILICONFLOW },
    });
    expect(screen.getByLabelText(/API Key/i)).toHaveValue('');

    // 输入 SiliconFlow Key 后切到 Ollama：隐藏 Key 输入框且保存时使用 Ollama 默认配置
    fireEvent.change(screen.getByLabelText(/API Key/i), {
      target: { value: 'sk-siliconflow-only' },
    });
    fireEvent.change(screen.getByLabelText('AI 模型服务商'), {
      target: { value: AIProvider.OLLAMA },
    });
    expect(screen.queryByLabelText(/API Key/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));
    expect(onSave).toHaveBeenCalledWith({
      provider: AIProvider.OLLAMA,
      apiKey: 'ollama',
      baseUrl: 'http://localhost:11434/v1',
      model: 'llama3',
    });

    // 切回 Gemini 应恢复其原有草稿 Key，而非 SiliconFlow Key
    fireEvent.change(screen.getByLabelText('AI 模型服务商'), {
      target: { value: AIProvider.GEMINI },
    });
    expect(screen.getByLabelText(/API Key/i)).toHaveValue('secret-gemini-key');
  });

  it('从空 Gemini Key 切到 Ollama 时不应以空字符串覆盖 Ollama 默认配置', () => {
    const onSave = vi.fn();
    render(
      <SettingsModal
        isOpen={true}
        onClose={vi.fn()}
        config={DEFAULT_AI_CONFIG[AIProvider.GEMINI]}
        onSave={onSave}
      />
    );

    fireEvent.change(screen.getByLabelText('AI 模型服务商'), {
      target: { value: AIProvider.OLLAMA },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));

    expect(onSave).toHaveBeenCalledWith(DEFAULT_AI_CONFIG[AIProvider.OLLAMA]);
  });

  it('保存时应校验模型非空与 Base URL 合法性并归一化尾部斜杠', () => {
    const onSave = vi.fn();
    render(
      <SettingsModal
        isOpen={true}
        onClose={vi.fn()}
        config={{
          provider: AIProvider.GEMINI,
          apiKey: 'k',
          baseUrl: '',
          model: 'gemini-2.5-flash',
        }}
        onSave={onSave}
      />
    );

    // 模型为空应阻止保存
    fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('模型名称不能为空');
    expect(onSave).not.toHaveBeenCalled();

    // 非本机 HTTP Base URL 应阻止保存
    fireEvent.change(screen.getByLabelText('模型名称'), { target: { value: 'gemini-2.5-flash' } });
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'http://evil.com/v1' } });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('HTTPS');
    expect(onSave).not.toHaveBeenCalled();

    // 合法代理地址尾部斜杠归一化
    fireEvent.change(screen.getByLabelText('Base URL'), {
      target: { value: 'https://proxy.example.com/api///' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保存并在本地缓存/ }));
    expect(onSave).toHaveBeenCalledWith({
      provider: AIProvider.GEMINI,
      apiKey: 'k',
      baseUrl: 'https://proxy.example.com/api',
      model: 'gemini-2.5-flash',
    });
  });
});
