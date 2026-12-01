import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationPane } from '../src/components/chat/conversation-pane';
import { api } from '../src/lib/api';
import type { Message } from '../src/lib/chat/messages';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const ME = { id: 'me', fullName: 'Me Myself', employeeId: 'E0' };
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
    { userId: 'bo', role: 'MEMBER', fullName: 'Bo Anders', employeeId: 'E2' },
  ],
  lastMessage: null,
};

type Call = { method?: string; body?: Record<string, unknown> };
let messages: Message[];
let role: string;
let pins: Message[];
let answer: (path: string, opts?: Call) => unknown;
const bus = createEventBus();

beforeEach(() => {
  window.localStorage.clear();
  role = 'MEMBER';
  pins = [];
  messages = [msg(1), msg(2, { sender: ME, body: 'my own words' })];
  answer = () => undefined;
  request.mockReset();
  request.mockImplementation(async (path: string, opts?: Call) => {
    const r = answer(path, opts);
    if (r instanceof Error) throw r;
    if (r !== undefined) return r;
    if (path === '/conversations/c1') return { ...base, myRole: role };
    if (path.endsWith('/pins')) return pins;
    if (path.endsWith('/read')) return {};
    if (path === '/conversations/c1/messages' && opts?.method === 'POST') return msg(50, { sender: ME, clientId: String(opts.body?.clientId), body: String(opts.body?.body), replyToId: (opts.body?.replyToId as string) ?? null });
    if (path.includes('/conversations/c1/messages')) return { messages, hasMoreBefore: false, hasMoreAfter: false };
    return {};
  });
});
afterEach(cleanup);

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
        <ConversationPane id="c1" />
      </RealtimeContext.Provider>
    </QueryClientProvider>,
  );

const openMenuFor = async (text: string) => {
  const bubble = (await screen.findByText(text)).closest('.group') as HTMLElement;
  fireEvent.click(within(bubble).getByRole('button', { name: /Message options/ }));
  return within(bubble);
};
const calls = (method: string, part: string) => request.mock.calls.filter((c) => c[1]?.method === method && String(c[0]).includes(part));
const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement;

describe('edit', () => {
  it('lets me edit my own message inline and shows "edited"', async () => {
    answer = (p, o) => (o?.method === 'PATCH' ? msg(2, { sender: ME, body: 'better words', editedAt: '2026-11-27T10:00:00Z' }) : undefined);
    mount();
    const menu = await openMenuFor('my own words');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Edit' }));
    const field = screen.getByLabelText('Edit message') as HTMLTextAreaElement;
    expect(field.value).toBe('my own words');
    fireEvent.change(field, { target: { value: 'better words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('better words')).toBeTruthy();
    expect(screen.getByText('edited')).toBeTruthy();
    expect(calls('PATCH', '/messages/2')[0][1].body).toEqual({ body: 'better words', mentionIds: [] });
  });

  it("offers no Edit on someone else's message, even to an Owner", async () => {
    role = 'OWNER';
    mount();
    const menu = await openMenuFor('message 1');
    expect(menu.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
  });

  it('keeps the editor open and shows the error when the save fails', async () => {
    answer = (p, o) => (o?.method === 'PATCH' ? new Error('You are not allowed to do this') : undefined);
    mount();
    const menu = await openMenuFor('my own words');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Edit message'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toContain('not allowed');
    expect(screen.getByLabelText('Edit message')).toBeTruthy();
  });
});

describe('delete', () => {
  it('asks first, then leaves a placeholder', async () => {
    answer = (p, o) => (o?.method === 'DELETE' && p === '/messages/2' ? msg(2, { sender: ME, deleted: true, body: null, deletedById: 'me' }) : undefined);
    mount();
    const menu = await openMenuFor('my own words');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    expect(screen.getByRole('alertdialog', { name: 'Delete this message?' })).toBeTruthy();
    expect(calls('DELETE', '/messages/2')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Delete for everyone' }));
    expect(await screen.findByText('This message was deleted')).toBeTruthy();
    expect(screen.queryByText('my own words')).toBeNull();
  });

  it('can be cancelled', async () => {
    mount();
    const menu = await openMenuFor('my own words');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('my own words')).toBeTruthy();
    expect(calls('DELETE', '/messages/2')).toHaveLength(0);
  });

  it("lets an Admin delete another person's message, shown as an admin delete; a Member cannot", async () => {
    answer = (p, o) => (o?.method === 'DELETE' && p === '/messages/1' ? msg(1, { deleted: true, body: null, deletedByAdmin: true, deletedById: 'me' }) : undefined);
    role = 'ADMIN';
    mount();
    const menu = await openMenuFor('message 1');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete for everyone' }));
    expect(await screen.findByText('This message was deleted by an admin')).toBeTruthy();
    cleanup();
    role = 'MEMBER';
    mount();
    const plain = await openMenuFor('message 1');
    fireEvent.click(plain.getByRole('menuitem', { name: 'Delete' }));
    // A Member can only delete it for themselves.
    expect(screen.queryByRole('button', { name: 'Delete for everyone' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Delete for me' })).toBeTruthy();
  });

  it('delete for me hides the message here and asks the server to hide it for me only', async () => {
    mount();
    const menu = await openMenuFor('message 1');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete for me' }));
    await waitFor(() => expect(calls('POST', '/messages/hide')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('message 1')).toBeNull());
  });
});

describe('reactions', () => {
  it('shows my reaction at once, and takes it back with one click', async () => {
    mount();
    const menu = await openMenuFor('message 1');
    fireEvent.click(menu.getByRole('menuitemcheckbox', { name: 'React with Heart' }));
    const chip = await screen.findByRole('button', { name: '❤️ 1, yours' });
    expect(calls('PUT', '/messages/1/reactions')[0][1].body).toEqual({ emoji: 'heart' });
    fireEvent.click(chip);
    await waitFor(() => expect(screen.queryByRole('button', { name: /❤️/ })).toBeNull());
    expect(calls('DELETE', '/messages/1/reactions?emoji=heart')).toHaveLength(1);
  });

  it('adds to an existing count and shows reactions pushed by others', async () => {
    messages = [msg(1, { reactions: [{ emoji: 'thumbs_up', count: 1, userIds: ['ann'] }] })];
    mount();
    const chip = await screen.findByRole('button', { name: '👍 1' });
    fireEvent.click(chip);
    expect(await screen.findByRole('button', { name: '👍 2, yours' })).toBeTruthy();
    act(() => bus.emit({ type: 'reaction', conversationId: 'c1', messageId: '1', userId: 'bo', emoji: 'check', active: true }));
    expect(screen.getByRole('button', { name: '✅ 1' })).toBeTruthy();
  });

  it('takes the reaction back and says so when the server refuses it', async () => {
    answer = (p, o) => (o?.method === 'PUT' ? new Error('no') : undefined);
    mount();
    const menu = await openMenuFor('message 1');
    fireEvent.click(menu.getByRole('menuitemcheckbox', { name: 'React with Heart' }));
    expect((await screen.findByRole('alert')).textContent).toContain('reaction');
    expect(screen.queryByRole('button', { name: /❤️/ })).toBeNull();
  });
});

describe('reply', () => {
  it('quotes the message, sends its id and clears the reply bar', async () => {
    mount();
    const menu = await openMenuFor('message 1');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Reply' }));
    expect(screen.getByText(/Replying to Ann Lee/)).toBeTruthy();
    fireEvent.change(box(), { target: { value: 'got it' } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(calls('POST', '/conversations/c1/messages')).toHaveLength(1));
    expect(calls('POST', '/conversations/c1/messages')[0][1].body).toMatchObject({ body: 'got it', replyToId: '1' });
    expect(screen.queryByText(/Replying to/)).toBeNull();
  });

  it('can be cancelled before sending', async () => {
    mount();
    const menu = await openMenuFor('message 1');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Reply' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel reply' }));
    fireEvent.change(box(), { target: { value: 'plain' } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(calls('POST', '/conversations/c1/messages')).toHaveLength(1));
    expect(calls('POST', '/conversations/c1/messages')[0][1].body).not.toHaveProperty('replyToId');
  });

  it('shows the quoted original, or "deleted" when it is gone', async () => {
    messages = [
      msg(3, { body: 'the reply', replyToId: '1', replyTo: { id: '1', sender: ANN, deleted: false, body: 'original text' } }),
      msg(4, { body: 'second reply', replyToId: '9', replyTo: { id: '9', sender: ANN, deleted: true, body: null } }),
    ];
    mount();
    await screen.findByText('the reply');
    expect(screen.getByText('original text')).toBeTruthy();
    expect(screen.getAllByText('This message was deleted').length).toBeGreaterThan(0);
  });
});

describe('mentions', () => {
  it('offers only members of this chat, inserts the name and sends their id', async () => {
    mount();
    await screen.findByText('message 1');
    fireEvent.change(box(), { target: { value: 'hi @an', selectionStart: 6 } });
    const list = await screen.findByRole('listbox', { name: 'Mention someone' });
    // The avatar's initials sit in the option too; read the name only.
    const names = within(list).getAllByRole('option').map((o) => o.querySelector('.truncate')?.textContent);
    expect(names).toEqual(['Ann Lee', 'Bo Anders']); // not me, not someone outside the chat
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('hi @Ann Lee ');
    expect(calls('POST', '/conversations/c1/messages')).toHaveLength(0); // Enter chose the name, it did not send
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(calls('POST', '/conversations/c1/messages')).toHaveLength(1));
    expect(calls('POST', '/conversations/c1/messages')[0][1].body).toMatchObject({ body: 'hi @Ann Lee', mentionIds: ['ann'] });
  });

  it('does not mention someone whose name was removed from the text', async () => {
    mount();
    await screen.findByText('message 1');
    fireEvent.change(box(), { target: { value: '@bo', selectionStart: 3 } });
    fireEvent.click(await screen.findByRole('button', { name: 'Bo Anders' }));
    fireEvent.change(box(), { target: { value: 'never mind', selectionStart: 10 } });
    fireEvent.keyDown(box(), { key: 'Enter' });
    await waitFor(() => expect(calls('POST', '/conversations/c1/messages')).toHaveLength(1));
    expect(calls('POST', '/conversations/c1/messages')[0][1].body).not.toHaveProperty('mentionIds');
  });

  it('closes the list with Escape and shows mentioned names in bold', async () => {
    messages = [msg(7, { body: 'hello @Bo Anders', mentionIds: ['bo'] })];
    mount();
    const strong = await screen.findByText('@Bo Anders');
    expect(strong.tagName).toBe('STRONG');
    fireEvent.change(box(), { target: { value: '@a', selectionStart: 2 } });
    await screen.findByRole('listbox');
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('pins', () => {
  it('lets an Owner or Admin pin, and a Member not', async () => {
    role = 'OWNER';
    answer = (p, o) => (o?.method === 'PUT' && p === '/messages/1/pin' ? msg(1, { pinned: true }) : undefined);
    mount();
    const menu = await openMenuFor('message 1');
    fireEvent.click(menu.getByRole('menuitem', { name: 'Pin' }));
    await waitFor(() => expect(calls('PUT', '/messages/1/pin')).toHaveLength(1));
    expect(await screen.findByText('pinned')).toBeTruthy();
    cleanup();
    role = 'MEMBER';
    mount();
    const plain = await openMenuFor('message 1');
    expect(plain.queryByRole('menuitem', { name: 'Pin' })).toBeNull();
  });

  it('shows pinned messages in a strip, newest first, and reloads on a pin event', async () => {
    pins = [msg(2, { sender: ME, body: 'my own words', pinned: true })];
    mount();
    const strip = await screen.findByRole('region', { name: 'Pinned messages' });
    expect(within(strip).getByText(/my own words/)).toBeTruthy();
    pins = [msg(2, { pinned: true }), msg(1, { pinned: true })];
    act(() => bus.emit({ type: 'pin', conversationId: 'c1', messageId: '1', pinned: true }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: 'Pinned messages' })).getByText('Pinned (2)')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(within(screen.getByRole('region', { name: 'Pinned messages' })).getAllByRole('listitem')).toHaveLength(2);
  });
});

describe('WhatsApp style menus', () => {
  it('opens the message menu with a right click and offers Copy', async () => {
    mount();
    const bubble = (await screen.findByText('message 1')).closest('.group') as HTMLElement;
    fireEvent.contextMenu(within(bubble).getByText('message 1'));
    const menu = within(bubble).getByRole('menu', { name: 'Message actions' });
    expect(within(menu).getByRole('menuitem', { name: 'Reply' })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: 'Copy' })).toBeTruthy();
  });

  it('closes the message menu with Escape', async () => {
    mount();
    const menu = await openMenuFor('message 1');
    expect(menu.getByRole('menu', { name: 'Message actions' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.queryByRole('menu', { name: 'Message actions' })).toBeNull();
  });

  it('puts an emoji into the message box', async () => {
    mount();
    await screen.findByText('message 1');
    fireEvent.change(box(), { target: { value: 'well done ', selectionStart: 10 } });
    fireEvent.click(screen.getByRole('button', { name: 'Emoji' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hands' }));
    fireEvent.click(screen.getByRole('button', { name: '👍' }));
    expect(box().value).toContain('👍');
    expect(box().value.startsWith('well done')).toBe(true);
  });

  it('shows Photos and Document in the attach menu', async () => {
    mount();
    await screen.findByText('message 1');
    fireEvent.click(screen.getByRole('button', { name: /Attach files/ }));
    const menu = screen.getByRole('menu', { name: 'Attach' });
    expect(within(menu).getByRole('menuitem', { name: /Photos and videos/ })).toBeTruthy();
    expect(within(menu).getByRole('menuitem', { name: /Document/ })).toBeTruthy();
  });

  it('has a three-dot menu in the conversation header with mute choices', async () => {
    mount();
    await screen.findByText('message 1');
    fireEvent.click(screen.getByRole('button', { name: 'Chat options' }));
    const menu = screen.getByRole('menu', { name: 'Chat options' });
    expect(within(menu).getByRole('menuitem', { name: 'Mute for 8 hours' })).toBeTruthy();
  });

  it('opens the menu when I click the message, with a reaction bar', async () => {
    mount();
    const bubble = (await screen.findByText('message 1')).closest('.group') as HTMLElement;
    fireEvent.click(within(bubble).getByText('message 1'));
    const menu = within(bubble).getByRole('menu', { name: 'Message actions' });
    expect(within(menu).getByRole('group', { name: 'React' })).toBeTruthy();
  });

  it('shows who has read my message in Message info, only on my own messages', async () => {
    mount();
    const other = await openMenuFor('message 1');
    expect(other.queryByRole('menuitem', { name: 'Message info' })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    const mine = await openMenuFor('my own words');
    fireEvent.click(mine.getByRole('menuitem', { name: 'Message info' }));
    const dialog = screen.getByRole('dialog', { name: 'Message info' });
    expect(within(dialog).getByRole('region', { name: 'Read by' })).toBeTruthy();
  });
});
