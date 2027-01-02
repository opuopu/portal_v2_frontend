import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// ADR 0102 §20: the Messages page.

const { requestFull, replace, s } = vi.hoisted(() => ({ requestFull: vi.fn(), replace: vi.fn(), s: { query: '', role: 'SALES_MEMBER' } }));
vi.mock('../src/lib/flow/role', async (real) => ({ ...(await real<object>()), useFlowRole: () => ({ role: s.role, loading: false }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(s.query), useRouter: () => ({ replace }) }));
vi.mock('../src/components/flow/order-page', async () => {
  const { useContext } = await import('react');
  const { InboxContext } = await import('../src/components/flow/order/inbox');
  return { OrderPage: ({ projectId }: { projectId: string }) => <p>{`chat ${projectId} ${useContext(InboxContext) ? 'short' : 'full'}`}</p> };
});
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn(async (url: string) => (url === '/pins' ? [] : [{ id: 'pr1', name: 'shine_studio' }])), requestFull } };
});

import { MessagesPage } from '../src/components/flow/messages-page';

const row = { projectId: 'p1', clientName: 'harbor', name: 'Harbor site', orderNumber: 'FO1', unread: 3, last: { text: 'Client asks for the logo', byName: 'Lina', mine: false, side: 'SALES', at: '2026-12-19T05:00:00.000Z' } };
const ui = (qc: QueryClient) => <QueryClientProvider client={qc}><MessagesPage /></QueryClientProvider>;
const show = () => render(ui(new QueryClient({ defaultOptions: { queries: { retry: false } } })));
const lastUrl = () => String(requestFull.mock.calls.at(-1)?.[0]);

beforeEach(() => {
  s.query = '';
  s.role = 'SALES_MEMBER';
  replace.mockReset();
  requestFull.mockReset().mockImplementation(async (url: string) => {
    const rows = url.includes('q=') ? [] : [row, { ...row, projectId: 'p2', clientName: 'quiet', orderNumber: 'FO2', unread: 0, last: null }];
    return { data: rows, meta: { page: 1, limit: 20, total: rows.length, totalPage: 1, unread: 7, archived: 2, archivedUnread: 4, bdt: 2, bdtUnread: 5 } };
  });
});
afterEach(cleanup);

it('lists every project with its own unread count, the total on top, and a row opens its chat', async () => {
  show();
  const link = await screen.findByRole('link', { name: /harbor/ });
  expect(link.getAttribute('href')).toBe('/messages?project=p1');
  expect(link.textContent).toContain('Lina (Sales): Client asks for the logo');
  expect(screen.getByLabelText('3 unread').textContent).toBe('3');
  expect(screen.getByText('7 unread')).toBeTruthy();
  expect(screen.getByRole('link', { name: /quiet/ }).textContent).toContain('No messages yet');
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.getByText('Pick a project')).toBeTruthy();
});

it('Archived shows what the person archived, and pressing it again goes back', async () => {
  show();
  const button = await screen.findByRole('button', { name: /Archived/ });
  expect(await screen.findByLabelText('4 unread in Archived')).toBeTruthy();
  fireEvent.click(button);
  await waitFor(() => expect(lastUrl()).toContain('tab=archived'));
  expect(button.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(button);
  expect(button.getAttribute('aria-pressed')).toBe('false');
});

it('searches, and an empty answer says so', async () => {
  show();
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: ' FO9 ' } });
  await waitFor(() => expect(lastUrl()).toBe('/work/messages?tab=all&q=FO9&page=1&limit=20'));
  expect(await screen.findByText('No project found')).toBeTruthy();
});

it('the open chat shows beside the list', async () => {
  s.query = 'project=p1';
  show();
  expect(screen.getByText('chat p1 short')).toBeTruthy();
  expect((await screen.findByRole('link', { name: /harbor/ })).getAttribute('aria-current')).toBe('true');
});

it('ADR 0125: Messages has no BDT filter; an old BDT link goes to the BDT updates page', async () => {
  for (const role of ['SALES_MEMBER', 'SUPER_ADMIN']) {
    s.role = role;
    show();
    await screen.findByRole('link', { name: /harbor/ });
    expect(screen.queryByRole('button', { name: /BDT/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /To send/ })).toBeNull();
    expect(requestFull.mock.calls.some(([u]) => String(u).startsWith('/bdt-updates'))).toBe(false);
    cleanup();
  }
  s.query = 'bdt=1&update=u1';
  show();
  await waitFor(() => expect(replace).toHaveBeenCalledWith('/bdt?update=u1'));
});

it('ADR 0104: BDT filters by profile and has no BDT button; Operation has neither', async () => {
  s.role = 'BDT';
  show();
  await screen.findByRole('option', { name: 'shine_studio' });
  fireEvent.change(screen.getByLabelText('Profile'), { target: { value: 'pr1' } });
  await waitFor(() => expect(lastUrl()).toContain('profileId=pr1'));
  expect(screen.queryByRole('button', { name: /BDT messages/ })).toBeNull();
  cleanup();
  s.role = 'OPS_MEMBER';
  show();
  await screen.findByRole('link', { name: /harbor/ });
  expect(screen.queryByRole('button', { name: /BDT messages/ })).toBeNull();
  expect(screen.queryByLabelText('Profile')).toBeNull();
});

it('the unread filter asks only for unread chats, keeps it in the address, shows the line and works with search and Archived', async () => {
  show();
  const toggle = await screen.findByRole('button', { name: 'Show unread only' });
  expect(toggle.getAttribute('title')).toBe('Show unread only');
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
  expect(lastUrl()).not.toContain('unread=1');
  fireEvent.click(toggle);
  expect(replace).toHaveBeenCalledWith('/messages?unread=1', { scroll: false });
  cleanup();
  // The address now says unread=1 (a refresh keeps it).
  s.query = 'unread=1&project=p1';
  show();
  await waitFor(() => expect(lastUrl()).toContain('unread=1'));
  const on = screen.getByRole('button', { name: 'Show unread only' });
  expect(on.getAttribute('aria-pressed')).toBe('true');
  expect(on.textContent).toBe('Unread');
  expect(await screen.findByText('Showing unread chats only · 2')).toBeTruthy();
  expect(screen.getByRole('link', { name: /harbor/ }).getAttribute('href')).toBe('/messages?project=p1&unread=1');
  fireEvent.click(screen.getByRole('button', { name: /Archived/ }));
  await waitFor(() => expect(lastUrl()).toMatch(/tab=archived.*unread=1|unread=1.*tab=archived/));
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'harbor' } });
  await waitFor(() => expect(lastUrl()).toContain('q=harbor'), { timeout: 2000 });
  expect(lastUrl()).toContain('unread=1');
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
  expect(replace).toHaveBeenLastCalledWith('/messages?project=p1', { scroll: false });
});

it('a new page of the list starts at its top', async () => {
  requestFull.mockImplementation(async () => ({ data: [row], meta: { page: 1, limit: 20, total: 40, totalPage: 2, unread: 7, archived: 0, archivedUnread: 0 } }));
  show();
  await screen.findByRole('link', { name: /harbor/ });
  const list = screen.getByRole('list', { name: 'Conversations' }).parentElement!;
  list.scrollTop = 500;
  fireEvent.click(screen.getByRole('button', { name: /Next/ }));
  await waitFor(() => expect(lastUrl()).toContain('page=2'));
  expect(list.scrollTop).toBe(0);
});
