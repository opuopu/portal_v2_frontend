import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
let routeParams: { id?: string } = { id: 'c1' };
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useParams: () => routeParams, usePathname: () => '/chat/c1', useSearchParams: () => new URLSearchParams() }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ChatShell } from '../src/components/chat/chat-shell';
import { Composer } from '../src/components/chat/composer';
import { ConversationPane } from '../src/components/chat/conversation-pane';
import { api } from '../src/lib/api';
import type { Message } from '../src/lib/chat/messages';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;

const members = [
  { userId: 'me', fullName: 'Me Myself' },
  { userId: 'ann', fullName: 'Ann Lee' },
  { userId: 'bo', fullName: 'Bo Anders' },
];

beforeEach(() => {
  window.localStorage.clear();
  push.mockReset();
  routeParams = { id: 'c1' };
});
afterEach(cleanup);

const box = () => screen.getByLabelText('Message') as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text, selectionStart: text.length } });

describe('@all in the message box', () => {
  it('offers @all first when it is allowed, and sends mentionAll without a fake person', () => {
    const send = vi.fn();
    render(<Composer conversationId="c1" myId="me" members={members} canMentionAll onSend={send} />);
    type('hey @a');
    const list = screen.getByRole('listbox', { name: 'Mention someone' });
    const options = list.querySelectorAll('[role="option"]');
    expect(options[0].textContent).toContain('@all');
    expect(options[0].textContent).toContain('notify everyone');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(box().value).toBe('hey @all ');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBe('hey @all');
    expect(send.mock.calls[0][1]).toMatchObject({ mentionAll: true });
    expect(JSON.stringify(send.mock.calls[0][1])).not.toContain('__all__');
  });

  it('does not offer or send @all when it is not allowed', () => {
    const send = vi.fn();
    render(<Composer conversationId="c1" myId="me" members={members} onSend={send} />);
    type('@al');
    expect(screen.queryByRole('listbox')).toBeNull();
    type('@all meeting');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(send.mock.calls[0][1]?.mentionAll).toBeUndefined();
  });

  it('only counts @all as a word, not inside an address, and mixes with named people', () => {
    const send = vi.fn();
    render(<Composer conversationId="c1" myId="me" members={members} canMentionAll onSend={send} />);
    type('write to bob@all.example');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(send.mock.calls[0][1]?.mentionAll).toBeUndefined();
    type('@all, and @');
    fireEvent.keyDown(box(), { key: 'Escape' });
    type('@all, thanks');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(send.mock.calls[1][1]).toMatchObject({ mentionAll: true });
  });
});

describe('Up arrow edits my last message', () => {
  it('asks to edit only when the box is empty', () => {
    const edit = vi.fn();
    render(<Composer conversationId="c1" myId="me" members={members} onEditLast={edit} onSend={vi.fn()} />);
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(edit).toHaveBeenCalledTimes(1);
    type('half');
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(edit).toHaveBeenCalledTimes(1);
  });

  const msg = (id: number, mine: boolean, over: Partial<Message> = {}): Message => ({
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
    ...over,
  });

  it('opens the editor on my newest live message, skipping others and deleted ones, and closes it on Escape', async () => {
    const messages = [msg(1, true, { body: 'my older words' }), msg(2, true, { body: 'my newest words' }), msg(3, false), msg(4, true, { body: null, deleted: true, deletedAt: '2026-11-27T09:00:00Z' })];
    requestFull.mockResolvedValue({ data: [], meta: null });
    request.mockImplementation(async (path: string, opts?: { method?: string }) => {
      if (path === '/conversations/c1')
        return { id: 'c1', type: 'GROUP', name: 'Team', projectId: null, isArchived: false, lastMessageAt: null, createdAt: '2026-11-01T00:00:00Z', myRole: 'MEMBER', unreadCount: 0, mutedUntil: null, hidden: false, lastReadMessageId: null, members: [{ userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' }, { userId: 'ann', role: 'OWNER', fullName: 'Ann Lee', employeeId: 'E1' }], lastMessage: null };
      if (path.endsWith('/pins')) return [];
      if (path.includes('/conversations/c1/messages') && opts?.method !== 'POST') return { messages, hasMoreBefore: false, hasMoreAfter: false };
      return {};
    });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RealtimeContext.Provider value={{ bus: createEventBus(), connection: 'connected', chatUnread: 0 }}>
          <ConversationPane id="c1" />
        </RealtimeContext.Provider>
      </QueryClientProvider>,
    );
    await screen.findByText('my newest words');
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    const editor = (await screen.findByLabelText('Edit message')) as HTMLTextAreaElement;
    expect(editor.value).toBe('my newest words');
    fireEvent.keyDown(editor, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByLabelText('Edit message')).toBeNull());
    // A second press works again, so the request was cleared.
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(await screen.findByLabelText('Edit message')).toBeTruthy();
  });
});

describe('shortcuts in the chat shell', () => {
  const shell = () => {
    requestFull.mockResolvedValue({ data: [], meta: null });
    request.mockResolvedValue({});
    return render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RealtimeContext.Provider value={{ bus: createEventBus(), connection: 'connected', chatUnread: 0 }}>
          <ChatShell>
            <input aria-label="field" />
            <textarea aria-label="area" />
          </ChatShell>
        </RealtimeContext.Provider>
      </QueryClientProvider>,
    );
  };

  it('closes the open chat on Escape', () => {
    shell();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(push).toHaveBeenCalledWith('/chat');
  });

  it('leaves Escape alone when a chat is not open, when a dialog or menu is open, or when a box has text', () => {
    routeParams = {};
    const first = shell();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(push).not.toHaveBeenCalled();
    first.unmount();

    routeParams = { id: 'c1' };
    shell();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    document.body.appendChild(menu);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    menu.remove();
    const field = screen.getByLabelText('field') as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'x' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(push).not.toHaveBeenCalled();
  });

  it('shows the shortcut list on ? but not while typing', async () => {
    shell();
    fireEvent.keyDown(screen.getByLabelText('area'), { key: '?' });
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
    fireEvent.keyDown(document.body, { key: '?' });
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(dialog.textContent).toContain('Edit your last message');
    expect(dialog.textContent).toContain('Ctrl + K');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull());
    expect(push).not.toHaveBeenCalled();
  });
});
