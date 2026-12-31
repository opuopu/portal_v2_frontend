import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationPane } from '../src/components/chat/conversation-pane';
import { api } from '../src/lib/api';
import { compareIds, initialState, mergeMessages, reducer, type Message } from '../src/lib/chat/messages';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;

const msg = (id: number, over: Partial<Message> = {}): Message => ({
  id: String(id),
  conversationId: 'c1',
  sender: { id: 'ann', fullName: 'Ann Lee', employeeId: 'E1' },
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

describe('merging', () => {
  it('orders ids as numbers even when the strings differ in length', () => {
    expect(compareIds('9', '10')).toBeLessThan(0);
    expect(compareIds('100', '99')).toBeGreaterThan(0);
    expect(compareIds('7', '7')).toBe(0);
  });

  it('adds by id, replaces an edited copy and never duplicates', () => {
    let s = mergeMessages(initialState, [msg(10), msg(9)]);
    s = mergeMessages(s, [msg(10, { body: 'edited', editedAt: '2026-11-27T09:00:00Z' }), msg(11)]);
    expect(s.items.map((m) => m.id)).toEqual(['9', '10', '11']);
    expect(s.items[1].body).toBe('edited');
  });

  it('drops the pending copy when the server confirms it, in any order', () => {
    const pending = { clientId: 'abc', body: 'hi', status: 'sending' as const, createdAt: new Date().toISOString() };
    let s = reducer(initialState, { type: 'addPending', pending });
    s = reducer(s, { type: 'addPending', pending });
    expect(s.pending).toHaveLength(1);
    s = reducer(s, { type: 'merge', messages: [msg(5, { clientId: 'abc', body: 'hi' })] });
    expect(s.pending).toHaveLength(0);
    // The echo arriving a second time changes nothing.
    s = reducer(s, { type: 'merge', messages: [msg(5, { clientId: 'abc', body: 'hi' })] });
    expect(s.items).toHaveLength(1);
  });

  it('keeps a failed message and moves it back to sending on retry', () => {
    const pending = { clientId: 'x', body: 'keep me', status: 'sending' as const, createdAt: new Date().toISOString() };
    let s = reducer(initialState, { type: 'addPending', pending });
    s = reducer(s, { type: 'pendingFailed', clientId: 'x' });
    expect(s.pending[0]).toMatchObject({ status: 'failed', body: 'keep me' });
    s = reducer(s, { type: 'pendingSending', clientId: 'x' });
    expect(s.pending[0].status).toBe('sending');
  });

  it('applies reactions and pins by message id', () => {
    let s = mergeMessages(initialState, [msg(1)]);
    s = reducer(s, { type: 'reaction', messageId: '1', userId: 'a', emoji: 'heart', active: true });
    s = reducer(s, { type: 'reaction', messageId: '1', userId: 'b', emoji: 'heart', active: true });
    expect(s.items[0].reactions).toEqual([{ emoji: 'heart', count: 2, userIds: ['a', 'b'] }]);
    s = reducer(s, { type: 'reaction', messageId: '1', userId: 'a', emoji: 'heart', active: false });
    s = reducer(s, { type: 'reaction', messageId: '1', userId: 'b', emoji: 'heart', active: false });
    expect(s.items[0].reactions).toEqual([]);
    s = reducer(s, { type: 'pin', messageId: '1', pinned: true });
    expect(s.items[0].pinned).toBe(true);
  });
});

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
    { userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' },
    { userId: 'ann', role: 'OWNER', fullName: 'Ann Lee', employeeId: 'E1' },
  ],
  lastMessage: null,
};

type Handler = (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => unknown;
let page: { messages: Message[]; hasMoreBefore: boolean; hasMoreAfter: boolean };
let onSend: Handler;
let extra: Handler | null;
let pins: Message[] = [];
const bus = createEventBus();

beforeEach(() => {
  window.localStorage.clear();
  page = { messages: [msg(1), msg(2)], hasMoreBefore: false, hasMoreAfter: false };
  onSend = (_p, opts) => msg(100, { clientId: String(opts?.body?.clientId), body: String(opts?.body?.body), sender: { id: 'me', fullName: 'Me Myself', employeeId: 'E0' } });
  extra = null;
  pins = [];
  request.mockReset();
  request.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
    if (extra) {
      const r = extra(path, opts);
      if (r !== undefined) return r;
    }
    if (path === '/conversations/c1') return conversation;
    if (path.endsWith('/pins')) return pins;
    if (path.endsWith('/read')) return {};
    if (path.includes('/messages') && opts?.method === 'POST') return onSend(path, opts);
    if (path.includes('/messages')) return page;
    return {};
  });
});
afterEach(cleanup);

const mount = (connection: 'connected' | 'connecting' | 'disconnected' = 'connected') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <RealtimeContext.Provider value={{ bus, connection, chatUnread: 0 }}>
        <ConversationPane id="c1" />
      </RealtimeContext.Provider>
    </QueryClientProvider>,
  );
};
const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const enter = () => fireEvent.keyDown(box(), { key: 'Enter' });
const posts = () => request.mock.calls.filter((c) => c[0] === '/conversations/c1/messages' && c[1]?.method === 'POST');

describe('opening a conversation', () => {
  it('shows the messages oldest first with the sender, and marks them read', async () => {
    mount();
    await screen.findByText('message 2');
    const log = screen.getByRole('log', { name: 'Messages' });
    expect(within(log).getAllByText(/^message \d$/).map((n) => n.textContent)).toEqual(['message 1', 'message 2']);
    expect(within(log).getAllByText('Ann Lee')).toHaveLength(1); // the name shows once for a run
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1/read', { method: 'POST', body: {} }));
  });

  it('says so when there is nothing yet, and when loading fails', async () => {
    page = { messages: [], hasMoreBefore: false, hasMoreAfter: false };
    mount();
    expect(await screen.findByText(/No messages yet/)).toBeTruthy();
    cleanup();
    extra = (p) => {
      if (p.includes('/messages?')) throw new Error('down');
    };
    mount();
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load messages');
  });

  it('shows a deleted message as a placeholder and links safely', async () => {
    page.messages = [
      msg(1, { deleted: true, body: null, deletedAt: '2026-11-27T09:00:00Z' }),
      msg(2, { deleted: true, body: null, deletedByAdmin: true }),
      msg(3, { body: 'see https://example.com/a?b=1, ok <script>alert(1)</script>' }),
    ];
    mount();
    expect(await screen.findByText('This message was deleted')).toBeTruthy();
    expect(screen.getByText('This message was deleted by an admin')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'https://example.com/a?b=1' });
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(link.getAttribute('href')).toBe('https://example.com/a?b=1');
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeTruthy();
  });
});

describe('sending', () => {
  it('shows the message at once as sending, then confirms it without a copy', async () => {
    let finish: (m: unknown) => void = () => {};
    onSend = (_p, opts) => new Promise((resolve) => (finish = () => resolve(msg(100, { clientId: String(opts?.body?.clientId), body: 'hello world', sender: { id: 'me', fullName: 'Me Myself', employeeId: 'E0' } }))));
    mount();
    await screen.findByText('message 2');
    type('hello world');
    enter();
    expect(screen.getByText('hello world')).toBeTruthy();
    expect(screen.getByText('Sending…')).toBeTruthy();
    expect(box().value).toBe('');
    await act(async () => finish(null));
    await waitFor(() => expect(screen.queryByText('Sending…')).toBeNull());
    expect(screen.getAllByText('hello world')).toHaveLength(1);
    expect(posts()).toHaveLength(1);
    expect(posts()[0][1].body).toMatchObject({ body: 'hello world' });
    expect(String(posts()[0][1].body.clientId).length).toBeGreaterThanOrEqual(16);
  });

  it('Enter sends, Shift+Enter does not, and an empty box sends nothing', async () => {
    mount();
    await screen.findByText('message 2');
    type('line one');
    fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true });
    expect(posts()).toHaveLength(0);
    enter();
    await waitFor(() => expect(posts()).toHaveLength(1));
    type('   ');
    enter();
    expect(posts()).toHaveLength(1);
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps a message that failed, and a retry reuses the same key so nothing doubles', async () => {
    let fail = true;
    onSend = (_p, opts) => {
      if (fail) throw new Error('offline');
      return msg(100, { clientId: String(opts?.body?.clientId), body: 'keep this', sender: { id: 'me', fullName: 'Me Myself', employeeId: 'E0' } });
    };
    mount();
    await screen.findByText('message 2');
    type('keep this');
    enter();
    expect((await screen.findByRole('alert', { name: '' })).textContent).toContain('Not sent');
    expect(screen.getByText('keep this')).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText('Not sent')).toBeNull());
    expect(screen.getAllByText('keep this')).toHaveLength(1);
    expect(posts()).toHaveLength(2);
    expect(posts()[1][1].body.clientId).toBe(posts()[0][1].body.clientId);
  });

  it('lets a failed message be discarded', async () => {
    onSend = () => {
      throw new Error('offline');
    };
    mount();
    await screen.findByText('message 2');
    type('drop me');
    enter();
    await screen.findByText('Not sent');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.queryByText('drop me')).toBeNull();
  });

  it('shows one copy when the pushed echo arrives before the reply to the send', async () => {
    let finish: () => void = () => {};
    let sentKey = '';
    onSend = (_p, opts) =>
      new Promise((resolve) => {
        sentKey = String(opts?.body?.clientId);
        finish = () => resolve(msg(100, { clientId: sentKey, body: 'echo test', sender: { id: 'me', fullName: 'Me Myself', employeeId: 'E0' } }));
      });
    mount();
    await screen.findByText('message 2');
    type('echo test');
    enter();
    await waitFor(() => expect(sentKey).not.toBe(''));
    act(() => bus.emit({ type: 'message', action: 'new', conversationId: 'c1', message: msg(100, { clientId: sentKey, body: 'echo test', sender: { id: 'me', fullName: 'Me Myself', employeeId: 'E0' } }) }));
    expect(screen.getAllByText('echo test')).toHaveLength(1);
    expect(screen.queryByText('Sending…')).toBeNull();
    await act(async () => finish());
    expect(screen.getAllByText('echo test')).toHaveLength(1);
  });

  it('refuses a message over 4,000 characters', async () => {
    mount();
    await screen.findByText('message 2');
    type('x'.repeat(4001));
    expect(screen.getByText('1 characters too many')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('live and catching up', () => {
  it('adds a pushed message from someone else, and applies an edit and a delete', async () => {
    mount();
    await screen.findByText('message 2');
    act(() => bus.emit({ type: 'message', action: 'new', conversationId: 'c1', message: msg(3, { body: 'pushed' }) }));
    expect(screen.getByText('pushed')).toBeTruthy();
    act(() => bus.emit({ type: 'message', action: 'edited', conversationId: 'c1', message: msg(3, { body: 'pushed again', editedAt: '2026-11-27T10:00:00Z' }) }));
    expect(screen.getByText('pushed again')).toBeTruthy();
    expect(screen.getByText('edited')).toBeTruthy();
    act(() => bus.emit({ type: 'message', action: 'deleted', conversationId: 'c1', message: msg(3, { deleted: true, body: null }) }));
    expect(screen.queryByText('pushed again')).toBeNull();
    expect(screen.getByText('This message was deleted')).toBeTruthy();
  });

  it('ignores events for another conversation', async () => {
    mount();
    await screen.findByText('message 2');
    act(() => bus.emit({ type: 'message', action: 'new', conversationId: 'other', message: msg(9, { body: 'elsewhere', conversationId: 'other' }) }));
    expect(screen.queryByText('elsewhere')).toBeNull();
  });

  it('fetches what was missed after a reconnect, by id, and merges without duplicates', async () => {
    mount();
    await screen.findByText('message 2');
    extra = (p) => {
      if (p.includes('after=2')) return { messages: [msg(2), msg(3, { body: 'missed one' }), msg(4, { body: 'missed two' })], hasMoreBefore: false, hasMoreAfter: false };
      if (p.includes('changedSince=')) return { messages: [msg(1, { body: 'message 1 (edited)', editedAt: '2026-11-27T10:00:00Z' })], hasMoreBefore: false, hasMoreAfter: false };
    };
    act(() => bus.emit({ type: 'reconnected' }));
    expect(await screen.findByText('missed two')).toBeTruthy();
    expect(screen.getByText('missed one')).toBeTruthy();
    expect(screen.getAllByText('message 2')).toHaveLength(1);
    expect(screen.getByText('message 1 (edited)')).toBeTruthy();
  });

  it('loads the newest messages again when more changes were missed than one answer holds', async () => {
    mount();
    await screen.findByText('message 2');
    extra = (p) => {
      if (p.includes('after=2')) return { messages: [], hasMoreBefore: false, hasMoreAfter: false };
      if (p.includes('changedSince=')) return { messages: [], hasMoreBefore: false, hasMoreAfter: true };
      if (p.includes('limit=') && !p.includes('after=')) return { messages: [msg(5, { body: 'reloaded latest' })], hasMoreBefore: true, hasMoreAfter: false };
    };
    act(() => bus.emit({ type: 'reconnected' }));
    expect(await screen.findByText('reloaded latest')).toBeTruthy();
  });

  it('shows a banner while the connection is down', async () => {
    mount('disconnected');
    await screen.findByText('message 2');
    expect(screen.getByText(/^Offline\./)).toBeTruthy();
  });
});

describe('history', () => {
  it('loads earlier messages above, keeping the newest where they are', async () => {
    page = { messages: [msg(51), msg(52)], hasMoreBefore: true, hasMoreAfter: false };
    mount();
    await screen.findByText('message 52');
    extra = (p) => {
      if (p.includes('before=51')) return { messages: [msg(49), msg(50)], hasMoreBefore: false, hasMoreAfter: false };
    };
    fireEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }));
    await screen.findByText('message 49');
    const order = within(screen.getByRole('log')).getAllByText(/^message \d+$/).map((n) => n.textContent);
    expect(order).toEqual(['message 49', 'message 50', 'message 51', 'message 52']);
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).toBeNull();
  });
});

describe('drafts', () => {
  it('keeps unsent text per conversation and clears it when sent', async () => {
    const first = mount();
    await screen.findByText('message 2');
    type('half written');
    expect(window.localStorage.getItem('chat-draft:c1')).toBe('half written');
    first.unmount();
    mount();
    await screen.findByText('message 2');
    expect(box().value).toBe('half written');
    enter();
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(window.localStorage.getItem('chat-draft:c1')).toBeNull();
  });

  it('still works when storage is blocked', async () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    mount();
    await screen.findByText('message 2');
    type('no storage');
    enter();
    await waitFor(() => expect(posts()).toHaveLength(1));
    spy.mockRestore();
  });
});

describe('first unread', () => {
  it('offers a jump to the first unread message and marks the divider', async () => {
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = vi.fn();
    const unread = { ...conversation, unreadCount: 2, lastReadMessageId: '1' };
    extra = (p) => (p === '/conversations/c1' ? unread : undefined);
    mount();
    await screen.findByText('message 2');
    expect(screen.getByText(/[0-9]+ unread messages?/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Jump to first unread' }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    Element.prototype.scrollIntoView = original;
  });
});
