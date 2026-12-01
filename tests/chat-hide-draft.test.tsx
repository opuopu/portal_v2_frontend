import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
let routeParams: { id?: string } = {};
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useParams: () => routeParams, usePathname: () => '/chat' }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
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

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;
const bus = createEventBus();

beforeEach(() => {
  window.localStorage.clear();
  routeParams = {};
  requestFull.mockReset().mockImplementation(async (path: string) => ({
    data: path.includes('archived=true') ? [] : [conv({ id: 'g1', name: 'Group one' }), conv({ id: 'p1', type: 'PROJECT', name: 'Project one' })],
    meta: null,
  }));
  request.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
        <ConversationList />
      </RealtimeContext.Provider>
    </QueryClientProvider>,
  );

describe('row menu and drafts in the list', () => {
  // ADR 0030: hiding was for one-to-one chats, which are gone. No row offers it any more.
  it('offers no Hide chat on a group or a project group', async () => {
    mount();
    await screen.findByText('Group one');
    for (const name of ['Group one', 'Project one']) {
      fireEvent.click(screen.getByRole('button', { name: `Options for ${name}` }));
      expect(screen.queryByRole('menuitem', { name: 'Hide chat' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: `Options for ${name}` }));
    }
    expect(request).not.toHaveBeenCalledWith(expect.stringContaining('/hide'), expect.anything());
  });

  it('shows an unsent draft in place of the preview', async () => {
    window.localStorage.setItem('chat-draft:g1', 'half written');
    mount();
    await screen.findByText('Group one');
    const row = screen.getByRole('link', { name: /Group one/ });
    expect(within(row).getByText('Draft:')).toBeTruthy();
    expect(within(row).getByText('half written')).toBeTruthy();
  });

  it('does not show a draft in the chat that is open', async () => {
    window.localStorage.setItem('chat-draft:g1', 'half written');
    routeParams = { id: 'g1' };
    mount();
    await screen.findByText('Group one');
    expect(screen.queryByText('half written')).toBeNull();
  });

  it('still lists chats when storage is blocked', async () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    mount();
    await screen.findByText('Group one');
    expect(screen.getAllByText('Ann: hello there', { exact: false }).length).toBeGreaterThan(0);
    spy.mockRestore();
  });
});
