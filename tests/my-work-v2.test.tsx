import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: (to: string) => window.history.replaceState(null, '', to) }) }));

vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: true, ai: true, dailyLog: true }), featuresOf: () => ({ clientUpdates: true, ai: true, dailyLog: true }) }));

import { ItemBubble } from '../src/components/work/work-history';
import { PostPanel } from '../src/components/work/work-composer';
import type { Item } from '../src/lib/work/v2';
vi.mock('../src/lib/auth/session', async (orig) => ({ ...(await orig<typeof import('../src/lib/auth/session')>()), useSession: () => ({ user: { id: 'me' } }) }));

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

describe('posting panel', () => {
  it('keeps Post disabled under 3 characters or 2 words without a file, and enables it at both', () => {
    render(<PostPanel side="OPERATION" order="ORD-1" onClose={() => {}} onPost={async () => {}} />);
    const post = screen.getByRole('button', { name: 'Post update' }) as HTMLButtonElement;
    expect(post.disabled).toBe(true);
    const box = screen.getByLabelText('Work update text');
    fireEvent.change(box, { target: { value: 'ab' } });
    expect(post.disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'abc' } });
    expect(post.disabled).toBe(true);
    fireEvent.change(box, { target: { value: 'a b' } });
    expect(post.disabled).toBe(false);
  });

  it('enables Post for a file alone', () => {
    render(<PostPanel side="OPERATION" order="ORD-1" initialFiles={[new File(['x'], 'a.png', { type: 'image/png' })]} onClose={() => {}} onPost={async () => {}} />);
    expect((screen.getByRole('button', { name: 'Post update' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

// T-333 / ADR 0070: the item status dropdown is gone; the turn buttons replace it.
describe('status under a bubble', () => {
  const actions = { onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() };

  it('shows no status control to either side', () => {
    const { rerender } = render(<ItemBubble item={item({ canSetStatus: true })} events={[]} mySide="SALES" first actions={actions} />);
    expect(screen.queryByRole('button', { name: /Change status/ })).toBeNull();
    rerender(<ItemBubble item={item({ mine: true })} events={[]} mySide="OPERATION" first actions={actions} />);
    expect(screen.queryByRole('button', { name: /Change status/ })).toBeNull();
  });
});

describe('copy for client', () => {
  it('asks to mark Done with copied set, through the bubble action', () => {
    const onStatus = vi.fn();
    render(<ItemBubble item={item({ canSetStatus: true })} events={[]} mySide="SALES" first actions={{ onStatus, onTakeOver: vi.fn(), onCancel: vi.fn() }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy for client' }));
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1' }), 'DONE', true);
  });
});

// The screen-level wiring: the copy writes the text to the clipboard and calls POST status with copied:true.
describe('copy for client in the project pane', () => {
  it('copies the text, then posts status DONE with copied:true', async () => {
    vi.resetModules();
    const request = vi.fn(async (path: string) => {
      if (path === '/work/projects/p1') return view;
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      return view;
    });
    vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) } }));
    const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
    const { ProjectPane } = await import('../src/components/work/work-project');
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const view = {
      project: { id: 'p1', orderNumber: 'ORD-1', clientName: 'Acme', profileName: 'P', status: 'WIP', dueAt: null, operationTeam: 'Ops', salesTeam: 'Sales' },
      mySide: 'SALES',
      readOnly: false,
      issueOpen: false,
      nextMeeting: null,
      lastEventId: '1',
      syncedAt: new Date().toISOString(),
      items: [item({ canSetStatus: true })],
      events: [],
    };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectPane projectId="p1" focusId={null} notify={vi.fn()} offline={false} onBack={() => {}} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Copy for client' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/items/i1/status', { method: 'POST', body: { status: 'DONE', copied: true } }));
    expect(writeText).toHaveBeenCalledWith('Homepage is ready for review');
  });
});
