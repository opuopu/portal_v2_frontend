import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DateRangeFilter, rangeLabel } from '../src/components/work/project-date-filters';

afterEach(cleanup);

function Harness({ initial = ['', ''], spy }: { initial?: [string, string]; spy?: (f: string, t: string) => void }) {
  const [r, setR] = useState(initial);
  return (
    <DateRangeFilter
      from={r[0]}
      to={r[1]}
      onChange={(f, t) => {
        setR([f, t]);
        spy?.(f, t);
      }}
    />
  );
}

describe('DateRangeFilter', () => {
  it('formats the label', () => {
    expect(rangeLabel('', '')).toBe('Any date');
    expect(rangeLabel('2026-12-01', '2026-12-31')).toBe('1 Dec – 31 Dec 2026');
  });

  it('opens and closes with the trigger, Escape and an outside click', () => {
    render(<Harness />);
    const t = screen.getByRole('button', { name: 'Date range' });
    expect(t.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByTestId('range-label').textContent).toBe('Any date');
    fireEvent.click(t);
    expect(t.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('dialog')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(t);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('picks a range from the calendar as YYYY-MM-DD', () => {
    const spy = vi.fn();
    render(<Harness initial={['2026-12-01', '']} spy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Date range' }));
    fireEvent.click(screen.getByRole('button', { name: /December 10th, 2026/ }));
    const [f, t] = spy.mock.calls.at(-1)!;
    expect(f <= t || t === '').toBe(true);
    expect(`${f}${t}`).toMatch(/2026-12-(01|10)/);
  });

  it('presets set the range and Clear empties it', () => {
    const spy = vi.fn();
    render(<Harness spy={spy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Date range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    const [f, t] = spy.mock.calls.at(-1)!;
    expect(f).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(t).toBe(f);
    expect(screen.getByTestId('range-label').textContent).not.toBe('Any date');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(spy.mock.calls.at(-1)).toEqual(['', '']);
    expect(screen.getByTestId('range-label').textContent).toBe('Any date');
  });
});
