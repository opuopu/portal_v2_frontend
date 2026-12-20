import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// ADR 0102 §20: the Messages page.

const { requestFull, s } = vi.hoisted(() => ({ requestFull: vi.fn(), s: { query: '' } }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(s.query) }));
vi.mock('../src/components/flow/order-page', async () => {
  const { useContext } = await import('react');
  const { InboxContext } = await import('../src/components/flow/order/inbox');
  return { OrderPage: ({ projectId }: { projectId: string }) => <p>{`chat ${projectId} ${useContext(InboxContext) ? 'short' : 'full'}`}</p> };
});
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn(), requestFull } };
});

import { MessagesPage } from '../src/components/flow/messages-page';

const row = { projectId: 'p1', clientName: 'harbor', name: 'Harbor site', orderNumber: 'FO1', unread: 3, last: { text: 'Client asks for the logo', byName: 'Lina', mine: false, side: 'SALES', at: '2026-12-19T05:00:00.000Z' } };
const ui = (qc: QueryClient) => <QueryClientProvider client={qc}><MessagesPage /></QueryClientProvider>;
const show = () => render(ui(new QueryClient({ defaultOptions: { queries: { retry: false } } })));
const lastUrl = () => String(requestFull.mock.calls.at(-1)?.[0]);

beforeEach(() => {
  s.query = '';
  requestFull.mockReset().mockImplementation(async (url: string) => {
    const rows = url.includes('q=') ? [] : [row, { ...row, projectId: 'p2', clientName: 'quiet', orderNumber: 'FO2', unread: 0, last: null }];
    return { data: rows, meta: { page: 1, limit: 20, total: rows.length, totalPage: 1, unread: 7, archived: 2, archivedUnread: 4 } };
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
