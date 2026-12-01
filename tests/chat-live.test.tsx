import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
let routeParams: { id?: string } = {};
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useParams: () => routeParams, usePathname: () => '/chat', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ChatNotifier, EnableDesktopNotifications } from '../src/components/chat/chat-notifier';
import { ConversationPane } from '../src/components/chat/conversation-pane';
import { api } from '../src/lib/api';
import { seenBy, typingText, useTyping } from '../src/lib/chat/live';
import type { Message } from '../src/lib/chat/messages';
import { describeNotification } from '../src/lib/realtime/notifications';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const bus = createEventBus();
const MEMBERS = [
  { userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0', lastReadMessageId: null as string | null },
  { userId: 'ann', role: 'OWNER', fullName: 'Ann Lee', employeeId: 'E1', lastReadMessageId: null as string | null },
  { userId: 'bo', role: 'MEMBER', fullName: 'Bo Anders', employeeId: 'E2', lastReadMessageId: null as string | null },
];
const conv = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  type: 'GROUP',
  name: 'Team chat',
  projectId: null,
  isArchived: false,
  lastMessageAt: null,
  createdAt: '2026-11-01T00:00:00Z',
  myRole: 'MEMBER',
  unreadCount: 0,
  mutedUntil: null as string | null,
  hidden: false,
  lastReadMessageId: null,
  members: MEMBERS.map((m) => ({ ...m })),
  lastMessage: null,
  ...over,
});
const msg = (id: number, mine = false, over: Partial<Message> = {}): Message => ({
  id: String(id),
  conversationId: 'c1',
  sender: mine ? { id: 'me', fullName: 'Me Myself', employeeId: 'E0' } : { id: 'ann', fullName: 'Ann Lee', employeeId: 'E1' },
  type: 'TEXT',
  body: `message ${id}`,
  replyToId: null,
  replyTo: null,
  mentionIds: [],
  clientId: `s${id}`,
  editedAt: null,
  deleted: false,
  deletedAt: null,
  deletedById: null,
  deletedByAdmin: false,
  reactions: [],
  pinned: false,
  attachments: [],
  createdAt: new Date(Date.UTC(2026, 10, 27, 8, id % 60)).toISOString(),
  ...over,
});

let conversation: ReturnType<typeof conv>;
let messages: Message[];
let online: string[];

beforeEach(() => {
  push.mockReset();
  routeParams = {};
  window.localStorage.clear();
  conversation = conv();
  messages = [msg(1), msg(2, true), msg(3, true)];
  online = [];
  request.mockReset();
  request.mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (path === '/conversations/c1') return conversation;
    if (path.endsWith('/pins')) return [];
    if (path.endsWith('/presence')) return { online };
    if (path.endsWith('/typing')) return { sent: 1 };
    if (path.includes('/conversations/c1/messages') && opts?.method !== 'POST') return { messages, hasMoreBefore: false, hasMoreAfter: false };
    return {};
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const withProviders = (ui: React.ReactNode, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }), toast?: (t: string, h?: string) => void) =>
  render(
    <QueryClientProvider client={qc}>
      <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0, toast }}>{ui}</RealtimeContext.Provider>
    </QueryClientProvider>,
  );

describe('typing', () => {
  it('words the line for one, two and many people', () => {
    expect(typingText([])).toBe('');
    expect(typingText(['Ann'])).toBe('Ann is typing…');
    expect(typingText(['Ann', 'Bo'])).toBe('Ann and Bo are typing…');
    expect(typingText(['Ann', 'Bo', 'Cy'])).toBe('3 people are typing…');
  });

  function Probe() {
    const names = useTyping('c1', 'me', [
      { userId: 'me', fullName: 'Me Myself' },
      { userId: 'ann', fullName: 'Ann Lee' },
      { userId: 'bo', fullName: 'Bo Anders' },
    ]);
    return <p data-testid="typing">{names.join(',')}</p>;
  }

  it('shows who is typing, drops them 3.5 seconds after their last signal, and ignores me and other chats', () => {
    vi.useFakeTimers();
    withProviders(<Probe />);
    const shown = () => screen.getByTestId('typing').textContent;
    act(() => bus.emit({ type: 'typing', conversationId: 'c1', userId: 'ann' }));
    expect(shown()).toBe('Ann');
    act(() => bus.emit({ type: 'typing', conversationId: 'c1', userId: 'me' }));
    act(() => bus.emit({ type: 'typing', conversationId: 'other', userId: 'bo' }));
    expect(shown()).toBe('Ann');
    act(() => void vi.advanceTimersByTime(2000));
    act(() => bus.emit({ type: 'typing', conversationId: 'c1', userId: 'bo' }));
    expect(shown()).toBe('Ann,Bo');
    act(() => void vi.advanceTimersByTime(1600)); // Ann's 3.5 seconds are up, Bo's are not
    expect(shown()).toBe('Bo');
    act(() => void vi.advanceTimersByTime(2000));
    expect(shown()).toBe('');
  });

  it('stops showing someone as soon as their message arrives', () => {
    withProviders(<Probe />);
    act(() => bus.emit({ type: 'typing', conversationId: 'c1', userId: 'ann' }));
    expect(screen.getByTestId('typing').textContent).toBe('Ann');
    act(() => bus.emit({ type: 'message', action: 'new', conversationId: 'c1', message: msg(9) }));
    expect(screen.getByTestId('typing').textContent).toBe('');
  });

  it('tells the others while I type, but only every 3 seconds', async () => {
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    withProviders(<ConversationPane id="c1" />);
    await screen.findByText('message 1');
    const box = screen.getByLabelText('Message');
    const typings = () => request.mock.calls.filter((c) => String(c[0]).endsWith('/typing')).length;
    fireEvent.change(box, { target: { value: 'h' } });
    fireEvent.change(box, { target: { value: 'he' } });
    expect(typings()).toBe(1);
    now += 3100;
    fireEvent.change(box, { target: { value: 'hel' } });
    expect(typings()).toBe(2);
    fireEvent.change(box, { target: { value: '' } }); // clearing the box says nothing
    expect(typings()).toBe(2);
  });

  it('shows the line just above the message box, and the header keeps its member line', async () => {
    withProviders(<ConversationPane id="c1" />);
    await screen.findByText('message 1');
    act(() => bus.emit({ type: 'typing', conversationId: 'c1', userId: 'ann' }));
    const line = screen.getByText('Ann is typing…');
    expect(line.closest('header')).toBeNull();
    // It sits in the same block as the message box.
    expect(line.closest('div.relative')?.querySelector('textarea')).toBeTruthy();
    expect(screen.getByText('Ann Lee, Bo Anders, You')).toBeTruthy();
  });

  // ADR 0030 replaced 'says just "typing…" in a one-to-one chat': a two-person group still names who types.
  it('names who is typing even in a two-person group', async () => {
    conversation = conv({ members: MEMBERS.slice(0, 2) });
    withProviders(<ConversationPane id="c1" />);
    await screen.findByText('message 1');
    act(() => bus.emit({ type: 'typing', conversationId: 'c1', userId: 'ann' }));
    expect(screen.getByText('Ann is typing…')).toBeTruthy();
    expect(screen.queryByText('typing…')).toBeNull();
  });
});

describe('online', () => {
  // ADR 0030 replaced the one-to-one "online" line: every chat is a group and shows a count.
  it('shows a count of who is online in a group, even a two-person one', async () => {
    conversation = conv({ members: MEMBERS.slice(0, 2) });
    online = ['ann'];
    withProviders(<ConversationPane id="c1" />);
    expect(await screen.findByText(/· 1 online/)).toBeTruthy();
    cleanup();
    conversation = conv();
    online = ['ann', 'bo'];
    withProviders(<ConversationPane id="c1" />);
    expect(await screen.findByText('Ann Lee, Bo Anders, You')).toBeTruthy();
    expect(await screen.findByText(/· 2 online/)).toBeTruthy();
  });

  it('shows nothing extra when nobody is online', async () => {
    withProviders(<ConversationPane id="c1" />);
    expect(await screen.findByText('Ann Lee, Bo Anders, You')).toBeTruthy();
    expect(screen.queryByText(/online/)).toBeNull();
  });
});

describe('seen by', () => {
  it('works out who has read past a message', () => {
    const readers = { me: '5', ann: '3', bo: '1' };
    expect(seenBy('3', readers, 'me').sort()).toEqual(['ann']);
    expect(seenBy('1', readers, 'me').sort()).toEqual(['ann', 'bo']);
    expect(seenBy('4', readers, 'me')).toEqual([]);
  });

  // ADR 0030 replaced the one-to-one double tick: in a group a read shows as "Seen by", the tick stays single.
  it('keeps a single tick in a two-person group and moves "Seen by" when the other person reads', async () => {
    conversation = conv({ members: [MEMBERS[0], { ...MEMBERS[1], lastReadMessageId: '2' }] });
    withProviders(<ConversationPane id="c1" />);
    await screen.findByText('message 3');
    expect(screen.queryByLabelText('Seen')).toBeNull();
    expect(screen.getByText(/Seen by Ann/)).toBeTruthy();
    act(() => bus.emit({ type: 'read', conversationId: 'c1', userId: 'ann', lastReadMessageId: '3' }));
    expect(screen.queryByLabelText('Seen')).toBeNull();
    expect(screen.getAllByText(/Seen by Ann/)).toHaveLength(1);
  });

  it('shows "Seen by" once, under my newest message that someone has read, in a group', async () => {
    conversation = conv({ members: [MEMBERS[0], { ...MEMBERS[1], lastReadMessageId: '2' }, { ...MEMBERS[2], lastReadMessageId: '1' }] });
    withProviders(<ConversationPane id="c1" />);
    await screen.findByText('message 3');
    expect(screen.getAllByText(/^Seen by/)).toHaveLength(1);
    expect(screen.getByText('Seen by Ann')).toBeTruthy(); // Bo read only message 1, which is not mine
    act(() => bus.emit({ type: 'read', conversationId: 'c1', userId: 'bo', lastReadMessageId: '3' }));
    expect(screen.getByText('Seen by Bo')).toBeTruthy(); // it moves to message 3; Ann is still on 2, so only Bo
    expect(screen.queryByText('Seen by Ann')).toBeNull();
    expect(screen.getAllByText(/^Seen by/)).toHaveLength(1);
  });

  it('never moves a read position backwards', async () => {
    conversation = conv({ members: [MEMBERS[0], { ...MEMBERS[1], lastReadMessageId: '3' }, MEMBERS[2]] });
    withProviders(<ConversationPane id="c1" />);
    await screen.findByText('message 3');
    act(() => bus.emit({ type: 'read', conversationId: 'c1', userId: 'ann', lastReadMessageId: '1' }));
    expect(screen.getByText('Seen by Ann')).toBeTruthy();
  });
});

describe('notifications', () => {
  const focus = (visible: boolean, focused: boolean) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') });
    vi.spyOn(document, 'hasFocus').mockReturnValue(focused);
  };
  const permission = (p: string) => vi.stubGlobal('Notification', Object.assign(function () {}, { permission: p, requestPermission: vi.fn(async () => 'granted') }));
  const incoming = (cid: string, over: { mentionIds?: string[]; sender?: string; body?: string | null } = {}) => ({
    type: 'message',
    action: 'new',
    conversationId: cid,
    message: { sender: { id: over.sender ?? 'ann', fullName: 'Ann Lee' }, body: over.body === undefined ? 'hello team' : over.body, mentionIds: over.mentionIds ?? [] },
  });
  const run = async (event: Record<string, unknown>, c = conv()) => {
    const qc = new QueryClient();
    qc.setQueryData(['chat', 'conversations', 'active'], [c]);
    const toast = vi.fn();
    const show = vi.fn();
    const beep = vi.fn();
    withProviders(<ChatNotifier show={show} beep={beep} />, qc, toast);
    act(() => bus.emit(event as { type: string }));
    await new Promise((r) => setTimeout(r, 20));
    return { toast, show, beep };
  };

  it('shows an in-app notice, with a sound, for a chat that is not open', async () => {
    focus(true, true);
    permission('granted');
    const { toast, show, beep } = await run(incoming('c1'));
    expect(toast).toHaveBeenCalledWith('Team chat · Ann Lee: hello team', '/chat/c1');
    expect(beep).toHaveBeenCalled();
    expect(show).not.toHaveBeenCalled();
  });

  it('shows a desktop notification when the portal is not in front, and opens the chat when clicked', async () => {
    focus(false, false);
    permission('granted');
    const { toast, show } = await run(incoming('c1'));
    expect(toast).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith('Team chat', { body: 'Ann Lee: hello team', tag: 'c1' }, expect.any(Function));
    show.mock.calls[0][2]();
    expect(push).toHaveBeenCalledWith('/chat/c1');
  });

  it('stays quiet when the chat is open and in front, my own message, or no permission was given', async () => {
    focus(true, true);
    permission('granted');
    routeParams = { id: 'c1' };
    expect((await run(incoming('c1'))).toast).not.toHaveBeenCalled();
    cleanup();
    routeParams = {};
    const own = await run(incoming('c1', { sender: 'me' }));
    expect(own.toast).not.toHaveBeenCalled();
    cleanup();
    focus(false, false);
    permission('default');
    expect((await run(incoming('c1'))).show).not.toHaveBeenCalled();
  });

  it('notifies for the open chat when the window is not in front', async () => {
    focus(true, false);
    permission('granted');
    routeParams = { id: 'c1' };
    expect((await run(incoming('c1'))).show).toHaveBeenCalled();
  });

  it('keeps a muted chat silent, except for a mention', async () => {
    focus(false, false);
    permission('granted');
    const muted = conv({ mutedUntil: '9999-12-31T00:00:00.000Z' });
    expect((await run(incoming('c1'), muted)).show).not.toHaveBeenCalled();
    cleanup();
    expect((await run(incoming('c1', { mentionIds: ['me'] }), muted)).show).toHaveBeenCalled();
  });

  it('leaves the in-app notice for a mention to the mention notification itself', async () => {
    focus(true, true);
    permission('granted');
    const r = await run(incoming('c1', { mentionIds: ['me'] }));
    expect(r.toast).not.toHaveBeenCalled();
    expect(r.beep).not.toHaveBeenCalled();
  });

  it('describes a file with no text, and a mention notification', async () => {
    focus(true, true);
    const r = await run(incoming('c1', { body: null }));
    expect(r.toast).toHaveBeenCalledWith('Team chat · Ann Lee: Sent a file', '/chat/c1');
    expect(describeNotification({ type: 'CHAT_MENTION', payload: { senderName: 'Ann Lee', preview: 'hi @Me' } })).toBe('Ann Lee mentioned you: hi @Me');
  });

  it('asks for permission only when the person clicks, and only if it has not been decided', async () => {
    const ask = vi.fn(async () => 'granted' as NotificationPermission);
    vi.stubGlobal('Notification', Object.assign(function () {}, { permission: 'default', requestPermission: ask }));
    render(<EnableDesktopNotifications />);
    expect(ask).not.toHaveBeenCalled(); // never on load
    fireEvent.click(screen.getByRole('button', { name: 'Turn on desktop notifications' }));
    expect(ask).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('button', { name: /desktop notifications/ })).toBeNull());
    cleanup();
    vi.stubGlobal('Notification', Object.assign(function () {}, { permission: 'denied', requestPermission: ask }));
    render(<EnableDesktopNotifications />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
