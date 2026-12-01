import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
let routeParams: { id?: string } = {};
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useParams: () => routeParams, usePathname: () => '/chat' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationList } from '../src/components/chat/conversation-list';
import { MessageList } from '../src/components/chat/message-list';
import { api } from '../src/lib/api';
import type { Message, Row } from '../src/lib/chat/messages';
import type { Conversation } from '../src/lib/chat/types';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;

const msg = (id: number, mine: boolean): Message => ({
  id: String(id),
  conversationId: 'c1',
  sender: mine ? { id: 'me', fullName: 'Me Myself', employeeId: 'E0' } : { id: 'ann', fullName: 'Ann Lee', employeeId: 'E1' },
  type: 'TEXT',
  body: `message ${id}`,
  replyToId: null,
  replyTo: null,
  mentionIds: [],
  clientId: `server-${id}`,
  editedAt: null,
  deleted: false,
  deletedAt: null,
  deletedById: null,
  deletedByAdmin: false,
  reactions: [],
  pinned: false,
  attachments: [],
  createdAt: new Date(Date.UTC(2026, 10, 27, 8, id)).toISOString(),
});
const rowOf = (id: number, mine = false): Row => ({ kind: 'message', message: msg(id, mine) });

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  routeParams = {};
});
afterEach(cleanup);

describe('the round arrow on the message list', () => {
  const list = (rows: Row[]) => (
    <MessageList rows={rows} myId="me" isGroup loaded hasMoreBefore={false} loadingOlder={false} loadError="" firstUnreadId={null} loadOlder={async () => undefined} onRetry={vi.fn()} onDiscard={vi.fn()} />
  );
  // jsdom has no layout, so the scroll box is told how tall it is and where it is.
  const scrollAway = () => {
    const box = screen.getByRole('log');
    Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(box, 'clientHeight', { configurable: true, value: 400 });
    box.scrollTop = 0;
    fireEvent.scroll(box);
    return box;
  };

  it('shows nothing while the reader is at the bottom', () => {
    const { rerender } = render(list([rowOf(1)]));
    rerender(list([rowOf(1), rowOf(2)]));
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
  });

  it('counts only other people’s new messages while scrolled up, and clears on a jump', () => {
    const { rerender } = render(list([rowOf(1), rowOf(2)]));
    scrollAway();
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeTruthy();
    rerender(list([rowOf(1), rowOf(2), rowOf(3)]));
    expect(screen.getByRole('button', { name: 'Jump to latest, 1 new message' })).toBeTruthy();
    rerender(list([rowOf(1), rowOf(2), rowOf(3), rowOf(4, true), rowOf(5), rowOf(6)]));
    const arrow = screen.getByRole('button', { name: 'Jump to latest, 3 new messages' });
    expect(arrow.textContent).toBe('3');
    fireEvent.click(arrow);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
    // Counting starts again from zero.
    scrollAway();
    rerender(list([rowOf(1), rowOf(2), rowOf(3), rowOf(4, true), rowOf(5), rowOf(6), rowOf(7)]));
    expect(screen.getByRole('button', { name: 'Jump to latest, 1 new message' })).toBeTruthy();
  });

  it('goes away when the reader scrolls back to the bottom', () => {
    const { rerender } = render(list([rowOf(1)]));
    const box = scrollAway();
    rerender(list([rowOf(1), rowOf(2)]));
    expect(screen.getByRole('button', { name: /1 new message/ })).toBeTruthy();
    box.scrollTop = 580;
    fireEvent.scroll(box);
    expect(screen.queryByRole('button', { name: /Jump to latest/ })).toBeNull();
  });
});

describe('Mark as unread in the list', () => {
  const conv = (id: string, name: string, unreadCount: number): Conversation =>
    ({
      id,
      type: 'GROUP',
      name,
      projectId: null,
      isArchived: false,
      lastMessageAt: new Date().toISOString(),
      createdAt: '2026-11-01T00:00:00Z',
      myRole: 'MEMBER',
      unreadCount,
      mutedUntil: null,
      hidden: false,
      lastReadMessageId: null,
      members: [{ userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' }],
      lastMessage: null,
    }) as Conversation;

  const mount = () => {
    requestFull.mockReset().mockImplementation(async (path: string) => ({ data: path.includes('archived=true') ? [] : [conv('g1', 'Read group', 0), conv('g2', 'Unread group', 3)], meta: null }));
    request.mockReset().mockResolvedValue({});
    return render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RealtimeContext.Provider value={{ bus: createEventBus(), connection: 'connected', chatUnread: 0 }}>
          <ConversationList />
        </RealtimeContext.Provider>
      </QueryClientProvider>,
    );
  };

  it('offers it on a read chat and sends the request', async () => {
    mount();
    await screen.findByText('Read group');
    fireEvent.click(screen.getByRole('button', { name: 'Options for Read group' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as unread' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/g1/unread', { method: 'POST', body: {} }));
  });

  it('does not offer it on a chat that is already unread, or the open chat', async () => {
    routeParams = { id: 'g1' };
    mount();
    await screen.findByText('Read group');
    fireEvent.click(screen.getByRole('button', { name: 'Options for Unread group' }));
    expect(screen.queryByRole('menuitem', { name: 'Mark as unread' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Options for Read group' }));
    const menu = within(screen.getByRole('button', { name: 'Options for Read group' }).closest('li')!).getByRole('menu');
    expect(within(menu).queryByRole('menuitem', { name: 'Mark as unread' })).toBeNull();
  });
});
