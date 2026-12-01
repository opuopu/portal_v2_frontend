import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), useParams: () => ({}), usePathname: () => '/chat' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationList } from '../src/components/chat/conversation-list';
import { api } from '../src/lib/api';
import { sortConversations } from '../src/lib/chat/format';
import type { Conversation } from '../src/lib/chat/types';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;

const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();
const conv = (id: string, name: string, minsAgo: number, over: Partial<Conversation> = {}): Conversation =>
  ({
    id,
    type: 'GROUP',
    name,
    projectId: null,
    isArchived: false,
    lastMessageAt: iso(minsAgo),
    createdAt: iso(1000),
    myRole: 'MEMBER',
    unreadCount: 0,
    mutedUntil: null,
    hidden: false,
    pinnedAt: null,
    lastReadMessageId: null,
    members: [{ userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' }],
    lastMessage: null,
    ...over,
  }) as Conversation;

describe('list order', () => {
  it('puts pinned chats first, earliest pin on top, then by activity', () => {
    const list = [conv('new', 'New', 1), conv('p2', 'Pinned later', 500, { pinnedAt: iso(5) }), conv('old', 'Old', 900), conv('p1', 'Pinned first', 800, { pinnedAt: iso(50) })];
    expect(sortConversations(list).map((c) => c.id)).toEqual(['p1', 'p2', 'new', 'old']);
  });

  it('ignores a pin on an archived chat', () => {
    const list = [conv('a', 'Archived pinned', 900, { isArchived: true, pinnedAt: iso(5) }), conv('b', 'Archived recent', 10, { isArchived: true })];
    expect(sortConversations(list).map((c) => c.id)).toEqual(['b', 'a']);
  });
});

describe('pin from the row menu', () => {
  let chats: Conversation[];
  beforeEach(() => {
    window.localStorage.clear();
    chats = [conv('g1', 'Alpha', 1), conv('g2', 'Bravo', 30, { pinnedAt: iso(10) })];
    requestFull.mockReset().mockImplementation(async (path: string) => ({ data: path.includes('archived=true') ? [] : chats, meta: null }));
    request.mockReset().mockResolvedValue({});
  });
  afterEach(cleanup);

  const mount = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RealtimeContext.Provider value={{ bus: createEventBus(), connection: 'connected', chatUnread: 0 }}>
          <ConversationList />
        </RealtimeContext.Provider>
      </QueryClientProvider>,
    );

  it('lists the pinned chat first with a pin mark', async () => {
    mount();
    await screen.findByText('Alpha');
    const rows = within(screen.getByRole('list', { name: 'Conversations' })).getAllByRole('listitem');
    expect(rows[0].textContent).toContain('Bravo');
    expect(within(rows[0]).getByLabelText('Pinned')).toBeTruthy();
    expect(within(rows[1]).queryByLabelText('Pinned')).toBeNull();
  });

  it('pins and unpins with the right request', async () => {
    mount();
    await screen.findByText('Alpha');
    fireEvent.click(screen.getByRole('button', { name: 'Options for Alpha' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin chat' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/g1/pin', { method: 'PUT' }));
    fireEvent.click(screen.getByRole('button', { name: 'Options for Bravo' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unpin chat' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/g2/pin', { method: 'DELETE' }));
  });

  it('shows the server’s message when the limit is reached and keeps the menu open', async () => {
    request.mockRejectedValue(new Error('You can pin up to 3 chats'));
    mount();
    await screen.findByText('Alpha');
    fireEvent.click(screen.getByRole('button', { name: 'Options for Alpha' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Pin chat' }));
    expect(await screen.findByText('You can pin up to 3 chats')).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Pin chat' })).toBeTruthy();
  });

  it('offers no pin for an archived chat', async () => {
    chats = [conv('a1', 'Old project', 900, { isArchived: true })];
    requestFull.mockImplementation(async (path: string) => ({ data: path.includes('archived=true') ? chats : [], meta: null }));
    mount();
    fireEvent.click(await screen.findByRole('tab', { name: /Archived/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Options for Old project' }));
    expect(screen.queryByRole('menuitem', { name: /Pin chat/ })).toBeNull();
  });
});
