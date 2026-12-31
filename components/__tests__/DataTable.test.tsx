// @vitest-environment happy-dom
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import DataTable from '../DataTable';
import { TableRow } from '../../types';

afterEach(() => {
  cleanup();
});

const INITIAL_ROWS: TableRow[] = [
  { id: 10, name: 'Bob', age: 30 },
  { id: 5, name: 'Alice', age: 25 },
];

const fillAndSubmit = (id: string, name: string, age: string) => {
  const idInput = screen.getByLabelText('ID') as HTMLInputElement;
  const nameInput = screen.getByLabelText('Name') as HTMLInputElement;
  const ageInput = screen.getByLabelText('Age') as HTMLInputElement;

  fireEvent.change(idInput, { target: { value: id } });
  fireEvent.change(nameInput, { target: { value: name } });
  fireEvent.change(ageInput, { target: { value: age } });

  const form = idInput.closest('form');
  if (!form) {
    throw new Error('Form not found');
  }
  fireEvent.submit(form);

  return { idInput, nameInput, ageInput };
};

describe('DataTable', () => {
  it('renders rows sorted by ascending ID', () => {
    render(<DataTable data={INITIAL_ROWS} onAdd={vi.fn(() => true)} onDelete={vi.fn()} />);
    const cells = screen.getAllByRole('row').slice(1);
    expect(cells[0]).toHaveTextContent('5');
    expect(cells[1]).toHaveTextContent('10');
  });

  it('keeps form values and shows inline error when onAdd rejects duplicate ID', () => {
    const onAdd = vi.fn(() => false);
    render(<DataTable data={INITIAL_ROWS} onAdd={onAdd} onDelete={vi.fn()} />);

    const { idInput, nameInput, ageInput } = fillAndSubmit('5', 'Duplicate', '28');

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith({ id: 5, name: 'Duplicate', age: 28 });
    expect(idInput.value).toBe('5');
    expect(nameInput.value).toBe('Duplicate');
    expect(ageInput.value).toBe('28');
    expect(screen.getByRole('alert')).toHaveTextContent('ID 必须唯一');
  });

  it('rejects decimal ID without truncating', () => {
    const onAdd = vi.fn(() => true);
    render(<DataTable data={INITIAL_ROWS} onAdd={onAdd} onDelete={vi.fn()} />);

    const { idInput } = fillAndSubmit('10.9', 'Carol', '22');

    expect(onAdd).not.toHaveBeenCalled();
    expect(idInput.value).toBe('10.9');
    expect(screen.getByRole('alert')).toHaveTextContent('安全整数');
  });

  it('rejects scientific notation ID without truncating', () => {
    const onAdd = vi.fn(() => true);
    render(<DataTable data={INITIAL_ROWS} onAdd={onAdd} onDelete={vi.fn()} />);

    const { idInput } = fillAndSubmit('1e5', 'Carol', '22');

    expect(onAdd).not.toHaveBeenCalled();
    expect(idInput.value).toBe('1e5');
    expect(screen.getByRole('alert')).toHaveTextContent('安全整数');
  });

  it('rejects unsafe integer ID exceeding Number.MAX_SAFE_INTEGER', () => {
    const onAdd = vi.fn(() => true);
    render(<DataTable data={INITIAL_ROWS} onAdd={onAdd} onDelete={vi.fn()} />);

    fillAndSubmit('9007199254740992', 'Carol', '22');

    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('安全整数');
  });

  it('rejects whitespace-only name', () => {
    const onAdd = vi.fn(() => true);
    render(<DataTable data={INITIAL_ROWS} onAdd={onAdd} onDelete={vi.fn()} />);

    const { nameInput } = fillAndSubmit('20', '   ', '25');

    expect(onAdd).not.toHaveBeenCalled();
    expect(nameInput.value).toBe('   ');
    expect(screen.getByRole('alert')).toHaveTextContent('Name 不能为空');
  });

  it('rejects out-of-range and decimal ages', () => {
    const onAdd = vi.fn(() => true);
    render(<DataTable data={INITIAL_ROWS} onAdd={onAdd} onDelete={vi.fn()} />);

    fillAndSubmit('20', 'Carol', '-1');
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('0 到 150');

    fillAndSubmit('20', 'Carol', '151');
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('0 到 150');

    fillAndSubmit('20', 'Carol', '20.5');
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('0 到 150');
  });

  it('trims valid name, calls onAdd, and clears form inputs on success', () => {
    const onAdd = vi.fn(() => true);
    render(<DataTable data={INITIAL_ROWS} onAdd={onAdd} onDelete={vi.fn()} />);

    const { idInput, nameInput, ageInput } = fillAndSubmit('20', '  Dave  ', '33');

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith({ id: 20, name: 'Dave', age: 33 });
    expect(idInput.value).toBe('');
    expect(nameInput.value).toBe('');
    expect(ageInput.value).toBe('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
