import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() } }));

import { AddMemberPanel } from '../src/components/chat/add-member';
import { GroupInfoDialog } from '../src/components/chat/group-info';
import { api } from '../src/lib/api';
import type { ChatRole, Conversation } from '../src/lib/chat/types';

// T-149 member menu, T-142 photo and description, and the designation lines (follow-up 1).
const request = api.request as unknown as ReturnType<typeof vi.fn>;

const conversation = (myRole: ChatRole, over: Partial<Conversation> = {}): Conversation =>
  ({
    id: 'c1',
    type: 'GROUP',
    name: 'Team chat',
    projectId: null,
    isArchived: false,
    lastMessageAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    myRole,
    unreadCount: 0,
    mutedUntil: null,
    hidden: false,
    lastReadMessageId: null,
    members: [
      { userId: 'me', role: myRole, fullName: 'Me Myself', employeeId: 'E0', designation: null },
      { userId: 'own', role: myRole === 'OWNER' ? 'ADMIN' : 'OWNER', fullName: 'Olga Owner', employeeId: 'E3', designation: 'Team Leader' },
      { userId: 'adm', role: 'ADMIN', fullName: 'Adam Admin', employeeId: 'E2', designation: 'Developer' },
      { userId: 'ann', role: 'MEMBER', fullName: 'Ann Lee', employeeId: 'E1', designation: 'Designer', avatarKey: 'AVATAR/ann/1-photo.jpg' },
    ],
    lastMessage: null,
    ...over,
  }) as Conversation;

const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const show = (c: Conversation) => wrap(<GroupInfoDialog c={c} myId="me" onClose={() => undefined} />);
const menuItems = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name: `Options for ${name}` }));
  return within(screen.getByRole('menu', { name: `Options for ${name}` }))
    .getAllByRole('menuitem')
    .map((b) => b.textContent);
};

beforeEach(() => {
  request.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith('/files/download-url')) return { url: 'https://s3.test/ann.jpg' };
    if (path.includes('/addable')) {
      return [
        { id: 't1', fullName: 'Tia Team', employeeId: 'E7', designation: 'QA Engineer', sharesTeam: true },
        { id: 'x1', fullName: 'Xavier Else', employeeId: 'E8', designation: null, sharesTeam: false },
      ];
    }
    return {};
  });
});
afterEach(cleanup);

describe('member menu', () => {
  it('offers Make group admin and Remove on a Member, Dismiss as admin and Remove on an Admin, in that order', () => {
    show(conversation('ADMIN'));
    expect(menuItems('Ann Lee')).toEqual(['Make group admin', 'Remove']);
    cleanup();
    show(conversation('ADMIN'));
    expect(menuItems('Adam Admin')).toEqual(['Dismiss as admin', 'Remove']);
    expect(screen.queryByText('Verify security code')).toBeNull();
  });

  it('shows no chevron on the Owner row, on my own row, or to a plain Member', () => {
    show(conversation('ADMIN'));
    expect(screen.queryByRole('button', { name: 'Options for Olga Owner' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Options for Me Myself' })).toBeNull();
    cleanup();
    show(conversation('MEMBER'));
    expect(screen.queryAllByRole('button', { name: /^Options for/ })).toHaveLength(0);
  });

  it('dismisses an Admin through the demote route', async () => {
    show(conversation('OWNER'));
    fireEvent.click(screen.getByRole('button', { name: 'Options for Adam Admin' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dismiss as admin' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1/members/adm/demote', { method: 'POST' }));
  });

  it('asks once before removing, and Cancel removes nobody', async () => {
    show(conversation('OWNER'));
    fireEvent.click(screen.getByRole('button', { name: 'Options for Ann Lee' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(screen.getByText('Remove Ann Lee from the group?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(request).not.toHaveBeenCalledWith('/conversations/c1/members/ann', { method: 'DELETE' });
    fireEvent.click(screen.getByRole('button', { name: 'Options for Ann Lee' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1/members/ann', { method: 'DELETE' }));
  });
});

describe('group info details', () => {
  it('shows the designation as the second line and a member photo', async () => {
    show(conversation('MEMBER'));
    expect(screen.getByText('Designer')).toBeTruthy();
    expect(screen.queryByText('E1')).toBeNull();
    await waitFor(() => expect(document.querySelector('img[src="https://s3.test/ann.jpg"]')).toBeTruthy());
  });

  it('lets a manager save the description, and keeps it read-only for a Member', async () => {
    show(conversation('ADMIN'));
    fireEvent.click(screen.getByRole('button', { name: 'Edit group description' }));
    fireEvent.change(screen.getByLabelText('Group description'), { target: { value: 'Weekly planning' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save description' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1', { method: 'PATCH', body: { description: 'Weekly planning' } }));
    cleanup();
    show(conversation('MEMBER'));
    expect(screen.queryByRole('button', { name: 'Edit group description' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change group photo' })).toBeNull();
  });

  it('lets a manager remove the group photo', async () => {
    show(conversation('OWNER', { avatarKey: 'AVATAR/me/2-photo.jpg' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove group photo' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1', { method: 'PATCH', body: { avatarKey: null } }));
  });
});

describe('add member', () => {
  it('lists people who share a team under "Your team", with their designation', async () => {
    wrap(<AddMemberPanel c={conversation('OWNER')} onClose={() => undefined} onAdded={() => undefined} />);
    const team = await screen.findByRole('region', { name: 'Your team' });
    expect(within(team).getByText('Tia Team')).toBeTruthy();
    expect(within(team).getByText('QA Engineer')).toBeTruthy();
    expect(within(team).queryByText('Xavier Else')).toBeNull();
    expect(within(screen.getByRole('region', { name: 'Everyone' })).getByText('E8')).toBeTruthy();
  });
});
