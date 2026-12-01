import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
let search = new URLSearchParams();
let routeParams: { id?: string } = {};
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }), useParams: () => routeParams, usePathname: () => '/chat', useSearchParams: () => search }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ChatShell } from '../src/components/chat/chat-shell';
import { ConversationPane } from '../src/components/chat/conversation-pane';
import { api } from '../src/lib/api';
import type { Message } from '../src/lib/chat/messages';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;
const bus = createEventBus();

const conv = (id: string, name: string) => ({
  id,
  type: 'GROUP',
  name,
  projectId: null,
  isArchived: false,
  lastMessageAt: '2026-11-27T08:00:00Z',
  createdAt: '2026-11-01T00:00:00Z',
  myRole: 'MEMBER',
  unreadCount: 0,
  mutedUntil: null,
  hidden: false,
  lastReadMessageId: null,
  members: [{ userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' }],
  lastMessage: null,
});

const msg = (id: number, body = `message ${id}`): Message => ({
  id: String(id),
  conversationId: 'c1',
  sender: { id: 'ann', fullName: 'Ann Lee', employeeId: 'E1' },
  type: 'TEXT',
  body,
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
});

let result: Record<string, unknown>;
let searchCalls: string[];
const searchFor = (q: string) => searchCalls.filter((u) => u.includes(`q=${q}`));

beforeEach(() => {
  push.mockReset();
  search = new URLSearchParams();
  routeParams = {};
  searchCalls = [];
  result = {
    groups: [{ id: 'g1', name: 'Project 4402', type: 'GROUP', isArchived: false, lastMessageAt: null }],
    people: [
      { id: 'bob', fullName: 'Bob Stone', employeeId: 'E9' },
      { id: 'cy', fullName: 'Cy Park', employeeId: 'E8' },
    ],
    messages: [
      {
        messageId: '77',
        conversationId: 'c9',
        conversationName: 'Launch team',
        conversationType: 'GROUP',
        isArchived: false,
        sender: { id: 'ann', fullName: 'Ann Lee' },
        createdAt: '2026-11-26T09:00:00Z',
        hasFile: true,
        snippet: [
          { text: 'we shipped the ', match: false },
          { text: 'deployment', match: true },
          { text: ' <b>today</b>', match: false },
        ],
      },
    ],
    hasMoreMessages: true,
  };
  requestFull.mockReset();
  requestFull.mockImplementation(async () => ({ data: [conv('c1', 'Alpha'), conv('c2', 'Beta')], meta: null }));
  request.mockReset();
  request.mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (path.startsWith('/chat/search')) {
      searchCalls.push(path);
      const type = new URL(path, 'http://x').searchParams.get('type');
      return type === 'groups' ? { ...result, people: [], messages: [] } : type === 'people' ? { ...result, groups: [], messages: [] } : result;
    }
    if (path === '/conversations/c1') return conv('c1', 'Alpha');
    if (path.endsWith('/pins')) return [];
    if (path.includes('/conversations/c1/messages') && opts?.method !== 'POST') return { messages: [msg(1)], hasMoreBefore: false, hasMoreAfter: false };
    return {};
  });
});
afterEach(cleanup);

const mount = (ui: React.ReactNode, connection: 'connected' | 'connecting' | 'disconnected' = 'connected') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RealtimeContext.Provider value={{ bus, connection, chatUnread: 0 }}>{ui}</RealtimeContext.Provider>
    </QueryClientProvider>,
  );
const searchBox = () => screen.getByLabelText('Search groups and messages');

describe('search box', () => {
  it('waits for a pause in typing, then searches once with the final text', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    for (const t of ['d', 'de', 'dep', 'depl']) fireEvent.change(searchBox(), { target: { value: t } });
    expect(searchCalls).toHaveLength(0); // nothing yet, and never for one letter
    await screen.findByText('Project 4402');
    expect(searchCalls.filter((u) => u.includes('type=all'))).toHaveLength(1);
    expect(searchFor('depl')).toHaveLength(1);
    expect(searchCalls.some((u) => /q=dep&/.test(u))).toBe(false);
  });

  it('asks for two letters, and says when nothing matches', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'a' } });
    expect(screen.getByText(/at least 2 letters/)).toBeTruthy();
    result = { groups: [], people: [], messages: [], hasMoreMessages: false };
    fireEvent.change(searchBox(), { target: { value: 'zzzz' } });
    expect(await screen.findByText(/Nothing found for/)).toBeTruthy();
  });

  it('shows groups and messages (no people: ADR 0030), with matched words marked and no markup run', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'deploy' } });
    const messages = await screen.findByRole('region', { name: 'Messages' });
    const mark = within(messages).getByText('deployment');
    expect(mark.tagName).toBe('MARK');
    expect(within(messages).getByText(/<b>today<\/b>/)).toBeTruthy(); // shown as text
    expect(messages.querySelector('b')).toBeNull();
    expect(within(messages).getByText(/Launch team · Ann Lee/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Groups' })).getByText('Project 4402')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'People' })).toBeNull();
  });

  it('jumps to the message in its chat', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'deploy' } });
    fireEvent.click(await screen.findByText('deployment'));
    expect(push).toHaveBeenCalledWith('/chat/c9?m=77');
    expect((searchBox() as HTMLInputElement).value).toBe(''); // the list is back
  });

  // ADR 0030 replaced "opens an existing chat with a person, or starts one": people are not chat targets.
  it('offers no person to chat with, so no one-to-one chat can start from search', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'person' } });
    await screen.findByText('Project 4402');
    expect(screen.queryByRole('button', { name: /Cy Park/ })).toBeNull();
    expect(request).not.toHaveBeenCalledWith('/conversations/direct', expect.anything());
  });

  it('says so when the search fails', async () => {
    request.mockImplementation(async (path: string) => {
      if (path.startsWith('/chat/search')) throw new Error('down');
      return {};
    });
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'broken' } });
    expect((await screen.findByRole('alert')).textContent).toContain('Search did not work');
  });
});

describe('filters', () => {
  const lastAll = () => new URL(searchCalls.filter((u) => u.includes('type=all')).at(-1)!, 'http://x').searchParams;

  it('sends each filter with the search', async () => {
    routeParams = { id: 'c1' };
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'budget' } });
    await screen.findByText('Project 4402');
    expect(lastAll().has('in')).toBe(false);

    fireEvent.click(screen.getByLabelText('Only in the open chat'));
    await waitFor(() => expect(lastAll().get('in')).toBe('c1'));
    fireEvent.click(screen.getByLabelText('Has a file'));
    await waitFor(() => expect(lastAll().get('hasFile')).toBe('true'));
    fireEvent.click(screen.getByLabelText('Mentions me'));
    await waitFor(() => expect(lastAll().get('mentionsMe')).toBe('true'));
    fireEvent.change(screen.getByLabelText('From date'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('To date'), { target: { value: '2026-11-30' } });
    await waitFor(() => expect(lastAll().get('before')).toBe('2026-11-30'));
    expect(lastAll().get('after')).toBe('2026-11-01');
    expect(screen.getByText('Filters (on)')).toBeTruthy();
  });

  it('limits to one sender picked by name', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'budget' } });
    await screen.findByText('Project 4402');
    fireEvent.click(screen.getByRole('button', { name: 'Only from one person' }));
    fireEvent.change(screen.getByLabelText('Find the sender'), { target: { value: 'bo' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Bob Stone' }));
    await waitFor(() => expect(lastAll().get('from')).toBe('bob'));
    fireEvent.click(screen.getByRole('button', { name: 'Clear sender' }));
    expect(screen.queryByText(/Sent by/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Only from one person' })).toBeTruthy();
  });

  it('offers "only in the open chat" only when a chat is open', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'budget' } });
    await screen.findByText('Project 4402');
    expect(screen.queryByLabelText('Only in the open chat')).toBeNull();
  });

  it('shows more messages on request', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    fireEvent.change(searchBox(), { target: { value: 'budget' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Show more messages' }));
    await waitFor(() => expect(searchCalls.some((u) => u.includes('limit=50'))).toBe(true));
  });
});

describe('quick switcher', () => {
  const press = (init: KeyboardEventInit) => act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init })));

  it('opens with Ctrl+K, lists recent chats, and opens one with the keyboard', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    press({ key: 'k', ctrlKey: true });
    const dialog = await screen.findByRole('dialog', { name: 'Go to a group' });
    const options = await within(dialog).findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['AlphaGroup', 'BetaGroup']);
    const input = within(dialog).getByRole('combobox');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/chat/c2');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('also opens with Cmd+K and from the Go to button, and closes with Escape', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    press({ key: 'K', metaKey: true });
    await screen.findByRole('dialog');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Go to a group/ }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  // ADR 0030: groups only; the person half of this test (start a chat with Bob) went with one-to-one chats.
  it('finds groups as you type, after a short pause, and never people', async () => {
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    press({ key: 'k', ctrlKey: true });
    const input = await screen.findByRole('combobox');
    for (const t of ['p', 'pr', 'pro']) fireEvent.change(input, { target: { value: t } });
    expect(searchCalls).toHaveLength(0);
    await waitFor(() => expect(screen.getByRole('option', { name: /Project 4402/ })).toBeTruthy());
    expect(searchCalls.every((u) => /q=pro&/.test(u))).toBe(true);
    expect(searchCalls.some((u) => u.includes('type=groups'))).toBe(true);
    expect(searchCalls.some((u) => u.includes('type=people'))).toBe(false);
    expect(searchCalls.some((u) => u.includes('type=messages') || u.includes('type=all'))).toBe(false); // no message search here
    expect(screen.queryByRole('option', { name: /Bob Stone/ })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: /Project 4402/ }).querySelector('button')!);
    expect(push).toHaveBeenCalledWith('/chat/g1');
  });

  it('says when nobody matches', async () => {
    result = { groups: [], people: [], messages: [], hasMoreMessages: false };
    mount(<ChatShell>x</ChatShell>);
    await screen.findByText('Alpha');
    press({ key: 'k', ctrlKey: true });
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'nobody' } });
    expect(await screen.findByText('No group found.')).toBeTruthy();
  });
});

describe('jumping to a message in context', () => {
  const original = Element.prototype.scrollIntoView;
  afterEach(() => {
    Element.prototype.scrollIntoView = original;
  });

  const around = { messages: [msg(19), msg(20, 'the one you searched for'), msg(21)], hasMoreBefore: true, hasMoreAfter: true };

  it('loads the messages around it, scrolls to it and marks it', async () => {
    search = new URLSearchParams('m=20');
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    request.mockImplementation(async (path: string) => {
      if (path === '/conversations/c1') return conv('c1', 'Alpha');
      if (path.endsWith('/pins')) return [];
      if (path.includes('around=20')) return around;
      return {};
    });
    mount(<ConversationPane id="c1" />);
    const target = await screen.findByText('the one you searched for');
    expect(request).toHaveBeenCalledWith('/conversations/c1/messages?around=20');
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: 'center' }));
    expect(document.getElementById('m-20')!.className).toContain('bg-accent-soft');
    expect(target).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Load earlier messages' })).toBeTruthy();
    // It is not the end of the chat: newer messages are one click away, and nothing is marked read yet.
    expect(screen.getByRole('button', { name: 'Jump to latest' })).toBeTruthy();
    expect(request).not.toHaveBeenCalledWith('/conversations/c1/read', expect.anything());
  });

  it('keeps pushed messages out of the old view, then jumps to the latest', async () => {
    search = new URLSearchParams('m=20');
    request.mockImplementation(async (path: string) => {
      if (path === '/conversations/c1') return conv('c1', 'Alpha');
      if (path.endsWith('/pins')) return [];
      if (path.includes('around=20')) return around;
      if (path.includes('limit=50')) return { messages: [msg(98), msg(99, 'the newest')], hasMoreBefore: true, hasMoreAfter: false };
      return {};
    });
    mount(<ConversationPane id="c1" />);
    await screen.findByText('the one you searched for');
    act(() => bus.emit({ type: 'message', action: 'new', conversationId: 'c1', message: msg(120, 'pushed while reading old stuff') }));
    expect(screen.queryByText('pushed while reading old stuff')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
    expect(await screen.findByText('the newest')).toBeTruthy();
    expect(screen.queryByText('the one you searched for')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
    await waitFor(() => expect(request).toHaveBeenCalledWith('/conversations/c1/read', { method: 'POST', body: {} }));
  });

  it('loads newer messages after the window, in order', async () => {
    search = new URLSearchParams('m=20');
    request.mockImplementation(async (path: string) => {
      if (path === '/conversations/c1') return conv('c1', 'Alpha');
      if (path.endsWith('/pins')) return [];
      if (path.includes('around=20')) return around;
      if (path.includes('after=21')) return { messages: [msg(22, 'after the window')], hasMoreBefore: false, hasMoreAfter: false };
      return {};
    });
    mount(<ConversationPane id="c1" />);
    await screen.findByText('the one you searched for');
    fireEvent.click(screen.getByRole('button', { name: 'Load newer messages' }));
    expect(await screen.findByText('after the window')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
  });
});
