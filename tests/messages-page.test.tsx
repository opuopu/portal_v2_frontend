import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// ADR 0102 §20: the Messages page.

const { requestFull, s } = vi.hoisted(() => ({ requestFull: vi.fn(), s: { role: 'OPS_LEADER' } }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn(), requestFull } };
});
vi.mock('../src/lib/flow/role', async (real) => ({ ...(await real<typeof import('../src/lib/flow/role')>()), useFlowRole: () => ({ role: s.role }) }));

import { MessagesPage } from '../src/components/flow/messages-page';

const row = { projectId: 'p1', clientName: 'harbor', name: 'Harbor site', orderNumber: 'FO1', unread: 3, last: { text: 'Client asks for the logo', byName: 'Lina', mine: false, side: 'SALES', at: '2026-12-19T05:00:00.000Z' } };
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MessagesPage /></QueryClientProvider>);
const lastUrl = () => String(requestFull.mock.calls.at(-1)?.[0]);

beforeEach(() => {
  s.role = 'OPS_LEADER';
  requestFull.mockReset().mockImplementation(async (url: string) =>
    url.includes('tab=unread')
      ? { data: [row], meta: { page: 1, limit: 20, total: 1, totalPage: 1, tabs: { unread: 1, all: 4 } } }
      : { data: [], meta: { page: 1, limit: 20, total: 0, totalPage: 0, tabs: { unread: 1, all: 0 } } },
  );
});
afterEach(cleanup);

it('a team starts on Unread: who wrote what, how many are new, and the row opens the order', async () => {
  show();
  const link = await screen.findByRole('link', { name: /harbor/ });
  expect(link.getAttribute('href')).toBe('/orders/p1');
  expect(link.textContent).toContain('Lina (Sales): Client asks for the logo');
  expect(screen.getByLabelText('3 unread').textContent).toBe('3');
  expect(screen.getByRole('tab', { name: /Unread/ }).getAttribute('aria-selected')).toBe('true');
});

it('All and the search ask again, and an empty list says so', async () => {
  show();
  fireEvent.click(await screen.findByRole('tab', { name: /All/ }));
  expect(await screen.findByText('No messages yet')).toBeTruthy();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' FO9 ' } });
  await waitFor(() => expect(lastUrl()).toBe('/work/messages?tab=all&q=FO9&page=1&limit=20'));
  expect(await screen.findByText('No conversation found')).toBeTruthy();
});

it('the Super Admin starts on All', async () => {
  s.role = 'SUPER_ADMIN';
  show();
  await screen.findByText('No messages yet');
  expect(lastUrl()).toContain('tab=all');
});
