import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push: vi.fn() }), useParams: () => ({}) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationList } from '../src/components/chat/conversation-list';
import { ConversationPane } from '../src/components/chat/conversation-pane';
import { api } from '../src/lib/api';
import type { Message } from '../src/lib/chat/messages';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;
const ANN = { id: 'ann', fullName: 'Ann Lee', employeeId: 'E1' };

const msg = (id: number, over: Partial<Message> = {}): Message => ({
  id: String(id),
  conversationId: 'c1',
  sender: ANN,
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
  ...over,
});

const base = {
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
    { userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' },
    { userId: 'ann', role: 'OWNER', fullName: 'Ann Lee', employeeId: 'E1' },
  ],
  lastMessage: null,
};

let starredIds: string[];
let starAnswer: () => unknown;
let starredPages: { items: unknown[]; nextBefore: string | null }[];
const bus = createEventBus();
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

beforeEach(() => {
  window.localStorage.clear();
  starredIds = ['2'];
  starAnswer = () => ({});
  starredPages = [];
  requestFull.mockReset().mockResolvedValue({ data: [], meta: null });
  request.mockReset().mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (path === '/conversations/c1') return base;
    if (path === '/conversations/c1/stars') return { messageIds: starredIds };
    if (path.endsWith('/star')) {
      const r = starAnswer();
      if (r instanceof Error) throw r;
      return r;
    }
    if (path.startsWith('/chat/starred')) return path.includes('before=') ? starredPages[1] : starredPages[0];
    if (path.endsWith('/pins')) return [];
    if (path.includes('/conversations/c1/messages') && opts?.method !== 'POST') return { messages: [msg(1), msg(2)], hasMoreBefore: false, hasMoreAfter: false };
    return {};
  });
});
afterEach(cleanup);

const mountPane = () =>
  render(
    <QueryClientProvider client={client()}>
      <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
        <ConversationPane id="c1" />
      </RealtimeContext.Provider>
    </QueryClientProvider>,
  );
const bubbleOf = async (text: string) => (await screen.findByText(text)).closest('.group') as HTMLElement;
const menuOf = async (text: string) => {
  const bubble = await bubbleOf(text);
  fireEvent.click(within(bubble).getByRole('button', { name: /Message options/ }));
  return within(bubble);
};
const stars = (method: string) => request.mock.calls.filter((c) => String(c[0]).endsWith('/star') && c[1]?.method === method);

describe('starring in a chat', () => {
  it('marks starred messages and offers Star on the others', async () => {
    mountPane();
    const starredBubble = await bubbleOf('message 2');
    await waitFor(() => expect(within(starredBubble).getByRole('img', { name: 'Starred' })).toBeTruthy());
    expect(within(await bubbleOf('message 1')).queryByRole('img', { name: 'Starred' })).toBeNull();
    const menu = await menuOf('message 1');
    expect(menu.getByRole('menuitem', { name: 'Star' })).toBeTruthy();
  });

  it('stars at once and sends the request', async () => {
    mountPane();
    const menu = await menuOf('message 1');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Star' }));
    await waitFor(() => expect(within(within(document.body).getByText('message 1').closest('.group') as HTMLElement).getByRole('img', { name: 'Starred' })).toBeTruthy());
    expect(stars('PUT').map((c) => c[0])).toEqual(['/messages/1/star']);
  });

  it('unstars from the menu', async () => {
    mountPane();
    await waitFor(async () => expect(within(await bubbleOf('message 2')).getByRole('img', { name: 'Starred' })).toBeTruthy());
    const menu = await menuOf('message 2');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Unstar' }));
    await waitFor(() => expect(stars('DELETE').map((c) => c[0])).toEqual(['/messages/2/star']));
    await waitFor(async () => expect(within(await bubbleOf('message 2')).queryByRole('img', { name: 'Starred' })).toBeNull());
  });

  it('puts the star back and says why when the server refuses', async () => {
    starAnswer = () => new Error('You can star up to 1000 messages');
    mountPane();
    const menu = await menuOf('message 1');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Star' }));
    expect(await screen.findByText('You can star up to 1000 messages')).toBeTruthy();
    await waitFor(async () => expect(within(await bubbleOf('message 1')).queryByRole('img', { name: 'Starred' })).toBeNull());
  });
});

describe('the starred view', () => {
  const item = (id: number, title: string, body: string, chat = 'c1') => ({ message: msg(id, { body }), conversation: { id: chat, type: 'GROUP', title } });
  const openView = async () => {
    render(
      <QueryClientProvider client={client()}>
        <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
          <ConversationList />
        </RealtimeContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Starred messages' }));
  };

  it('lists starred messages with their chat, links to the message, and loads more', async () => {
    starredPages = [
      { items: [item(9, 'Project 4402', 'call the client at 5')], nextBefore: '9' },
      { items: [item(4, 'Ops team', 'door code 1234', 'c2')], nextBefore: null },
    ];
    await openView();
    const list = await screen.findByRole('list', { name: 'Starred messages' });
    const first = within(list).getAllByRole('listitem')[0];
    expect(first.textContent).toContain('Project 4402');
    expect(first.textContent).toContain('call the client at 5');
    expect(first.textContent).toContain('Ann Lee');
    expect(within(first).getByRole('link', { name: 'Show' }).getAttribute('href')).toBe('/chat/c1?m=9');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Starred messages' })).getAllByRole('listitem')).toHaveLength(2));
    expect(request).toHaveBeenCalledWith('/chat/starred?before=9');
  });

  it('unstars from the view', async () => {
    starredPages = [{ items: [item(9, 'Project 4402', 'call the client at 5')], nextBefore: null }];
    await openView();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove star from message in Project 4402' }));
    await waitFor(() => expect(stars('DELETE').map((c) => c[0])).toEqual(['/messages/9/star']));
  });

  it('explains how to star when there is nothing yet, and when loading fails', async () => {
    starredPages = [{ items: [], nextBefore: null }];
    await openView();
    expect(await screen.findByText(/No starred messages yet/)).toBeTruthy();
    cleanup();
    request.mockImplementation(async (path: string) => {
      if (path.startsWith('/chat/starred')) throw new Error('no');
      return {};
    });
    await openView();
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
