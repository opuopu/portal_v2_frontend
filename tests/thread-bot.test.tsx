import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0078: the thread bot. A round button opens a small chat; quick questions ask in one tap; a draft can be copied
// or put in the reply box, never sent by the bot. Hidden for Viewers and while AI is off.

const request = vi.fn();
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
const result = (over = {}) => ({ id: 'r1', feature: 'threadBot', projectId: 'p1', status: 'OK', label: 'AI draft', message: null, text: 'Hello Sales, the header is done.', ...over });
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
    expect(ops).toEqual(['Summarise this thread', "What's still open?", 'Draft my next update', 'Write a handover note', 'Is the deadline at risk?', 'Meeting recap', 'Ready to deliver?', 'Order summary']);
    const sales = quickQuestions({ side: 'SALES', canWrite: true, clientUpdates: true, currentOrderId: 'o1', lead: false }).map((q) => q.label);
    expect(sales).toContain('Draft a message to Ops');
    expect(sales).toContain('Draft a client update');
    expect(sales).toContain('Check delivery screenshot');
    expect(sales).not.toContain('Order summary');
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
    routes({ '/ai/status': on, 'POST /ai/runs': { resultId: 'r1', status: 'PENDING', label: 'AI draft' }, '/ai/results/r1': result({ feature: 'askThread', text: 'Blue.\nSources: none' }) });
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
});

