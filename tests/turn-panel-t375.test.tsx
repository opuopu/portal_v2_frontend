import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: (to: string) => window.history.replaceState(null, '', to) }) }));

// T-375 / T-380: the answer panel above the reply bar.

vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/session', async (orig) => ({ ...(await orig<typeof import('../src/lib/auth/session')>()), useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('../src/lib/api', () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  return { ApiError, api: { request: vi.fn(), requestFull: vi.fn() } };
});

import { api } from '../src/lib/api';
import { TurnPanel } from '../src/components/work/ops-header';
import { ProjectPane } from '../src/components/work/work-project';
import type { ThreadTurn } from '../src/lib/work/sales-desk';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = (api as unknown as { requestFull: ReturnType<typeof vi.fn> }).requestFull;
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={client()}>{ui}</QueryClientProvider>);

beforeEach(() => {
  request.mockReset();
  requestFull.mockReset();
});
afterEach(cleanup);

const turn = (over: Partial<ThreadTurn> = {}): ThreadTurn => ({
  side: 'OPERATION',
  since: new Date().toISOString(),
  ageMinutes: 6,
  preview: 'Need the logo',
  latestItemId: 'i1',
  cleared: null,
  clientIssue: null,
  line: 'Waiting on Ops · 6m — Need the logo',
  canAct: true,
  marked: [],
  canClear: true,
  canSendToClient: false,
  canResolveIssue: false,
  reopenable: null,
  ...over,
});

const panel = (t: ThreadTurn, extra: { closing?: boolean; onClose?: () => void } = {}) =>
  wrap(<TurnPanel projectId="p1" turn={t} closing={extra.closing ?? false} onClose={extra.onClose ?? (() => {})} />);

describe('TurnPanel', () => {
  it('shows only when the caller can act, as a labelled section with the answers', () => {
    const { container, unmount } = panel(turn());
    const section = screen.getByRole('region', { name: 'Answer the latest message' });
    expect(within(section).getByRole('button', { name: 'Acknowledged' })).toBeTruthy();
    expect(within(section).getByRole('button', { name: 'Done' })).toBeTruthy();
    unmount();
    const none = panel(turn({ canAct: false }));
    expect(screen.queryByRole('region', { name: 'Answer the latest message' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Acknowledged' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close ticket' })).toBeNull();
    expect(none.container.querySelector('[data-turn-panel]')).toBeNull();
    expect(container).toBeTruthy();
  });

  it('has no turn words and no line about who waits (T-380)', () => {
    panel(turn());
    expect(screen.queryByText(/your turn/i)).toBeNull();
    expect(screen.queryByText(/is waiting for your answer/i)).toBeNull();
    expect(screen.getByRole('region', { name: 'Answer the latest message' })).toBeTruthy();
  });

  it('offers Close ticket only with canClear, and it calls onClose', () => {
    const onClose = vi.fn();
    const { unmount } = panel(turn({ canClear: true }), { onClose });
    fireEvent.click(screen.getByRole('button', { name: 'Close ticket' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    panel(turn({ canClear: false }));
    expect(screen.queryByRole('button', { name: 'Close ticket' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
  });

  it('disables Close ticket and says Closing while it is closing', () => {
    panel(turn(), { closing: true });
    const b = screen.getByRole('button', { name: 'Closing…' }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
  });

  it('does not offer an answer that is already marked on this message', () => {
    panel(turn({ marked: ['ACKNOWLEDGED'], canSendToClient: true }));
    expect(screen.queryByRole('button', { name: 'Acknowledged' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sent' })).toBeTruthy();
  });

  it('offers Sent to client only with canSendToClient and not again once marked', () => {
    const { unmount } = panel(turn({ canSendToClient: false }));
    expect(screen.queryByRole('button', { name: 'Sent' })).toBeNull();
    unmount();
    const second = panel(turn({ canSendToClient: true }));
    expect(screen.getByRole('button', { name: 'Sent' })).toBeTruthy();
    second.unmount();
    panel(turn({ canSendToClient: true, marked: ['SENT_TO_CLIENT'] }));
    expect(screen.queryByRole('button', { name: 'Sent' })).toBeNull();
  });

  it('posts the pressed answer to the turn route', async () => {
    request.mockResolvedValue({ turn: turn({ canAct: false }) });
    panel(turn());
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/turn', { method: 'POST', body: { action: 'DONE' } }));
  });

  it('ADR 0103: Sent to client asks for the proof first and sends it with the answer', async () => {
    const { uploadAttachment } = await import('../src/lib/update-sheet/files');
    (uploadAttachment as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('SENT_PROOF/me/k-sent.png');
    request.mockResolvedValue({ turn: turn({ canAct: false }) });
    panel(turn({ canSendToClient: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Sent' }));
    const dialog = screen.getByRole('group', { name: 'Proof of sending' });
    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(request).not.toHaveBeenCalled();
    // Over 3 MB is refused before anything is uploaded.
    const big = new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'big.png', { type: 'image/png' });
    fireEvent.change(within(dialog).getByLabelText('Proof that it was sent'), { target: { files: [big] } });
    // ADR 0113: the Google Drive popup in the layout says why; the picker keeps nothing.
    await new Promise((r) => setTimeout(r, 0));
    expect(save.disabled).toBe(true);
    const file = new File(['x'], 'sent.png', { type: 'image/png' });
    fireEvent.change(within(dialog).getByLabelText('Proof that it was sent'), { target: { files: [file] } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/work/projects/p1/turn', {
        method: 'POST',
        body: { action: 'SENT_TO_CLIENT', proof: { key: 'SENT_PROOF/me/k-sent.png', name: 'sent.png', contentType: 'image/png', size: 1 } },
      }),
    );
    expect(uploadAttachment).toHaveBeenCalledWith(file, 'SENT_PROOF');
  });
});

describe('a conversation with canAct (regression)', () => {
  it('renders the thread and the turn panel, naming the sender, without crashing', async () => {
    const head = { id: 'p1', orderNumber: 'ORD-1', clientName: 'Maria99', profileName: 'Logo', status: 'WIP', dueAt: null, operationTeam: 'Ops A', salesTeam: 'Sales A', name: 'Maria99 | Logo' };
    const view = {
      project: head,
      mySide: 'OPERATION',
      readOnly: false,
      issueOpen: false,
      nextMeeting: null,
      lastEventId: '5',
      syncedAt: new Date().toISOString(),
      items: [
        {
          id: 'i1', kind: 'WORK_UPDATE', fromSide: 'SALES', body: 'Need the logo files', readyToShare: false, status: 'NEW', statusChangedAt: null, openedByReceiver: true,
          createdAt: '2026-11-30T10:01:00.000Z', createdBy: { id: 'u2', fullName: 'Nadia Rahman' }, owner: null, attachments: [], mine: false, canSetStatus: false, canTakeOver: false, canCancel: false,
        },
      ],
      events: [],
    };
    const stage = { workStage: null, waitingOnUs: 1, waitingOnSales: 0, turn: turn({ canAct: true, canClear: true, canSendToClient: false }) };
    const answer = async (path: string) => {
      if (path.includes('/work-stage')) return stage;
      if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
      if (path === '/notifications/mutes') return { projectIds: [] };
      if (path === '/notifications/read-item') return { count: 0 };
      if (path.startsWith('/work/projects/p1')) return view;
      return [];
    };
    request.mockImplementation(answer);
    requestFull.mockImplementation(async (p: string) => ({ data: await answer(p), meta: { nextCursor: null } }));
    Element.prototype.scrollIntoView = () => {};
    wrap(<ProjectPane projectId="p1" focusId={null} notify={vi.fn()} offline={false} onBack={() => {}} />);
    expect(await screen.findByText('Need the logo files')).toBeTruthy();
    const section = await screen.findByRole('region', { name: 'Answer the latest message' });
    expect(within(section).getByRole('button', { name: 'Close ticket' })).toBeTruthy();
    // The answers are in the panel, not under the message.
    expect(screen.getAllByRole('button', { name: 'Acknowledged' })).toHaveLength(1);
  });
});
