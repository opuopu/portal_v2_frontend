import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() } }));

import { AddMemberPanel } from '../src/components/chat/add-member';
import { api } from '../src/lib/api';
import type { Conversation } from '../src/lib/chat/types';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const c = {
  id: 'c1',
  type: 'GROUP',
  name: 'Team',
  members: [{ userId: 'me', role: 'OWNER', fullName: 'Me Myself', employeeId: 'E0' }],
} as unknown as Conversation;

beforeEach(() => {
  request.mockReset().mockImplementation(async (path: string) =>
    path.includes('/addable') ? [{ id: 'a', fullName: 'Ann Lee', employeeId: 'E1' }, { id: 'b', fullName: 'Bo Anders', employeeId: 'E2' }] : {},
  );
});
afterEach(cleanup);

describe('Add member screen', () => {
  it('adds everyone picked with one tick and greys people already in the group', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AddMemberPanel c={c} onClose={() => undefined} onAdded={() => undefined} />
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Ann Lee' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Bo Anders' }));
    expect(screen.getByText('Already added')).toBeTruthy();
    expect((screen.getByRole('checkbox', { name: 'Me Myself' }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Add 2 people' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1/members', { method: 'POST', body: { userIds: ['a', 'b'] } }));
  });
});
