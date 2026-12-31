import React, { useEffect, useId, useState } from 'react';
import { X, Settings as SettingsIcon, Save, ShieldCheck } from 'lucide-react';
import { AIConfig, AIProvider, DEFAULT_AI_CONFIG } from '../types';
import { AIServiceError, validateBaseUrl } from '../services/aiService';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AIConfig;
  onSave: (config: AIConfig) => void;
}

const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, config, onSave }) => {
  const [localConfig, setLocalConfig] = useState<AIConfig>(config);
  const titleId = useId();
  const [draftsByProvider, setDraftsByProvider] = useState<Partial<Record<AIProvider, AIConfig>>>({
    [config.provider]: config,
  });
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setLocalConfig(config);
      setDraftsByProvider({ [config.provider]: config });
      setValidationError(null);
    }
  }, [isOpen, config]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const updateLocalConfig = (next: AIConfig) => {
    setLocalConfig(next);
    setDraftsByProvider((prev) => ({
      ...prev,
      [next.provider]: next,
    }));
    setValidationError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSave();
  };

  const handleProviderChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newProvider = e.target.value as AIProvider;
    const savedDraft = draftsByProvider[newProvider];
    const nextConfig: AIConfig = savedDraft ? { ...savedDraft } : { ...DEFAULT_AI_CONFIG[newProvider] };

    setDraftsByProvider((prev) => ({
      ...prev,
      [localConfig.provider]: localConfig,
      [newProvider]: nextConfig,
    }));
    setLocalConfig(nextConfig);
    setValidationError(null);
  };

  const handleSave = () => {
    const model = localConfig.model.trim();
    if (!model) {
      setValidationError('模型名称不能为空。');
      return;
    }

    let normalizedBaseUrl = '';
    try {
      normalizedBaseUrl = validateBaseUrl(localConfig.baseUrl, localConfig.provider);
    } catch (error) {
      if (error instanceof AIServiceError) {
        setValidationError(error.message);
      } else {
        setValidationError('Base URL 校验失败，请检查输入。');
      }
      return;
    }

    onSave({
      ...localConfig,
      apiKey: localConfig.apiKey.trim(),
      baseUrl: normalizedBaseUrl,
      model,
    });
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={e => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white dark:bg-slate-900 border border-transparent dark:border-slate-700 rounded-xl shadow-2xl w-full max-w-md overflow-hidden animate-[fadeIn_0.2s_ease-out]"
      >
        <div className="flex justify-between items-center p-4 border-b border-gray-100 dark:border-slate-800 bg-gray-50 dark:bg-slate-800/70">
          <div className="flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            <h2 id={titleId} className="font-semibold text-gray-800 dark:text-slate-100">AI 设置 (Setup AI)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置弹窗"
            className="text-gray-400 hover:text-gray-600 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
        <div className="p-6 space-y-4">
          <div className="bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 p-3 rounded-lg text-xs flex items-start gap-2 border border-blue-100 dark:border-blue-900/60">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <p>
              <strong>安全提示：</strong> 您的 API Key 仅保存在您当前浏览器的 LocalStorage 中，直接用于请求 AI 服务，<strong>不会</strong>被发送到本项目及其开发者的服务器。
            </p>
          </div>

          {validationError && (
            <div role="alert" className="bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 p-3 rounded-lg text-xs border border-red-200 dark:border-red-800/60">
              {validationError}
            </div>
          )}

          {/* Provider Selection */}
          <div>
            <label htmlFor="ai-provider" className="block text-sm font-medium text-gray-700 dark:text-slate-200 mb-1">
              AI 模型服务商
            </label>
            <select
              id="ai-provider"
              value={localConfig.provider}
              onChange={handleProviderChange}
              className="w-full rounded-lg border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 border p-2 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
            >
              <option value={AIProvider.GEMINI}>Google Gemini (推荐)</option>
              <option value={AIProvider.SILICONFLOW}>硅基流动 (SiliconFlow)</option>
              <option value={AIProvider.OLLAMA}>Ollama (本地)</option>
            </select>
          </div>

          {/* API Key */}
          {localConfig.provider !== AIProvider.OLLAMA && (
            <div>
              <label htmlFor="ai-api-key" className="block text-sm font-medium text-gray-700 dark:text-slate-200 mb-1">
                API Key <span className="text-red-500">*</span>
              </label>
              <input
                id="ai-api-key"
                type="password"
                value={localConfig.apiKey}
                onChange={(e) => updateLocalConfig({ ...localConfig, apiKey: e.target.value })}
                placeholder={localConfig.provider === AIProvider.GEMINI ? '输入 Gemini API Key' : 'sk-...'}
                className="w-full rounded-lg border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 border p-2 text-sm focus:ring-2 focus:ring-indigo-500"
              />
              <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
                {localConfig.provider === AIProvider.GEMINI
                  ? '需要有效的 Gemini API Key。'
                  : '需要有效的 SiliconFlow API Token。'}
              </p>
            </div>
          )}

          {/* Base URL */}
          <div>
            <label htmlFor="ai-base-url" className="block text-sm font-medium text-gray-700 dark:text-slate-200 mb-1">
              Base URL
            </label>
            <input
              id="ai-base-url"
              type="text"
              value={localConfig.baseUrl}
              onChange={(e) => updateLocalConfig({ ...localConfig, baseUrl: e.target.value })}
              placeholder={
                localConfig.provider === AIProvider.GEMINI
                  ? 'https://your-proxy.example.com'
                  : DEFAULT_AI_CONFIG[localConfig.provider].baseUrl
              }
              className="w-full rounded-lg border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-700 dark:text-slate-100 placeholder:text-gray-400 dark:placeholder:text-slate-500 border p-2 text-sm focus:ring-2 focus:ring-indigo-500"
            />
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
              {localConfig.provider === AIProvider.GEMINI
                ? '可选：自定义代理地址，留空使用官方 API'
                : '必填：仅支持 HTTPS 地址，或本机 localhost / 127.0.0.1 / [::1] 的 HTTP 地址。'}
            </p>
          </div>

          {/* Model Name */}
          <div>
            <label htmlFor="ai-model" className="block text-sm font-medium text-gray-700 dark:text-slate-200 mb-1">
              模型名称
            </label>
            <input
              id="ai-model"
              type="text"
              value={localConfig.model}
              onChange={(e) => updateLocalConfig({ ...localConfig, model: e.target.value })}
              className="w-full rounded-lg border-gray-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-gray-900 dark:text-slate-100 border p-2 text-sm focus:ring-2 focus:ring-indigo-500"
            />
          </div>
        </div>

        <div className="p-4 bg-gray-50 dark:bg-slate-800/70 border-t border-gray-100 dark:border-slate-800 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-gray-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors text-sm font-medium"
          >
            取消
          </button>
          <button
            type="submit"
            className="flex items-center gap-2 px-4 py-2 bg-indigo-600 dark:bg-indigo-500 text-white rounded-lg hover:bg-indigo-700 dark:hover:bg-indigo-600 transition-colors text-sm font-medium shadow-sm"
          >
            <Save className="w-4 h-4" />
            保存并在本地缓存
          </button>
        </div>
        </form>
      </div>
    </div>
  );
};

export default SettingsModal;
