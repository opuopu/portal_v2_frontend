import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0078: the thread bot. A round button opens a small chat; quick questions ask in one tap; a draft can be copied
// or put in the reply box, never sent by the bot. Hidden for Viewers and while AI is off.

const request = vi.fn();
vi.mock('../src/lib/ai/ai-ui', () => ({ AI_UI_ON: true }));
vi.mock('../src/lib/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
  api: { request: (...a: unknown[]) => request(...a) },
}));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1', name: 'Rafi Khan', employeeId: '1' } }) }));

import { ThreadBot, quickQuestions } from '../src/components/ai/thread-bot';

const on = { available: true, reason: null, message: null };
const off = { available: false, reason: 'OFF', message: 'off' };
const capped = { available: false, reason: 'CAPPED', message: 'paused' };
const result = (over = {}) => ({
  id: 'r1',
  feature: 'threadBot',
  projectId: 'p1',
  status: 'OK',
  label: 'AI draft',
  message: null,
  text: 'Hello Sales, the header is done.',
  ...over,
});
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

const routes = (map: Record<string, unknown>) =>
  request.mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (path === '/auth/me/access') return { systemRole: 'USER', menu: [], toolPermissions: [], features: { clientUpdates: true, ai: true } };
    const hit = map[`${opts?.method ?? 'GET'} ${path}`] ?? map[path];
    if (hit === undefined) throw new Error(`unrouted ${JSON.stringify(path)} ${JSON.stringify(opts)}`);
    return hit;
  });

beforeEach(() => {
  request.mockReset();
});
afterEach(cleanup);

describe('quickQuestions', () => {
  it('gives each side its own questions', () => {
    const ops = quickQuestions({ side: 'OPERATION', canWrite: true, clientUpdates: true, currentOrderId: 'o1', lead: true }).map((q) => q.label);
    expect(ops).toEqual([
      'Summarise this thread',
      "What's still open?",
      'Draft my next update',
      'Write a handover note',
      'Is the deadline at risk?',
      'Meeting recap',
      'Ready to deliver?',
      'Order summary',
    ]);
    const sales = quickQuestions({ side: 'SALES', canWrite: true, clientUpdates: true, currentOrderId: 'o1', lead: false }).map((q) => q.label);
    expect(sales).toContain('Draft a message to Ops');
    expect(sales).toContain('Draft a client update');
    expect(sales).toContain('Check delivery screenshot');
    expect(sales).not.toContain('Order summary');
    expect(sales[sales.indexOf('Draft a client update') + 1]).toBe('Calm a worried client');
    expect(ops).not.toContain('Calm a worried client');
    expect(quickQuestions({ side: 'SALES', canWrite: true, clientUpdates: false, lead: false }).map((q) => q.label)).not.toContain('Calm a worried client');
    const readOnly = quickQuestions({ side: 'SALES', canWrite: false, clientUpdates: false, currentOrderId: 'o1', lead: false }).map((q) => q.label);
    expect(readOnly).not.toContain('Draft a message to Ops');
    expect(readOnly).not.toContain('Check delivery screenshot');
  });
});

describe('ThreadBot', () => {
  it('is hidden for a Viewer and when AI is off', async () => {
    routes({ '/ai/status': on });
    expect(wrap(<ThreadBot projectId="p1" side={null} canWrite={false} projectKey={['k']} />).container.innerHTML).toBe('');
    cleanup();
    routes({ '/ai/status': off });
    const b = wrap(<ThreadBot projectId="p1" side="OPERATION" canWrite projectKey={['k']} />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ai/status'));
    expect(b.container.innerHTML).toBe('');
  });

  it('opens with a greeting, asks a quick question in one tap, and puts the draft in the reply box', async () => {
    routes({ '/ai/status': on, 'POST /ai/runs': { resultId: 'r1', status: 'PENDING', label: 'AI draft' }, '/ai/results/r1': result() });
    const use = vi.fn();
    wrap(<ThreadBot projectId="p1" side="OPERATION" canWrite projectKey={['k']} onUseDraft={use} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Portal Bot' }));
    expect(screen.getByText(/Hi Rafi!/)).toBeTruthy();
    expect(screen.getByText('Online')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Draft my next update' }));
    expect(await screen.findByText('Hello Sales, the header is done.')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/ai/runs', { method: 'POST', body: { feature: 'threadBot', projectId: 'p1', input: { task: 'NEXT_UPDATE', side: 'OPERATION' } } });
    fireEvent.click(screen.getByRole('button', { name: 'Use in reply' }));
    expect(use).toHaveBeenCalledWith('Hello Sales, the header is done.');
  });

  it('sends a typed question to Ask about this thread', async () => {
    routes({
      '/ai/status': on,
      'POST /ai/runs': { resultId: 'r1', status: 'PENDING', label: 'AI draft' },
      '/ai/results/r1': result({ feature: 'askThread', text: 'Blue.\nSources: none' }),
    });
    wrap(<ThreadBot projectId="p1" side="SALES" canWrite projectKey={['k']} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Portal Bot' }));
    fireEvent.change(screen.getByLabelText('Ask Portal Bot'), { target: { value: 'Which colour?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Blue.')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/ai/runs', { method: 'POST', body: { feature: 'askThread', projectId: 'p1', input: { question: 'Which colour?' } } });
  });

  it('says paused for today when capped', async () => {
    routes({ '/ai/status': capped });
    wrap(<ThreadBot projectId="p1" side="SALES" canWrite projectKey={['k']} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Portal Bot' }));
    expect(screen.getByText('AI is paused for today')).toBeTruthy();
  });

  const openBot = async (ui: React.ReactElement) => {
    wrap(ui);
    fireEvent.click(await screen.findByRole('button', { name: 'Open Portal Bot' }));
  };
  const posted = () => request.mock.calls.filter(([path]) => path === '/ai/runs').map(([, o]) => o.body);
  const draftRoutes = (over = {}) =>
    routes({
      '/ai/status': on,
      'POST /ai/runs': { resultId: 'r1', status: 'PENDING', label: 'AI draft' },
      'POST /work/projects/p1/client-updated': {},
      '/ai/results/r1': result({
        feature: 'clientUpdate',
        text: 'Hi David, we will share a preview by [date?].',
        source: { label: 'Daily log', at: '2026-12-28T09:00:00Z' },
        ...over,
      }),
    });

  it('shows a calm draft as the message only, with icon buttons, the source and the marker note', async () => {
    draftRoutes();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const use = vi.fn();
    await openBot(<ThreadBot projectId="p1" side="SALES" canWrite projectKey={['k']} onUseDraft={use} />);
    expect(screen.getByText(/help calm a worried client/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Calm a worried client' }));
    for (const name of ['Copy', 'Use in reply', 'Make shorter', 'Write again', 'Mark client as updated'])
      expect((await screen.findByRole('button', { name })).textContent).toBe('');
    expect(posted()).toEqual([{ feature: 'clientUpdate', projectId: 'p1', input: { mode: 'calm' } }]);
    expect(screen.queryByText('AI draft')).toBeNull();
    expect(screen.getByText('Daily log · 28 Dec')).toBeTruthy();
    expect(screen.getAllByText('[date?]').map((e) => e.tagName)).toEqual(['MARK', 'MARK']);
    expect(screen.getByText(/= not in the project\. Fill it in before sending\./)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
    expect(writeText).toHaveBeenCalledWith('Hi David, we will share a preview by [date?].');
    fireEvent.click(screen.getByRole('button', { name: 'Mark client as updated' }));
    expect(await screen.findByRole('button', { name: 'Marked as client updated' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Use in reply' }));
    expect(use).toHaveBeenCalledWith('Hi David, we will share a preview by [date?].');
  });

  it('re-runs the same draft shorter or again', async () => {
    draftRoutes({ text: 'Hi David.', source: undefined });
    await openBot(<ThreadBot projectId="p1" side="SALES" canWrite projectKey={['k']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Draft a client update' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Make shorter' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Write again' })).toHaveLength(2));
    fireEvent.click(screen.getAllByRole('button', { name: 'Write again' })[0]);
    await waitFor(() => expect(posted()).toHaveLength(3));
    expect(posted()).toEqual([
      { feature: 'clientUpdate', projectId: 'p1' },
      { feature: 'clientUpdate', projectId: 'p1', input: { style: 'shorter' } },
      { feature: 'clientUpdate', projectId: 'p1' },
    ]);
    expect(screen.queryByText(/not in the project/)).toBeNull();
  });

  it('keeps the messages of an answer behind an "N messages" link', async () => {
    const a = '11111111-1111-1111-1111-111111111111';
    const b = '22222222-2222-2222-2222-222222222222';
    routes({ '/ai/status': on, 'POST /ai/runs': { resultId: 'r1', status: 'PENDING', label: 'AI draft' }, '/ai/results/r1': result({ text: `A little.\nSources: ${a} ${b}` }) });
    await openBot(<ThreadBot projectId="p1" side="SALES" canWrite projectKey={['k']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Is the deadline at risk?' }));
    expect(await screen.findByText('A little.')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Open message' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2 messages' }));
    expect(screen.getAllByRole('link', { name: 'Open message' })[0].getAttribute('href')).toBe(`/my-work?project=p1&item=${a}`);
  });
});
