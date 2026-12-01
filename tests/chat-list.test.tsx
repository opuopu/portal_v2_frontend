import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
let routeParams: { id?: string } = {};
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useParams: () => routeParams, usePathname: () => '/chat' }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationList } from '../src/components/chat/conversation-list';
import { api } from '../src/lib/api';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';
import type { Conversation } from '../src/lib/chat/types';

const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();
const conv = (over: Partial<Conversation> & { id: string }): Conversation => ({
  type: 'GROUP',
  name: over.id,
  projectId: null,
  isArchived: false,
  lastMessageAt: iso(10),
  createdAt: iso(1000),
  myRole: 'MEMBER',
  unreadCount: 0,
  mutedUntil: null,
  hidden: false,
  lastReadMessageId: null,
  members: [
    { userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' },
    { userId: 'ann', role: 'OWNER', fullName: 'Ann Lee', employeeId: 'E1' },
  ],
  lastMessage: { id: '1', senderId: 'ann', type: 'TEXT', body: 'hello there', deleted: false, createdAt: iso(10) },
  ...over,
});

let active: Conversation[] = [];
let archived: Conversation[] = [];

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  push.mockReset();
  routeParams = {};
  active = [
    conv({ id: 'older', name: 'Older group', lastMessageAt: iso(300), lastMessage: { id: '2', senderId: 'me', type: 'TEXT', body: 'my last', deleted: false, createdAt: iso(300) } }),
    conv({ id: 'newest', name: 'Newest group', lastMessageAt: iso(1), unreadCount: 3 }),
    conv({ id: 'quiet', name: 'Quiet group', lastMessageAt: iso(60), mutedUntil: '9999-12-31T00:00:00.000Z', unreadCount: 2 }),
    conv({
      id: 'proj',
      type: 'PROJECT',
      name: 'Project 7',
      lastMessageAt: iso(120),
      lastMessage: { id: '3', senderId: 'ann', type: 'TEXT', body: null, deleted: true, createdAt: iso(120) },
    }),
  ];
  archived = [conv({ id: 'old1', name: 'Old project', isArchived: true })];
  requestFull.mockReset();
  requestFull.mockImplementation(async (path: string) => ({ data: path.includes('archived=true') ? archived : active, meta: null }));
  request.mockReset();
  request.mockImplementation(async (path: string) => {
    if (path === '/conversations') return { id: 'g1' };
    return {};
  });
});
afterEach(cleanup);

const bus = createEventBus();
const mount = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
        <ConversationList />
      </RealtimeContext.Provider>
    </QueryClientProvider>,
  );
};
const rows = () => within(screen.getByRole('list', { name: 'Conversations' })).getAllByRole('listitem');

describe('conversation list', () => {
  it('shows chats newest first with previews, unread badges and a muted mark', async () => {
    mount();
    await screen.findByText('Newest group');
    const names = rows().map((r) => within(r).getAllByRole('link')[0].textContent ?? '');
    expect(names[0]).toContain('Newest group');
    expect(names[1]).toContain('Quiet group');
    expect(names[2]).toContain('Project 7'); // ADR 0030: groups and project groups only
    expect(names[3]).toContain('Older group');

    expect(within(rows()[0]).getByLabelText('3 unread')).toBeTruthy();
    expect(within(rows()[0]).getByText('Ann: hello there')).toBeTruthy();
    expect(within(rows()[1]).getByLabelText('Muted')).toBeTruthy();
    expect(within(rows()[2]).getByText('This message was deleted')).toBeTruthy();
    expect(within(rows()[3]).getByText('You: my last')).toBeTruthy();
  });

  it('says what to do when there are no chats', async () => {
    active = [];
    mount();
    expect(await screen.findByText(/No groups yet/)).toBeTruthy();
  });

  it('lists archived groups on their own tab', async () => {
    mount();
    await screen.findByText('Newest group');
    fireEvent.click(screen.getByRole('tab', { name: /Archived/ }));
    expect(await screen.findByText('Old project')).toBeTruthy();
    expect(screen.queryByText('Newest group')).toBeNull();
  });
});

describe('live updates', () => {
  const message = (cid: string, senderId: string, body: string) => ({
    type: 'message',
    action: 'new',
    conversationId: cid,
    message: { id: '99', sender: { id: senderId }, type: 'TEXT', body, deleted: false, createdAt: new Date().toISOString() },
  });

  it('moves a chat to the top and raises its unread count when a message arrives', async () => {
    mount();
    await screen.findByText('Older group');
    act(() => bus.emit(message('older', 'ann', 'fresh news')));
    await waitFor(() => expect(within(rows()[0]).getByText('Older group')).toBeTruthy());
    expect(within(rows()[0]).getByLabelText('1 unread')).toBeTruthy();
    expect(within(rows()[0]).getByText('Ann: fresh news')).toBeTruthy();
  });

  it('does not count my own message or a message in the chat that is open', async () => {
    routeParams = { id: 'quiet' };
    mount();
    await screen.findByText('Older group');
    act(() => bus.emit(message('older', 'me', 'sent by me')));
    act(() => bus.emit(message('quiet', 'ann', 'in the open chat')));
    await waitFor(() => expect(screen.getByText('You: sent by me')).toBeTruthy());
    const older = rows().find((r) => within(r).queryByText('Older group'))!;
    expect(within(older).queryByLabelText(/unread/)).toBeNull();
    const quiet = rows().find((r) => within(r).queryByText('Quiet group'))!;
    expect(within(quiet).getByLabelText('2 unread')).toBeTruthy(); // unchanged
    expect(within(quiet).getByRole('link').getAttribute('aria-current')).toBe('page');
  });

  it('reloads the list when a chat is added or removed', async () => {
    mount();
    await screen.findByText('Newest group');
    const before = requestFull.mock.calls.length;
    act(() => bus.emit({ type: 'conversation', action: 'created', conversationId: 'x' }));
    await waitFor(() => expect(requestFull.mock.calls.length).toBeGreaterThan(before));
  });
});

describe('new chats', () => {
  it('New group opens the client picker, not a free-name form', async () => {
    mount();
    await screen.findByText('Newest group');
    fireEvent.click(screen.getByRole('button', { name: 'New group' }));
    const dialog = screen.getByRole('dialog', { name: 'New group' });
    expect(within(dialog).getByLabelText('Search clients')).toBeTruthy();
    expect(within(dialog).queryByLabelText('Group name')).toBeNull();
    expect(within(dialog).getByText(/not in the KAM sheet cannot be picked/)).toBeTruthy();
  });

  // ADR 0030 replaced "starts a one-to-one chat from a search result": "New chat" became "New group".
  it('offers no one-to-one chat: no New chat button and no person picker', async () => {
    mount();
    await screen.findByText('Newest group');
    expect(screen.queryByRole('button', { name: 'New chat' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'New group' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'New group' }));
    expect(screen.queryByLabelText('Find a person')).toBeNull();
    expect(request).not.toHaveBeenCalledWith('/conversations/direct', expect.anything());
  });

  it('closes with Escape', async () => {
    mount();
    await screen.findByText('Newest group');
    fireEvent.click(screen.getByRole('button', { name: 'New group' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('mute', () => {
  it('mutes a chat from its options menu, and offers Unmute only when muted', async () => {
    mount();
    await screen.findByText('Newest group');
    fireEvent.click(screen.getByRole('button', { name: 'Options for Newest group' }));
    expect(screen.queryByRole('menuitem', { name: 'Unmute' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mute for 8 hours' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/newest/mute', { method: 'PUT', body: { duration: '8h' } }));

    fireEvent.click(screen.getByRole('button', { name: 'Options for Quiet group' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unmute' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/quiet/mute', { method: 'PUT', body: { duration: 'off' } }));
  });
});
