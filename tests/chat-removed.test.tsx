import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-151 / ADR 0030: a person removed from a group loses it at once in every open tab.

const push = vi.fn();
let routeParams: { id?: string } = {};
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useParams: () => routeParams, usePathname: () => '/chat' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationList } from '../src/components/chat/conversation-list';
import { api } from '../src/lib/api';
import { trackNotification } from '../src/lib/chat/forget';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';
import type { Conversation } from '../src/lib/chat/types';

const iso = (minsAgo: number) => new Date(Date.now() - minsAgo * 60_000).toISOString();
const conv = (id: string, name: string): Conversation => ({
  id,
  type: 'GROUP',
  name,
  projectId: null,
  isArchived: false,
  lastMessageAt: iso(10),
  createdAt: iso(1000),
  myRole: 'MEMBER',
  unreadCount: 0,
  mutedUntil: null,
  hidden: false,
  lastReadMessageId: null,
  members: [{ userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' }],
  lastMessage: null,
});

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;
const bus = createEventBus();
let removedOnServer = false;
const pushShown = { close: vi.fn() };
const otherPush = { close: vi.fn() };
const getNotifications = vi.fn(async ({ tag }: { tag: string }) => (tag === 'g1' ? [pushShown] : [otherPush]));

beforeEach(() => {
  push.mockReset();
  pushShown.close.mockReset();
  otherPush.close.mockReset();
  getNotifications.mockClear();
  routeParams = {};
  removedOnServer = false;
  window.localStorage.clear();
  requestFull.mockReset().mockImplementation(async (path: string) => ({
    data: path.includes('archived=true') ? [] : removedOnServer ? [conv('g2', 'Stays')] : [conv('g1', 'Leaving group'), conv('g2', 'Stays')],
    meta: null,
  }));
  request.mockReset().mockResolvedValue({});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ getNotifications }) },
  });
});
afterEach(cleanup);

const mount = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Things cached about the group in this tab: the chat itself, its shared items and stars, and search results.
  qc.setQueryData(['chat', 'conversation', 'g1'], conv('g1', 'Leaving group'));
  qc.setQueryData(['chat', 'shared', 'g1', 'media'], { pages: [] });
  qc.setQueryData(['chat', 'stars', 'g1'], new Set(['5']));
  qc.setQueryData(['chat', 'search', 'all', 'secret', {}, 20], { groups: [{ id: 'g1' }], people: [], messages: [], hasMoreMessages: false });
  qc.setQueryData(['chat', 'conversation', 'g2'], conv('g2', 'Stays'));
  render(
    <QueryClientProvider client={qc}>
      <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
        <ConversationList />
      </RealtimeContext.Provider>
    </QueryClientProvider>,
  );
  return qc;
};

const removed = () => {
  removedOnServer = true;
  act(() => bus.emit({ type: 'conversation', action: 'removed', conversationId: 'g1' }));
};

describe('removed from a group', () => {
  it('drops it from the list at once and closes the open chat to the empty state, saying nothing', async () => {
    routeParams = { id: 'g1' };
    mount();
    await screen.findByText('Leaving group');
    removed();
    expect(push).toHaveBeenCalledWith('/chat');
    await waitFor(() => expect(screen.queryByText('Leaving group')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/removed/i)).toBeNull();
    expect(screen.getByText('Stays')).toBeTruthy();
  });

  it('does not move away when another chat is open', async () => {
    routeParams = { id: 'g2' };
    mount();
    await screen.findByText('Leaving group');
    removed();
    await waitFor(() => expect(screen.queryByText('Leaving group')).toBeNull());
    expect(push).not.toHaveBeenCalled();
  });

  it('discards everything cached about it, its draft and its search results, and keeps the rest', async () => {
    window.localStorage.setItem('chat-draft:g1', 'half written');
    window.localStorage.setItem('chat-draft:g2', 'keep me');
    const qc = mount();
    await screen.findByText('Leaving group');
    removed();
    expect(qc.getQueryData(['chat', 'conversation', 'g1'])).toBeUndefined();
    expect(qc.getQueryData(['chat', 'shared', 'g1', 'media'])).toBeUndefined();
    expect(qc.getQueryData(['chat', 'stars', 'g1'])).toBeUndefined();
    expect(qc.getQueriesData({ queryKey: ['chat', 'search'] })).toEqual([]);
    expect(window.localStorage.getItem('chat-draft:g1')).toBeNull();
    expect(window.localStorage.getItem('chat-draft:g2')).toBe('keep me');
    expect(qc.getQueryData(['chat', 'conversation', 'g2'])).toBeTruthy();
  });

  it('closes the push and desktop notifications on screen for that chat only', async () => {
    const desktop = { close: vi.fn(), addEventListener: vi.fn() } as unknown as Notification;
    const otherDesktop = { close: vi.fn(), addEventListener: vi.fn() } as unknown as Notification;
    trackNotification('g1', desktop);
    trackNotification('g2', otherDesktop);
    mount();
    await screen.findByText('Leaving group');
    removed();
    expect(desktop.close).toHaveBeenCalled();
    expect(otherDesktop.close).not.toHaveBeenCalled();
    await waitFor(() => expect(pushShown.close).toHaveBeenCalled());
    expect(getNotifications).toHaveBeenCalledWith({ tag: 'g1' });
    expect(otherPush.close).not.toHaveBeenCalled();
  });
});
