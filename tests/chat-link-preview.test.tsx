import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationPane } from '../src/components/chat/conversation-pane';
import { hasLink, LinkPreviewCard } from '../src/components/chat/link-preview';
import { api } from '../src/lib/api';
import type { Message } from '../src/lib/chat/messages';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const ANN = { id: 'ann', fullName: 'Ann Lee', employeeId: 'E1' };
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

const msg = (id: number, body: string): Message => ({
  id: String(id),
  conversationId: 'c1',
  sender: ANN,
  type: 'TEXT',
  body,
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
});

const card = { url: 'https://news.example/story', title: 'Big news', description: 'What happened today', siteName: 'news.example' };
let previewAnswer: () => unknown;

beforeEach(() => {
  window.localStorage.clear();
  previewAnswer = () => ({ preview: card });
  request.mockReset().mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (path.endsWith('/link-preview')) {
      const r = previewAnswer();
      if (r instanceof Error) throw r;
      return r;
    }
    if (path === '/conversations/c1')
      return { id: 'c1', type: 'GROUP', name: 'Team', projectId: null, isArchived: false, lastMessageAt: null, createdAt: '2026-11-01T00:00:00Z', myRole: 'MEMBER', unreadCount: 0, mutedUntil: null, hidden: false, lastReadMessageId: null, members: [{ userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' }, { userId: 'ann', role: 'OWNER', fullName: 'Ann Lee', employeeId: 'E1' }], lastMessage: null };
    if (path.endsWith('/pins')) return [];
    if (path.includes('/conversations/c1/messages') && opts?.method !== 'POST') return { messages: [msg(1, 'read https://news.example/story today'), msg(2, 'no link here')], hasMoreBefore: false, hasMoreAfter: false };
    return {};
  });
});
afterEach(cleanup);

describe('finding a link', () => {
  it('sees web addresses and nothing else', () => {
    expect(hasLink('see https://a.test/x')).toBe(true);
    expect(hasLink('HTTP://A.TEST')).toBe(true);
    expect(hasLink('mail me at a@b.test')).toBe(false);
    expect(hasLink('ftp://a.test')).toBe(false);
    expect(hasLink(null)).toBe(false);
  });
});

describe('the preview card', () => {
  const show = () =>
    render(
      <QueryClientProvider client={client()}>
        <LinkPreviewCard messageId="7" />
      </QueryClientProvider>,
    );

  it('shows the site, title and description as text, in a link that opens safely in a new tab', async () => {
    show();
    const link = (await screen.findByRole('link', { name: 'Link preview: Big news' })) as HTMLAnchorElement;
    expect(link.href).toBe('https://news.example/story');
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('noopener');
    expect(link.rel).toContain('noreferrer');
    expect(link.textContent).toContain('news.example');
    expect(link.textContent).toContain('What happened today');
    expect(link.querySelector('img, script, iframe')).toBeNull();
    expect(request).toHaveBeenCalledWith('/messages/7/link-preview');
  });

  it('shows markup in a title as text, not as markup', async () => {
    previewAnswer = () => ({ preview: { ...card, title: '<img src=x onerror=alert(1)>', description: null } });
    const { container } = show();
    await screen.findByRole('link');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  // T-146: the image comes from our own storage; its size decides the layout, as in WhatsApp.
  const SIGNED = 'https://s3.test/LINK_PREVIEW/abc.png?signed=1';
  const loadAs = (img: HTMLImageElement, w: number, h: number) => {
    Object.defineProperty(img, 'naturalWidth', { value: w, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: h, configurable: true });
    fireEvent.load(img);
  };

  it('puts a large image on top of the title, description and domain', async () => {
    previewAnswer = () => ({ preview: { ...card, imageUrl: SIGNED } });
    show();
    const link = await screen.findByRole('link', { name: 'Link preview: Big news' });
    const img = link.querySelector('img') as HTMLImageElement;
    expect(img.src).toBe(SIGNED);
    loadAs(img, 1200, 630);
    const shown = link.querySelector('img') as HTMLImageElement;
    expect(shown.className).toContain('w-full');
    expect(link.firstElementChild).toBe(shown);
  });

  it('shows a small image as a square on the left', async () => {
    previewAnswer = () => ({ preview: { ...card, imageUrl: SIGNED } });
    show();
    const link = await screen.findByRole('link', { name: 'Link preview: Big news' });
    loadAs(link.querySelector('img') as HTMLImageElement, 120, 120);
    expect((link.querySelector('img') as HTMLImageElement).className).toContain('w-[82px]');
  });

  it('falls back to the text-only card when the image fails', async () => {
    previewAnswer = () => ({ preview: { ...card, imageUrl: SIGNED } });
    show();
    const link = await screen.findByRole('link', { name: 'Link preview: Big news' });
    fireEvent.error(link.querySelector('img') as HTMLImageElement);
    expect(link.querySelector('img')).toBeNull();
    expect(link.textContent).toContain('Big news');
  });

  it('shows nothing when there is no preview or the request fails', async () => {
    previewAnswer = () => ({ preview: null });
    const first = show();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.queryByRole('link')).toBeNull();
    first.unmount();
    request.mockClear();
    previewAnswer = () => new Error('Too many link previews.');
    const second = show();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(second.container.querySelector('a')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('in the conversation', () => {
  it('asks for a preview only for a message that has a link, and shows the card in that message', async () => {
    render(
      <QueryClientProvider client={client()}>
        <RealtimeContext.Provider value={{ bus: createEventBus(), connection: 'connected', chatUnread: 0 }}>
          <ConversationPane id="c1" />
        </RealtimeContext.Provider>
      </QueryClientProvider>,
    );
    const withLink = (await screen.findByText(/read/)).closest('.group') as HTMLElement;
    expect(await within(withLink).findByRole('link', { name: 'Link preview: Big news' })).toBeTruthy();
    const without = screen.getByText('no link here').closest('.group') as HTMLElement;
    expect(within(without).queryByRole('link', { name: /Link preview/ })).toBeNull();
    const asked = request.mock.calls.filter((c) => String(c[0]).endsWith('/link-preview')).map((c) => c[0]);
    expect(asked).toEqual(['/messages/1/link-preview']);
  });
});
