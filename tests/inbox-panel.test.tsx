import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const s = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: s.push, replace: vi.fn() }) }));

import { clampWidth, InboxPanel, PANEL_DEFAULT, PANEL_MAX, PANEL_MIN, PanelToggle, useInboxPanel } from '../src/components/flow/order/inbox-panel';
import type { OrderPage } from '../src/lib/flow/types';

// T-404: the order panel beside the chat in Messages: one icon opens and closes it, the edge resizes it, the
// thread's orders are a dropdown.

const order = {
  orderId: 'o1',
  projectId: 'p1',
  orderNumber: 'ORD-1',
  client: 'Brightlane',
  siblings: [{ orderId: 'o2', orderNumber: 'ORD-2', label: 'ORD-2', status: 'inProgress' }],
} as unknown as OrderPage;

function Harness({ o = order }: { o?: OrderPage }) {
  const panel = useInboxPanel();
  return (
    <>
      <PanelToggle panel={panel} />
      <InboxPanel panel={panel} order={o}>
        <p>Tracker here</p>
      </InboxPanel>
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  s.push.mockReset();
});
afterEach(cleanup);

describe('Messages order panel (T-404)', () => {
  it('opens by default at the narrow width, and the icon hides and shows it, remembered', () => {
    render(<Harness />);
    expect(screen.getByText('Tracker here')).toBeTruthy();
    expect((document.querySelector('[data-inbox-panel]') as HTMLElement).style.width).toBe(`${PANEL_DEFAULT}px`);
    fireEvent.click(screen.getByRole('button', { name: 'Hide order panel' }));
    expect(screen.queryByText('Tracker here')).toBeNull();
    expect(localStorage.getItem('inbox-panel-open')).toBe('0');
    cleanup();
    render(<Harness />);
    expect(screen.queryByText('Tracker here')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show order panel' }));
    expect(screen.getByText('Tracker here')).toBeTruthy();
  });

  it('resizes from the keyboard within the limits', () => {
    render(<Harness />);
    const edge = screen.getByRole('separator', { name: 'Resize order panel' });
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    expect(localStorage.getItem('inbox-panel-width')).toBe(String(PANEL_DEFAULT + 20));
    expect(clampWidth(10)).toBe(PANEL_MIN);
    expect(clampWidth(5000)).toBe(PANEL_MAX);
  });

  it('switches orders from a dropdown, and shows none for a one-order thread', () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Order'), { target: { value: 'o2' } });
    expect(s.push).toHaveBeenCalledWith(expect.stringContaining('order=o2'));
    cleanup();
    render(<Harness o={{ ...order, siblings: [] } as unknown as OrderPage} />);
    expect(screen.queryByLabelText('Order')).toBeNull();
  });
  it('lists each order once when siblings hold the order itself, as the API sends them', () => {
    const self = { orderId: 'o1', orderNumber: 'ORD-1', label: 'ORD-1', status: 'inProgress' };
    render(<Harness o={{ ...order, siblings: [self, ...order.siblings] } as unknown as OrderPage} />);
    expect(Array.from((screen.getByLabelText('Order') as HTMLSelectElement).options).map((o) => o.value)).toEqual(['o1', 'o2']);
    cleanup();
    render(<Harness o={{ ...order, siblings: [self] } as unknown as OrderPage} />);
    expect(screen.queryByLabelText('Order')).toBeNull();
  });
});
