import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// ADR 0156: pinned chats on the Messages page.

const { request, requestFull, s } = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn(), s: { pins: [] as object[] } }));
vi.mock('../src/lib/flow/role', async (real) => ({ ...(await real<object>()), useFlowRole: () => ({ role: 'SALES_MEMBER', loading: false }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(''), useRouter: () => ({ replace: vi.fn() }) }));
vi.mock('../src/components/flow/order-page', () => ({ OrderPage: () => null }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});

import { MessagesPage } from '../src/components/flow/messages-page';

const at = '2026-12-19T05:00:00.000Z';
const chat = (id: string, client: string) => ({ projectId: id, clientName: client, name: client, orderNumber: `FO-${id}`, unread: 0, last: { text: 'Sent files', byName: 'Lina', mine: false, side: 'SALES', at } });
const rows = [chat('p1', 'harbor'), chat('p2', 'geordie'), chat('p3', 'lexas')];
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MessagesPage /></QueryClientProvider>);

beforeEach(() => {
  s.pins = [{ ...chat('p2', 'geordie'), pinnedAt: at }];
  request.mockReset().mockImplementation(async (url: string, o?: { method?: string }) => {
    if (url === '/pins') return s.pins;
    if (url.startsWith('/pins/')) return { pinned: o?.method === 'PUT' };
    return [];
  });
  requestFull.mockReset().mockImplementation(async (url: string) => {
    const data = url.includes('q=') ? [] : rows;
    return { data, meta: { page: 1, limit: 20, total: data.length, totalPage: 1, unread: 0, archived: 0, archivedUnread: 0 } };
  });
});
afterEach(cleanup);

it('shows pinned chats under Pinned with "N of 5", the rest under All chats, each chat once', async () => {
  show();
  const pinnedList = await screen.findByRole('list', { name: 'Pinned chats' });
  expect(screen.getByRole('heading', { name: /Pinned/ }).textContent).toContain('1 of 5');
  expect(within(pinnedList).getByRole('link', { name: /geordie/ })).toBeTruthy();
  const all = screen.getByRole('list', { name: 'Conversations' });
  expect(screen.getByRole('heading', { name: 'All chats' })).toBeTruthy();
  expect(within(all).queryByRole('link', { name: /geordie/ })).toBeNull();
  expect(within(all).getAllByRole('link')).toHaveLength(2);
});

it('the pin button pins a chat, the green one unpins it, and a 6th pin is refused', async () => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Pin harbor to top' }));
  await waitFor(() => expect(request).toHaveBeenCalledWith('/pins/p1', { method: 'PUT' }));
  const unpin = screen.getByRole('button', { name: 'Unpin geordie' });
  expect(unpin.getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(unpin);
  await waitFor(() => expect(request).toHaveBeenCalledWith('/pins/p2', { method: 'DELETE' }));

  cleanup();
  s.pins = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ ...chat(id, `client ${id}`), pinnedAt: at }));
  request.mockClear();
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Pin harbor to top' }));
  expect(await screen.findByText('You can pin up to 5 chats. Unpin one first.')).toBeTruthy();
  expect(request).not.toHaveBeenCalledWith('/pins/p1', expect.anything());
});

it('with a search the list is as before, with no sections', async () => {
  show();
  await screen.findByRole('list', { name: 'Pinned chats' });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'FO9' } });
  expect(await screen.findByText('No project found')).toBeTruthy();
  expect(screen.queryByRole('list', { name: 'Pinned chats' })).toBeNull();
});
