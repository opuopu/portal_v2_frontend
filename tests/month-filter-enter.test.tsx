import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Orders page month filter (select, address) and Enter sends in the order message box.

vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: true, ai: true, dailyLog: true }), featuresOf: () => ({ clientUpdates: true, ai: true, dailyLog: true }) }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn(async () => []), requestFull: vi.fn() } };
});
vi.mock('../src/lib/flow/api', () => ({
  useRestrictedWords: () => ({ data: { words: [] } }),
  useKamMonths: () => ({ data: [{ month: '2027-01', current: true }, { month: '2026-12', current: false }] }),
}));

import { OrderComposer } from '../src/components/flow/order/order-composer';
import { earlierMonth, monthLabel, MonthSelect } from '../src/components/flow/month-select';
import { ordersHref, parseOrdersAddress } from '../src/components/flow/admin/orders-address';

afterEach(cleanup);
const wrap = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>;

describe('month filter', () => {
  it('lists the months newest first; the current one is marked and chosen by default', () => {
    const onChange = vi.fn();
    render(<MonthSelect onChange={onChange} />);
    const select = screen.getByRole('combobox', { name: 'Month' }) as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(['January 2027 (current)', 'December 2026']);
    expect(select.value).toBe('2027-01');
    fireEvent.change(select, { target: { value: '2026-12' } });
    expect(onChange).toHaveBeenLastCalledWith('2026-12');
    fireEvent.change(select, { target: { value: '2027-01' } });
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it('keeps the month in the address', () => {
    expect(ordersHref({ tab: 'delivered', month: '2026-12' })).toBe('/orders?tab=delivered&month=2026-12');
    expect(parseOrdersAddress(new URLSearchParams('month=2026-12')).month).toBe('2026-12');
    expect(parseOrdersAddress(new URLSearchParams('month=december')).month).toBeUndefined();
    expect(parseOrdersAddress(new URLSearchParams('month=2026-12&tab=cancelled'))).toMatchObject({ month: '2026-12', tab: 'cancelled' });
  });

  it('names an earlier month only', () => {
    const months = [{ month: '2027-01', current: true }, { month: '2026-12', current: false }];
    expect(earlierMonth(months, '2026-12')?.month).toBe('2026-12');
    expect(earlierMonth(months, '2027-01')).toBeNull();
    expect(earlierMonth(months, undefined)).toBeNull();
    expect(monthLabel('2026-12')).toBe('December 2026');
  });
});

describe('Enter sends in the message box', () => {
  const show = (onSend: (i: unknown) => Promise<void>) =>
    render(wrap(<OrderComposer side="OPERATION" lead={false} orderId="ord-enter" client="Maria99" orderNumbers={[]} phrases={[]} busy={false} files={null} seed={null} onQuick={vi.fn()} onSend={onSend} onIssue={vi.fn()} loadPeople={async () => []} />));
  const box = () => screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;

  it('Enter sends; Shift+Enter does not', async () => {
    const onSend = vi.fn(async () => {});
    show(onSend);
    fireEvent.change(box(), { target: { value: 'Homepage banner is updated' } });
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ body: 'Homepage banner is updated' })));
  });
});
