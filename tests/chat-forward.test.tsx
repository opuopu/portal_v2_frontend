import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationPane } from '../src/components/chat/conversation-pane';
import { ForwardDialog } from '../src/components/chat/forward-dialog';
import { api } from '../src/lib/api';
import type { Conversation } from '../src/lib/chat/types';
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

const conv = (id: string, name: string, over: Partial<Conversation> = {}): Conversation =>
  ({
    id,
    type: 'GROUP',
    name,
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
    ...over,
  }) as Conversation;

const chats = [conv('g1', 'Alpha'), conv('g2', 'Bravo'), conv('g3', 'Charlie'), conv('g4', 'Delta'), conv('g5', 'Echo'), conv('g6', 'Foxtrot')];
let forwardAnswer: () => unknown;
const bus = createEventBus();

beforeEach(() => {
  window.localStorage.clear();
  forwardAnswer = () => ({ results: [{ conversationId: 'g1', ok: true }, { conversationId: 'g2', ok: true }] });
  requestFull.mockReset().mockImplementation(async () => ({ data: chats, meta: null }));
  request.mockReset().mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (path.endsWith('/forward')) {
      const r = forwardAnswer();
      if (r instanceof Error) throw r;
      return r;
    }
    if (path === '/conversations/c1') return conv('c1', 'Team chat');
    if (path.endsWith('/pins')) return [];
    if (path.includes('/conversations/c1/messages') && opts?.method !== 'POST') return { messages: [msg(1), msg(2, { forwarded: true, body: 'passed along' })], hasMoreBefore: false, hasMoreAfter: false };
    return {};
  });
});
afterEach(cleanup);

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe('forward dialog', () => {
  const show = (m: Message = msg(1)) =>
    render(
      <QueryClientProvider client={client()}>
        <ForwardDialog m={m} onClose={vi.fn()} />
      </QueryClientProvider>,
    );
  const box = (name: string) => screen.findByRole('checkbox', { name }) as Promise<HTMLInputElement>;

  it('sends to the chosen chats with one request id and shows who got it', async () => {
    show();
    fireEvent.click(await box('Alpha'));
    fireEvent.click(await box('Bravo'));
    fireEvent.click(screen.getByRole('button', { name: 'Send to 2 chats' }));
    await screen.findByRole('list', { name: 'Forward results' });
    const [path, opts] = request.mock.calls.find((c) => String(c[0]).endsWith('/forward'))!;
    expect(path).toBe('/messages/1/forward');
    expect(opts.method).toBe('POST');
    expect(opts.body.conversationIds).toEqual(['g1', 'g2']);
    expect(String(opts.body.clientId)).toMatch(/^[A-Za-z0-9]{8,24}$/);
    expect(within(screen.getByRole('list', { name: 'Forward results' })).getAllByText('Sent')).toHaveLength(2);
  });

  it('stops at 5 chats and filters by name', async () => {
    show();
    for (const n of ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo']) fireEvent.click(await box(n));
    expect((await box('Foxtrot')).disabled).toBe(true);
    expect(screen.getByText('You can forward to 5 chats at a time.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Search chats'), { target: { value: 'fox' } });
    expect(screen.queryByRole('checkbox', { name: 'Alpha' })).toBeNull();
  });

  it('keeps Send off until a chat is chosen', async () => {
    show();
    await box('Alpha');
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows what failed and lets the person try only those again with the same request id', async () => {
    forwardAnswer = () => ({ results: [{ conversationId: 'g1', ok: true }, { conversationId: 'g2', ok: false, error: 'You are sending messages too fast. Try again in a moment.' }] });
    show();
    fireEvent.click(await box('Alpha'));
    fireEvent.click(await box('Bravo'));
    fireEvent.click(screen.getByRole('button', { name: 'Send to 2 chats' }));
    expect(await screen.findByText('You are sending messages too fast. Try again in a moment.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect((await box('Bravo')).checked).toBe(true);
    expect((await box('Alpha')).checked).toBe(false);
    forwardAnswer = () => ({ results: [{ conversationId: 'g2', ok: true }] });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(request.mock.calls.filter((c) => String(c[0]).endsWith('/forward'))).toHaveLength(2));
    const ids = request.mock.calls.filter((c) => String(c[0]).endsWith('/forward')).map((c) => c[1].body.clientId);
    expect(ids[0]).toBe(ids[1]);
  });

  it('shows an error when the request fails outright', async () => {
    forwardAnswer = () => new Error('This message was deleted');
    show();
    fireEvent.click(await box('Alpha'));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('This message was deleted')).toBeTruthy();
  });
});

describe('in the conversation', () => {
  const mount = () =>
    render(
      <QueryClientProvider client={client()}>
        <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
          <ConversationPane id="c1" />
        </RealtimeContext.Provider>
      </QueryClientProvider>,
    );

  it('labels a forwarded message', async () => {
    mount();
    const bubble = (await screen.findByText('passed along')).closest('.group') as HTMLElement;
    expect(within(bubble).getByText('Forwarded')).toBeTruthy();
    const other = screen.getByText('message 1').closest('.group') as HTMLElement;
    expect(within(other).queryByText('Forwarded')).toBeNull();
  });

  it('offers Forward in the message menu and opens the chooser', async () => {
    mount();
    const bubble = (await screen.findByText('message 1')).closest('.group') as HTMLElement;
    fireEvent.click(within(bubble).getByRole('button', { name: /Message options/ }));
    fireEvent.click(within(bubble).getByRole('menuitem', { name: 'Forward' }));
    expect(await screen.findByRole('dialog', { name: 'Forward message' })).toBeTruthy();
    expect(await screen.findByRole('checkbox', { name: 'Alpha' })).toBeTruthy();
  });
});
