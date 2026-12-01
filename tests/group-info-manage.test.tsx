import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() } }));

import { GroupInfoDialog } from '../src/components/chat/group-info';
import { api } from '../src/lib/api';
import type { Conversation } from '../src/lib/chat/types';

const request = api.request as unknown as ReturnType<typeof vi.fn>;

const conversation = (over: Partial<Conversation> = {}): Conversation =>
  ({
    id: 'c1',
    type: 'GROUP',
    name: 'Team chat',
    projectId: null,
    isArchived: false,
    lastMessageAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    myRole: 'OWNER',
    unreadCount: 0,
    mutedUntil: null,
    hidden: false,
    lastReadMessageId: null,
    members: [
      { userId: 'me', role: 'OWNER', fullName: 'Me Myself', employeeId: 'E0' },
      { userId: 'ann', role: 'MEMBER', fullName: 'Ann Lee', employeeId: 'E1' },
    ],
    lastMessage: null,
    ...over,
  }) as Conversation;

const show = (c: Conversation) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GroupInfoDialog c={c} myId="me" onClose={() => undefined} />
    </QueryClientProvider>,
  );

beforeEach(() => request.mockReset().mockResolvedValue({}));
afterEach(cleanup);

describe('Group info: rename, archive and restore', () => {
  it('lets an owner rename the group', async () => {
    show(conversation());
    fireEvent.click(screen.getByRole('button', { name: 'Edit group name' }));
    fireEvent.change(screen.getByLabelText('Group name'), { target: { value: 'Ops team' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1', { method: 'PATCH', body: { name: 'Ops team' } }));
  });

  it('keeps Save name off until the name changes', () => {
    show(conversation());
    fireEvent.click(screen.getByRole('button', { name: 'Edit group name' }));
    expect((screen.getByRole('button', { name: 'Save name' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('lets an admin archive, and an archived group offers Restore', async () => {
    show(conversation({ myRole: 'ADMIN' }));
    fireEvent.click(screen.getByRole('button', { name: 'Archive group' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1', { method: 'PATCH', body: { isArchived: true } }));
    cleanup();
    show(conversation({ isArchived: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore group' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1', { method: 'PATCH', body: { isArchived: false } }));
  });

  it('shows no controls to a plain member', () => {
    show(conversation({ myRole: 'MEMBER' }));
    expect(screen.queryByRole('button', { name: 'Edit group name' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive group' })).toBeNull();
    expect(screen.queryByText('Share')).toBeNull();
    expect(screen.queryByText('Search')).toBeNull();
  });

  it('shows no controls for a project group', () => {
    show(conversation({ type: 'PROJECT', projectId: 'p1' }));
    expect(screen.queryByLabelText('Group name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive group' })).toBeNull();
  });
});

describe('Group info: project groups by hand (ADR 0032)', () => {
  const project = (meByHand = false) =>
    conversation({
      type: 'PROJECT',
      projectId: 'p1',
      myRole: 'MEMBER',
      members: [
        { userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0', addedByHand: meByHand },
        { userId: 'ann', role: 'MEMBER', fullName: 'Ann Lee', employeeId: 'E1', addedByHand: false },
        { userId: 'bo', role: 'MEMBER', fullName: 'Bo Anders', employeeId: 'E2', addedByHand: true },
      ],
    });

  it('lets any member add people, and remove only someone added by hand', () => {
    show(project());
    expect(screen.getByText('Add member')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Options for Ann Lee' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Options for Bo Anders' }));
    expect(screen.getByRole('menuitem', { name: 'Remove' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Make group admin' })).toBeNull();
  });

  it('offers Exit group only to someone added by hand', () => {
    show(project());
    expect(screen.queryByRole('button', { name: 'Exit group' })).toBeNull();
    cleanup();
    show(project(true));
    expect(screen.getByRole('button', { name: 'Exit group' })).toBeTruthy();
  });
});

