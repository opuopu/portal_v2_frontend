import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0148: the profile log shows numbered pages of the last 60 days.

import { ProfileLog } from '../src/components/profiles/profile-log';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const row = (i: number) => ({ id: String(i), action: 'PROFILE_ADD', profileId: `p${i}`, name: `Shop profile ${i}`, fromName: null, toName: null, teamName: 'Alpha', fromTeamName: null, toTeamName: null, actorName: 'Nadia Rahman', createdAt: '2026-12-20T10:00:00Z' });
let paths: string[] = [];

beforeEach(() => {
  paths = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      paths.push(path);
      const page = Number(new URL(`http://x${path}`).searchParams.get('page') ?? 1);
      const rows = page === 1 ? Array.from({ length: 20 }, (_, i) => row(i + 1)) : Array.from({ length: 5 }, (_, i) => row(i + 21));
      return json(200, { success: true, data: rows, meta: { page, limit: 20, total: 25, totalPage: 2 } });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ProfileLog teamId="t1" /></QueryClientProvider>);

describe('Profile log', () => {
  it('shows the count and moves to page 2', async () => {
    show();
    expect(await screen.findByText('Shop profile 1')).toBeTruthy();
    expect(screen.getByText('1 to 20 of 25')).toBeTruthy();
    expect(paths[0]).toContain('page=1');
    expect(paths[0]).toContain('teamId=t1');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Shop profile 21')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('21 to 25 of 25')).toBeTruthy());
    expect(screen.queryByText('Shop profile 1')).toBeNull();
  });
});
