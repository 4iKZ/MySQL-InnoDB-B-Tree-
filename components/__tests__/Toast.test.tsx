// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Toast, { type ToastItem } from '../Toast';

afterEach(() => {
  cleanup();
});

describe('Toast', () => {
  it('当列表为空时保留常驻 live region 容器且无提示项', () => {
    const { container } = render(<Toast toasts={[]} onDismiss={vi.fn()} />);
    expect(container.firstChild).toBeInTheDocument();
    expect(screen.queryAllByRole('status')).toHaveLength(0);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('渲染 info 与 error 样式及无障碍角色并响应关闭操作', () => {
    const onDismiss = vi.fn();
    const items: ToastItem[] = [
      { id: 'info-1', message: '已保存配置', variant: 'info' },
      { id: 'err-1', message: 'ID 必须唯一。', variant: 'error' },
    ];

    render(<Toast toasts={items} onDismiss={onDismiss} />);

    const infoToast = screen.getByRole('status');
    const errorToast = screen.getByRole('alert');
    expect(infoToast).toHaveTextContent('已保存配置');
    expect(infoToast).toHaveClass('bg-slate-50', 'text-slate-800');
    expect(errorToast).toHaveTextContent('ID 必须唯一。');
    expect(errorToast).toHaveClass('bg-red-50', 'text-red-800');

    const closeButtons = screen.getAllByRole('button', { name: '关闭提示' });
    fireEvent.click(closeButtons[1]);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledWith('err-1');
  });
});
