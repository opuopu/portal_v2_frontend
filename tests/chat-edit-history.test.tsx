import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

let messages: Message[];
let edits: (() => unknown) | null;
const bus = createEventBus();

beforeEach(() => {
  window.localStorage.clear();
  messages = [msg(1, { body: 'third wording', editedAt: '2026-11-27T10:05:00Z' }), msg(2, { body: 'plain one' })];
  edits = () => ({
    versions: [
      { body: 'third wording', at: '2026-11-27T10:05:00Z', current: true },
      { body: 'second wording', at: '2026-11-27T09:30:00Z', current: false },
      { body: 'first wording', at: '2026-11-27T08:01:00Z', current: false },
    ],
  });
  request.mockReset().mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (path === '/conversations/c1') return base;
    if (path.endsWith('/edits')) {
      const r = edits?.();
      if (r instanceof Error) throw r;
      return r;
    }
    if (path.endsWith('/pins')) return [];
    if (path.includes('/conversations/c1/messages') && opts?.method !== 'POST') return { messages, hasMoreBefore: false, hasMoreAfter: false };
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

describe('edit history', () => {
  it('opens from "edited" and lists the versions, newest first', async () => {
    mount();
    await screen.findByText('third wording');
    fireEvent.click(screen.getByRole('button', { name: 'Edit history' }));
    const list = await screen.findByRole('list', { name: 'Versions' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toContain('Current');
    expect(items[0].textContent).toContain('third wording');
    expect(items[2].textContent).toContain('first wording');
    expect(request).toHaveBeenCalledWith('/messages/1/edits');
  });

  it('closes with Escape', async () => {
    mount();
    await screen.findByText('third wording');
    fireEvent.click(screen.getByRole('button', { name: 'Edit history' }));
    await screen.findByRole('dialog', { name: 'Edit history' });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit history' })).toBeNull());
  });

  it('says so when no earlier versions are kept, and when the load fails', async () => {
    edits = () => ({ versions: [] });
    mount();
    await screen.findByText('third wording');
    fireEvent.click(screen.getByRole('button', { name: 'Edit history' }));
    expect(await screen.findByText('No earlier versions are kept for this message.')).toBeTruthy();
    cleanup();
    edits = () => new Error('boom');
    mount();
    await screen.findByText('third wording');
    fireEvent.click(screen.getByRole('button', { name: 'Edit history' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('shows no history button on a message that was never edited', async () => {
    mount();
    await screen.findByText('plain one');
    expect(screen.getAllByRole('button', { name: 'Edit history' })).toHaveLength(1);
  });
});
