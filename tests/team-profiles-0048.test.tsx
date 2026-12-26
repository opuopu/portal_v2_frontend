import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-224 / ADR 0048: My Team profiles - comma/new-line hint, add summary, inline rename, delete confirm, Move only for movers.

import { SalesProfiles } from '../src/components/team/team-profiles';
import { addSummary, logAction, splitProfileNames } from '../src/lib/profiles';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (data: unknown, meta?: unknown) => json(200, { success: true, data, meta });
const fail = (status: number, message: string) => json(status, { success: false, message, errorSources: [] });

type Call = { path: string; method: string; body: unknown };
let calls: Call[] = [];
let routes: (path: string, method: string, body: unknown) => Response | undefined;

const PROFILES = [{ id: 'p1', name: 'app cake fiverr', isActive: true, stationId: null }];

beforeEach(() => {
  calls = [];
  routes = () => undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+(\/api\/v1)?/, '');
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      const method = init?.method ?? 'GET';
      calls.push({ path, method, body });
      const custom = routes(path, method, body);
      if (custom) return custom;
      if (path.startsWith('/teams/t1/profiles') && method === 'GET') return ok(PROFILES);
      if (path.startsWith('/profiles/log')) return ok([], { limit: 20, nextCursor: null });
      return ok(null);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (canMove = false) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <SalesProfiles teamId="t1" teamName="Alpha" canMove={canMove} />
    </QueryClientProvider>,
  );

describe('helpers', () => {
  it('splits on commas and new lines only', () => {
    expect(splitProfileNames('app cake fiverr')).toEqual(['app cake fiverr']);
    expect(splitProfileNames('a, b\nc\r\n')).toEqual(['a', 'b', 'c']);
  });
  it('builds the summary and log words', () => {
    expect(addSummary({ added: [{ id: '1', name: 'a' }], alreadyHere: [], alreadyAssigned: [], linkedProjects: 3 })).toBe(
      'Added 1 · Already in this team 0 · In another team 0 · 3 projects linked',
    );
    const row = { id: '1', action: 'PROFILE_RENAME', profileId: 'p', name: 'b', fromName: 'a', toName: 'b', teamName: null, fromTeamName: null, toTeamName: null, actorName: 'X', createdAt: '' };
    expect(logAction(row)).toBe('renamed a → b');
    expect(logAction({ ...row, action: 'PROFILE_MOVE', fromTeamName: null, toTeamName: 'Alpha' })).toBe('moved Unassigned → Alpha');
  });
});

describe('add', () => {
  it('shows the hint and the result summary; another team gets Skip but no Move for a Lead', async () => {
    routes = (path, method) =>
      path === '/teams/t1/profiles' && method === 'POST'
        ? ok({ added: [{ id: 'n', name: 'new one' }], alreadyHere: [{ id: 'p1', name: 'app cake fiverr' }], alreadyAssigned: [{ id: 'x', name: 'far', teamName: 'Beta' }], linkedProjects: 0 })
        : undefined;
    show(false);
    expect(screen.getByText('Separate names with commas or new lines.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Add profiles'), { target: { value: 'new one\napp cake fiverr' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add profiles' }));
    expect(await screen.findByText('Added 1 · Already in this team 1 · In another team 1')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ names: 'new one\napp cake fiverr' });
    expect(screen.getByText('far')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move here' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByText('far')).toBeNull();
  });

  it('a mover sees Move here', async () => {
    routes = (path, method) =>
      path === '/teams/t1/profiles' && method === 'POST' ? ok({ added: [], alreadyHere: [], alreadyAssigned: [{ id: 'x', name: 'far', teamName: 'Beta' }], linkedProjects: 0 }) : undefined;
    show(true);
    fireEvent.change(screen.getByLabelText('Add profiles'), { target: { value: 'far' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add profiles' }));
    expect(await screen.findByRole('button', { name: 'Move here' })).toBeTruthy();
  });
});

describe('rename', () => {
  it('Enter saves the new name', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Rename app cake fiverr' }));
    const box = screen.getByLabelText('New name for app cake fiverr');
    fireEvent.change(box, { target: { value: 'cake studio' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/profiles/p1', body: { name: 'cake studio' } }));
  });

  it('Esc cancels without a request', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Rename app cake fiverr' }));
    const box = screen.getByLabelText('New name for app cake fiverr');
    fireEvent.change(box, { target: { value: 'other' } });
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByLabelText('New name for app cake fiverr')).toBeNull();
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('a clash shows the server message', async () => {
    routes = (_p, method) => (method === 'PATCH' ? fail(409, 'A profile with this name already exists') : undefined);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Rename app cake fiverr' }));
    const box = screen.getByLabelText('New name for app cake fiverr');
    fireEvent.change(box, { target: { value: 'taken' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(await screen.findByText('A profile with this name already exists')).toBeTruthy();
  });
});

describe('delete', () => {
  it('asks first, then shows a refusal as the server words it', async () => {
    const msg = "Can't delete: 2 projects use this profile. Remove it from the team instead.";
    routes = (path, method) =>
      path === '/profiles/p1/delete-check'
        ? ok({ wipProjects: 0, inKamSheet: false, reasons: [] })
        : method === 'DELETE' && path === '/profiles/p1'
          ? fail(409, msg)
          : undefined;
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete app cake fiverr' }));
    // T-408: the dialog asks the server first, then shows the question.
    expect(await screen.findByText("Delete app cake fiverr? This can't be undone.")).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(msg)).toBeTruthy();
  });
});
