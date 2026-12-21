import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// ADR 0109: the bin of a thread without a team.

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});

import { OrdersTable } from '../src/components/flow/parts';
import { api, ApiError } from '../src/lib/api';
import type { OrderRow } from '../src/lib/flow/types';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const row = (id: string, canDelete: boolean) =>
  ({ orderId: `o${id}`, projectId: `p${id}`, orderNumber: `FO${id}`, client: `client${id}`, profile: 'pixel', service: 'Web', phase: null, serviceLine: null, team: canDelete ? null : { id: 't', name: 'Alpha' }, assignee: null, dueAt: null, overdue: false, step: 'TEAM', status: canDelete ? 'needsTeam' : 'needsMember', stepLabel: '', progress: null, openIssue: false, withPerson: null, nextStep: '', canDelete }) as OrderRow;
const show = (rows: OrderRow[], onDeleted?: () => void) => render(<QueryClientProvider client={new QueryClient()}><OrdersTable rows={rows} onDeleted={onDeleted} /></QueryClientProvider>);

beforeEach(() => request.mockReset());
afterEach(cleanup);

it('only the rows the server allows have a bin; without any there is no column for it', () => {
  show([row('1', true), row('2', false)], vi.fn());
  expect(screen.getAllByRole('button', { name: /Delete thread/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Delete thread of client1']);
  cleanup();
  show([row('2', false)], vi.fn());
  expect(screen.queryByRole('columnheader', { name: 'Delete' })).toBeNull();
});

it('asks first, deletes on yes, and shows the server words when a team came in meanwhile', async () => {
  const done = vi.fn();
  show([row('1', true)], done);
  const ask = () => fireEvent.click(screen.getByRole('button', { name: 'Delete thread of client1' }));
  ask();
  expect(screen.getByRole('dialog').textContent).toContain('client1 · FO1. Its messages and files are deleted too.');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(request).not.toHaveBeenCalled();
  ask();
  request.mockRejectedValueOnce(new ApiError(409, 'This thread has a team now, so it cannot be deleted.'));
  const yes = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
  yes();
  expect((await screen.findByRole('alert')).textContent).toContain('has a team now');
  request.mockResolvedValue(null);
  yes();
  await waitFor(() => expect(done).toHaveBeenCalledTimes(1));
  expect(request).toHaveBeenLastCalledWith('/flow/projects/p1', { method: 'DELETE' });
  expect(screen.queryByRole('dialog')).toBeNull();
});
