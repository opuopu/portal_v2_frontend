import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() } }));

import { GroupInfoDialog } from '../src/components/chat/group-info';
import { api } from '../src/lib/api';
import { lastSeenText } from '../src/lib/chat/format';
import type { Conversation } from '../src/lib/chat/types';

// T-144: last seen on the contact card (ADR 0030: groups only).
const request = api.request as unknown as ReturnType<typeof vi.fn>;
const conversation = {
  id: 'c1',
  type: 'GROUP',
  name: 'Team chat',
  projectId: null,
  isArchived: false,
  lastMessageAt: null,
  createdAt: '2026-11-01T00:00:00Z',
  myRole: 'MEMBER',
  unreadCount: 0,
  mutedUntil: null,
  hidden: false,
  lastReadMessageId: null,
  members: [
    { userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0', designation: null },
    { userId: 'ann', role: 'OWNER', fullName: 'Ann Lee', employeeId: 'E1', designation: null },
    { userId: 'bob', role: 'MEMBER', fullName: 'Bob Day', employeeId: 'E2', designation: null },
    { userId: 'cy', role: 'MEMBER', fullName: 'Cy Hidden', employeeId: 'E3', designation: null },
  ],
  lastMessage: null,
} as unknown as Conversation;

const seenToday = new Date();
seenToday.setHours(14, 5, 0, 0);

beforeEach(() => {
  request.mockReset().mockImplementation(async (path: string) => {
    if (path.endsWith('/presence')) return { online: ['bob'], lastSeen: { ann: seenToday.toISOString() } };
    return {};
  });
});
afterEach(cleanup);

const open = (name: string) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <GroupInfoDialog c={conversation} myId="me" onClose={() => undefined} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: `Contact card for ${name}` }));
};

describe('last seen wording', () => {
  const now = new Date(2026, 10, 28, 18, 0);
  it('follows WhatsApp', () => {
    expect(lastSeenText(new Date(2026, 10, 28, 14, 5).toISOString(), now)).toBe('last seen today at 14:05');
    expect(lastSeenText(new Date(2026, 10, 27, 9, 10).toISOString(), now)).toBe('last seen yesterday at 09:10');
    expect(lastSeenText(new Date(2026, 10, 12, 8, 0).toISOString(), now)).toBe('last seen 12/11/2026');
  });
});

describe('contact card', () => {
  it('shows last seen for an offline member', async () => {
    open('Ann Lee');
    expect(await screen.findByText('last seen today at 14:05')).toBeTruthy();
  });

  it('shows online for a connected member', async () => {
    open('Bob Day');
    expect(await screen.findByText('online')).toBeTruthy();
  });

  it('shows nothing when the server gives no last seen (hidden by either person)', async () => {
    open('Cy Hidden');
    await screen.findByText('Cy Hidden', { selector: 'p' });
    expect(screen.queryByText(/last seen|online/)).toBeNull();
  });
});
