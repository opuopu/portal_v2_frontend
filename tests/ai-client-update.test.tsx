import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-311 (ADR 0063): the AI client update panel states: hidden, paused, writing, draft, shorter, copy, mark updated.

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

import { ClientUpdatePanel } from '../src/components/work/client-update-panel';
import { emitAiResult } from '../src/lib/ai/ai';

const draft = (over = {}) => ({
  id: 'r1', feature: 'clientUpdate', projectId: 'p1', status: 'OK', label: 'AI draft', message: null,
  text: 'The design is in progress.', sources: [{ kind: 'log', id: 'l1', label: 'Daily log · 6 Dec' }],
  flagged: { dates: 0, prices: 0 }, safeLine: false, ...over,
});
const route = (status: unknown, result: unknown) =>
  request.mockImplementation(async (path: string, opts?: { method?: string }) => {
    // T-337: both feature switches on, so the panel shows by the AI status alone.
    if (path === '/auth/me/access') return { systemRole: 'USER', menu: [], toolPermissions: [], features: { clientUpdates: true, ai: true } };
    if (path === '/ai/status') return status;
    if (path === '/ai/runs') return { resultId: 'r1', status: 'PENDING', label: 'AI draft' };
    if (path === '/ai/results/r1') return result;
    if (typeof path === 'string' && path.endsWith('/client-updated')) return { ok: true, opts };
    throw new Error(String(path));
  });
const on = { available: true, reason: null, message: null };
const mount = () => render(<QueryClientProvider client={new QueryClient()}><ClientUpdatePanel projectId="p1" /></QueryClientProvider>);

beforeEach(() => {
  request.mockReset();
});
afterEach(cleanup);

describe('ClientUpdatePanel', () => {
  it('is hidden when AI is off or not set up', async () => {
    route({ available: false, reason: 'OFF', message: 'AI is switched off.' }, null);
    const { container } = mount();
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ai/status'));
    expect(container.innerHTML).toBe('');
  });

  it('says AI is paused for today when capped', async () => {
    route({ available: false, reason: 'CAPPED', message: 'AI is paused for today.' }, null);
    mount();
    expect(await screen.findByText('AI is paused for today')).toBeTruthy();
    expect(screen.queryByText('Write client update')).toBeNull();
  });

  it('shows Writing then the AI draft with sources, and never sends it anywhere', async () => {
    route(on, { ...draft(), status: 'PENDING', text: null });
    mount();
    fireEvent.click(await screen.findByText('Write client update'));
    expect(await screen.findByText('Writing…')).toBeTruthy();
    route(on, draft());
    emitAiResult({ type: 'ai.result', resultId: 'r1' });
    expect(await screen.findByText('AI draft')).toBeTruthy();
    expect(screen.getByText('The design is in progress.')).toBeTruthy();
    expect(screen.getByText('Daily log · 6 Dec')).toBeTruthy();
    expect(request.mock.calls.some((c) => String(c[0]).includes('client-updated'))).toBe(false);
  });

  it('Shorter runs again from the draft and Copy copies the text', async () => {
    route(on, draft());
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    mount();
    fireEvent.click(await screen.findByText('Write client update'));
    fireEvent.click(await screen.findByText('Copy'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('The design is in progress.'));
    fireEvent.click(screen.getByText('Shorter'));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/ai/runs', { method: 'POST', body: { feature: 'clientUpdate', projectId: 'p1', input: { shorterOf: 'r1' } } }),
    );
  });

  it('Mark client updated posts to the project and confirms', async () => {
    route(on, draft());
    mount();
    fireEvent.click(await screen.findByText('Write client update'));
    fireEvent.click(await screen.findByText('Mark client updated'));
    expect(await screen.findByText('Marked as client updated.')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/work/projects/p1/client-updated', { method: 'POST' });
  });

  it('shows a plain line when the result failed', async () => {
    route(on, draft({ status: 'FAILED', text: null, message: 'AI could not write this. Try again.' }));
    mount();
    fireEvent.click(await screen.findByText('Write client update'));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('AI could not write this. Try again.')).toBeTruthy();
  });
});
