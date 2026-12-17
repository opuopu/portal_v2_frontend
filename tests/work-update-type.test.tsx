import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: true, ai: true, dailyLog: true }), featuresOf: () => ({ clientUpdates: true, ai: true, dailyLog: true }) }));

import { ItemBubble } from '../src/components/work/work-history';
import { PostPanel } from '../src/components/work/work-composer';
import type { Item } from '../src/lib/work/v2';
import { activityLine } from '../src/lib/notifications/activity';

afterEach(cleanup);

const item = (extra: Partial<Item> = {}): Item => ({
  id: 'i1',
  kind: 'WORK_UPDATE',
  fromSide: 'OPERATION',
  body: 'Homepage is ready for review',
  readyToShare: false,
  status: 'NEW',
  statusChangedAt: null,
  openedByReceiver: true,
  createdAt: '2026-11-29T10:00:00.000Z',
  createdBy: { id: 'u-op', fullName: 'Rakib Hasan' },
  owner: null,
  attachments: [],
  mine: false,
  canSetStatus: false,
  canTakeOver: false,
  canCancel: false,
  ...extra,
});


// T-264 / ADR 0059: Update · Draft · Delivery.
const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };
const bubbleOf = (c: HTMLElement) => c.querySelector('[data-update-type]') as HTMLElement;

describe('work update type choice', () => {
  it('starts on Message; Operation also gets Draft and Delivery for QC', async () => {
    const onPost = vi.fn(async () => {});
    render(<PostPanel side="OPERATION" order="ORD-1" onClose={() => {}} onPost={onPost} />);
    const radio = (name: string) => screen.getByRole('radio', { name }) as HTMLButtonElement;
    expect(radio('Message').getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('radio', { name: 'Draft' })).not.toBeNull();
    expect(screen.queryByRole('radio', { name: 'Delivery' })).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Work update text'), { target: { value: 'Homepage v1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post update' }));
    await waitFor(() => expect(onPost).toHaveBeenCalledWith(expect.objectContaining({ kind: 'WORK_UPDATE', updateType: 'UPDATE' })));
  });

  it('sends UPDATE when nothing is chosen', async () => {
    const onPost = vi.fn(async () => {});
    render(<PostPanel side="OPERATION" order="ORD-1" onClose={() => {}} onPost={onPost} />);
    fireEvent.change(screen.getByLabelText('Work update text'), { target: { value: 'Progress today' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post update' }));
    await waitFor(() => expect(onPost).toHaveBeenCalledWith(expect.objectContaining({ updateType: 'UPDATE' })));
  });

  it('has no choice in Add client message', () => {
    render(<PostPanel side="SALES" order="ORD-1" onClose={() => {}} onPost={async () => {}} />);
    expect(screen.queryByRole('radiogroup', { name: 'Update type' })).toBeNull();
  });
});

describe('typed bubbles', () => {
  it('shows a Draft title and the amber tint', () => {
    const { container } = render(<ItemBubble item={item({ updateType: 'DRAFT' })} events={[]} mySide="SALES" first actions={actions} />);
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(bubbleOf(container).className).toContain('bg-bubble-draft');
  });

  it('shows a Delivery title and the green tint, even on my own bubble, keeping the copy icon and chip', () => {
    const { container } = render(<ItemBubble item={item({ updateType: 'DELIVERY', canSetStatus: true })} events={[]} mySide="SALES" first actions={actions} />);
    expect(screen.getByText('Delivery')).toBeTruthy();
    expect(bubbleOf(container).className).toContain('bg-bubble-delivery');
    expect(screen.getByRole('button', { name: 'Copy for client' })).toBeTruthy();
    cleanup();
    const mine = render(<ItemBubble item={item({ updateType: 'DELIVERY', mine: true })} events={[]} mySide="OPERATION" first actions={actions} />);
    expect(bubbleOf(mine.container).className).toContain('bg-bubble-delivery');
    expect(bubbleOf(mine.container).className).not.toContain('bg-bubble-out');
  });

  it('leaves Update and old items without a type as they were', () => {
    const { container } = render(<ItemBubble item={item()} events={[]} mySide="SALES" first actions={actions} />);
    expect(bubbleOf(container).dataset.updateType).toBe('UPDATE');
    expect(bubbleOf(container).className).toContain('bg-paper');
    expect(screen.queryByText('Draft')).toBeNull();
    expect(screen.queryByText('Delivery')).toBeNull();
  });
});

describe('notification activity line', () => {
  it('names a draft or delivery, and keeps the plain wording for an update', () => {
    const line = (updateType: string | null) => activityLine({ type: 'WORK_ITEM_NEW', payload: { actorName: 'Rakib', kind: 'WORK_UPDATE', updateType } } as never);
    expect(line('DRAFT').what).toBe('posted a draft');
    expect(line('DELIVERY').what).toBe('posted a delivery');
    expect(line('UPDATE').what).toBe('posted a work update');
    expect(line(null).what).toBe('posted a work update');
  });
});

describe('ADR 0059 point 8 · counts', () => {
  it('shows a plain grey count on every list tab', async () => {
    const { ListHeader } = await import('../src/components/work/work-list');
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ListHeader teamName="All projects" tab="OPEN" onTab={() => {}} openCount={203} tabCounts={{ OPEN: 203, WIP: 150, MAINTENANCE: 12, DELIVERED: 40 }} search="" onSearch={() => {}} onRefresh={() => {}} refreshing={false} />
      </QueryClientProvider>,
    );
    for (const [name, n] of [['Open', '203'], ['WIP', '150'], ['Maintenance', '12'], ['Delivered', '40']]) {
      const tab = screen.getByRole('tab', { name: new RegExp(name) });
      const count = Array.from(tab.querySelectorAll('span')).find((s) => s.textContent === n) as HTMLElement;
      expect(count).toBeTruthy();
      expect(count.className).not.toContain('bg-chip-danger-ink');
    }
  });

  it('draws the sidebar menu badge in the yellow "needs you" colour', async () => {
    const { NavItem } = await import('../src/components/shell/nav-item');
    const { ClipboardList } = await import('lucide-react');
    render(<NavItem href="/my-work" label="My Work" icon={ClipboardList} active={false} count={203} countLabel="203 open projects" />);
    const badge = screen.getByLabelText('203 open projects');
    expect(badge.className).toContain('bg-sun');
    expect(badge.textContent).toBe('99+');
  });
});
