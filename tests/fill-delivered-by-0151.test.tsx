import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0151: Settings › KAM sheet, "Fill empty Delivered By from the portal", and the message when the portal can't write.

import { FillDeliveredBy } from '../src/components/sync/fill-delivered-by';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let calls: { path: string; method: string; body: unknown }[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      calls.push({ path, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return json(200, { success: true, data: { on: false } });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (fill: { on: boolean; problem: string | null } | undefined) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FillDeliveredBy status={{ registered: true, lastSyncAt: null, stale: false, fillDeliveredBy: fill }} />
    </QueryClientProvider>,
  );

describe('Fill empty Delivered By', () => {
  it('shows the switch on and saves a change', async () => {
    show({ on: true, problem: null });
    const box = screen.getByLabelText(/Fill empty Delivered By from the portal/) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(calls).toContainEqual({ path: '/sync/fill-delivered-by', method: 'PUT', body: { on: false } }));
  });

  it('says why the portal cannot write', () => {
    show({ on: true, problem: "The portal can't write to the sheet: share it as Editor with sta-portal@example.iam.gserviceaccount.com" });
    expect(screen.getByRole('alert').textContent).toContain('share it as Editor with sta-portal@');
  });

  it('is hidden from people who do not register the tab', () => {
    show(undefined);
    expect(screen.queryByLabelText(/Fill empty Delivered By/)).toBeNull();
  });
});
