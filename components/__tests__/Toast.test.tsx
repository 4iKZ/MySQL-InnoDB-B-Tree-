// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Toast, { type ToastItem } from '../Toast';

afterEach(() => {
  cleanup();
});

describe('Toast', () => {
  it('当列表为空时不渲染任何内容', () => {
    const { container } = render(<Toast toasts={[]} onDismiss={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('渲染 info 与 error 样式提示并响应关闭操作', () => {
    const onDismiss = vi.fn();
    const items: ToastItem[] = [
      { id: 'info-1', message: '已保存配置', variant: 'info' },
      { id: 'err-1', message: 'ID 必须唯一。', variant: 'error' },
    ];

    render(<Toast toasts={items} onDismiss={onDismiss} />);

    const statuses = screen.getAllByRole('status');
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toHaveTextContent('已保存配置');
    expect(statuses[0]).toHaveClass('bg-slate-50', 'text-slate-800');
    expect(statuses[1]).toHaveTextContent('ID 必须唯一。');
    expect(statuses[1]).toHaveClass('bg-red-50', 'text-red-800');

    const closeButtons = screen.getAllByRole('button', { name: '关闭提示' });
    fireEvent.click(closeButtons[1]);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('err-1');
  });
});
