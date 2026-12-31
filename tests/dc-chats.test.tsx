import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-420 (ADR 0140): the Direct Clients chats screen and its menu entry.

const s = vi.hoisted(() => ({ calls: [] as { path: string; method: string; body?: Record<string, unknown> }[], header: {} as Record<string, unknown>, me: {} as Record<string, unknown>, search: 'client=c1', replace: vi.fn() }));

const message = (id: string, over: Record<string, unknown> = {}) => ({
  id, direction: 'IN', kind: 'TEXT', body: 'Hello there', author: 'David', mine: false, replyTo: null, attachments: [], sendStatus: null, failReason: null, templateName: null, edited: false, clientDeleted: false,
  createdAt: new Date().toISOString(), ...over,
});

vi.mock('next/navigation', () => ({ usePathname: () => '/direct-clients/chats', useRouter: () => ({ replace: s.replace, push: vi.fn() }), useSearchParams: () => new URLSearchParams(s.search) }));
vi.mock('next/link', () => ({ default: ({ href, children, scroll, ...rest }: { href: string; children: React.ReactNode; scroll?: boolean }) => <a href={href} data-scroll={String(scroll)} {...rest}>{children}</a> }));
vi.mock('../src/components/shell/top-bar', () => ({ BellLink: () => null }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { capabilities: {} } }) }));
vi.mock('../src/lib/flow/api', () => ({ useOverview: () => ({ data: undefined }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('../src/lib/api', () => ({
  api: {
    request: async (path: string, opts: { method?: string; body?: Record<string, unknown> } = {}) => {
      s.calls.push({ path, method: opts.method ?? 'GET', body: opts.body });
      if (path === '/direct-clients/me') return s.me;
      if (path.startsWith('/direct-clients/chats')) return { ...(path.includes('filter=unread') ? { total: 1 } : {}), items: [{ clientId: 'c1', title: 'David', subtitle: 'Website redesign', lastMessage: { body: 'Hello there', mine: false, author: 'David', at: new Date().toISOString() }, unread: 2, waiting: true, archived: false }], nextCursor: null };
      if (path === '/direct-clients/c1/chat') return s.header;
      if (path === '/direct-clients/c1/people-panel') return superAdminPanel();
      if (path.startsWith('/direct-clients/c1/messages?')) return { items: [message('1'), message('2', { direction: 'OUT', mine: true, author: 'Raju · Code Crafters', body: 'Staging link', sendStatus: 'FAILED', failReason: 'WhatsApp did not accept it' })], nextCursor: null };
      if (path === '/direct-clients/c1/read') return { unread: 0 };
      if (path === '/direct-clients/limits') return { textMax: 4096, files: [] };
      if (path === '/direct-clients/templates') return [{ id: 't1', name: 'Follow up', language: 'en', category: 'UTILITY', body: 'Hi {{name}}, an update on {{2}}.', variables: ['name', '2'] }];
      return message('9', { direction: 'OUT', mine: true, sendStatus: 'QUEUED' });
    },
  },
}));

import { DirectChatsPage } from '../src/components/direct-clients/chat/chats-page';
import { MainMenu } from '../src/components/shell/main-menu';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';
import { superAdminPanel } from './people-panel-fixture';
import { MessageBubble } from '../src/components/direct-clients/chat/message-bubble';

const nav = { chats: true, clients: true, automation: false, access: false, settings: false, topLevelTab: false };
const bus = createEventBus();
const show = (ui: React.ReactNode) =>
  render(
    <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </RealtimeContext.Provider>,
  );

beforeEach(() => {
  s.calls.length = 0;
  s.search = 'client=c1';
  s.me = { roles: [], access: {}, nav, unread: 2 };
  s.header = { clientId: 'c1', title: 'David', subline: 'Website redesign · Code Crafters · Opu', windowClosesAt: new Date(Date.now() + 21.5 * 3_600_000).toISOString(), windowOpen: true, reachability: 'VERIFIED', optedOut: false, archived: false, memberCount: 7, canOpenPanel: true, canSend: true, readOnlyReason: null };
});
afterEach(cleanup);

describe('Contact details in a message', () => {
  const bubble = (body: string, hidden: boolean, value: string) => {
    const start = body.indexOf(value);
    const noop = () => {};
    return render(<MessageBubble message={{ ...message('9'), body, contact: { hidden, spans: [{ start, end: start + value.length, kind: 'PHONE' }] } } as never} canReply={false} retrying={false} onReply={noop} onRetry={noop} onOpenFile={noop} onJump={noop} />);
  };

  it('shows a hidden detail as a pill with a lock, and keeps the other links', () => {
    bubble('Call Phone hidden\nsee https://example.com/a', true, 'Phone hidden');
    const pill = screen.getByText('Phone hidden');
    expect(pill.className).toContain('bg-subtle');
    expect(pill.querySelector('svg')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'https://example.com/a' })).toBeTruthy();
    expect(pill.parentElement!.textContent).toContain('\nsee ');
  });

  it('marks an allowed detail as private', () => {
    bubble('Call 01700000000 today', false, '01700000000');
    const pill = screen.getByTitle('Private: only people with contact access see this');
    expect(pill.textContent).toBe('01700000000');
    expect(pill.className).toContain('bg-brand-soft');
  });
});

describe('Direct Clients chats', () => {
  it('shows the chat, marks it read and sends a message', async () => {
    show(<DirectChatsPage />);
    expect(await screen.findByText('Reply window: 21 h left')).toBeTruthy();
    // The header counts the same people as the panel's list, Super Admin included (not the header's memberCount).
    fireEvent.click(await screen.findByRole('button', { name: 'People · 10' }));
    expect(await screen.findByText('In this chat · 10')).toBeTruthy();
    expect(await screen.findByText('WhatsApp did not accept it')).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    await waitFor(() => expect(s.calls.find((c) => c.path === '/direct-clients/c1/read')?.body).toEqual({ messageId: '2' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Message to the client' }), { target: { value: ' Hi David ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(s.calls.find((c) => c.path === '/direct-clients/c1/messages' && c.method === 'POST')?.body?.body).toBe('Hi David'));
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(s.calls.some((c) => c.path === '/direct-clients/messages/2/retry')).toBe(true));
  });

  it('applies live messages and statuses', async () => {
    show(<DirectChatsPage />);
    await screen.findByText('Staging link');
    act(() => bus.emit({ type: 'dc.status', clientId: 'c1', messageId: '2', sendStatus: 'DELIVERED', failReason: null }));
    await waitFor(() => expect(screen.queryByText('Failed')).toBeNull());
    act(() => bus.emit({ type: 'dc.message', clientId: 'c1', message: message('3', { body: 'One more thing' }), chat: { clientId: 'c1', title: 'David', subtitle: 'Website redesign', lastMessage: { body: 'One more thing', mine: false, author: 'David', at: new Date().toISOString() }, unread: 1, waiting: true, archived: false } }));
    await waitFor(() => expect(screen.getAllByText('One more thing').length).toBe(2));
  });

  it('a sent message that WhatsApp later fails shows Failed, the reason and Retry without a reload', async () => {
    show(<DirectChatsPage />);
    await screen.findByText('Staging link');
    act(() => bus.emit({ type: 'dc.status', clientId: 'c1', messageId: '2', sendStatus: 'SENT', failReason: null }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
    const reason = "WhatsApp couldn't charge the payment method. Check billing in Meta Business.";
    act(() => bus.emit({ type: 'dc.status', clientId: 'c1', messageId: '2', sendStatus: 'FAILED', failReason: reason }));
    expect(await screen.findByText(reason)).toBeTruthy();
    expect(screen.getByText('Failed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(s.calls.some((c) => c.path === '/direct-clients/messages/2/retry')).toBe(true));
  });

  it('offers only a filled template when the window is closed', async () => {
    s.header = { ...s.header, windowOpen: false };
    s.me = { roles: ['SUPER_ADMIN'], access: {}, nav, unread: 2 };
    show(<DirectChatsPage />);
    expect(await screen.findByText('Reply window closed')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Message to the client' })).toBeNull();
    const send = await screen.findByRole('button', { name: 'Send template' });
    expect(send).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Value 2' }), { target: { value: 'your ads' } });
    expect(screen.getByLabelText('Preview').textContent).toBe('Hi David, an update on your ads.');
    fireEvent.click(send);
    await waitFor(() => expect(s.calls.find((c) => c.path === '/direct-clients/c1/messages/template')?.body?.variables).toEqual({ name: 'David', '2': 'your ads' }));
  });

  it('has a group in the menu, or one item for members, with a live badge', async () => {
    const view = show(<MainMenu role="OPS_MANAGER" />);
    const chats = await screen.findByRole('link', { name: /Chats/ });
    expect(chats.getAttribute('href')).toBe('/direct-clients/chats');
    expect(screen.queryByRole('link', { name: 'Access' })).toBeNull();
    view.unmount();
    s.me = { roles: [], access: {}, nav: { ...nav, topLevelTab: true }, unread: 2 };
    show(<MainMenu role="OPS_MEMBER" />);
    await screen.findByRole('link', { name: /Direct Clients/ });
    const links = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href')).slice(2, 4)).toEqual(['/messages', '/direct-clients/chats']);
    act(() => bus.emit({ type: 'dc.unread', count: 5 }));
    expect(await screen.findByLabelText('5 unread from direct clients')).toBeTruthy();
  });

  it('the unread filter: a funnel for members, the Unread chip for others, kept in the address with a Show all line', async () => {
    s.me = { roles: [], access: {}, nav: { ...nav, topLevelTab: true }, unread: 2 };
    s.search = '';
    s.replace.mockReset();
    const view = show(<DirectChatsPage />);
    const toggle = await screen.findByRole('button', { name: 'Show unread only' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(s.replace).toHaveBeenCalledWith('/direct-clients/chats?unread=1', { scroll: false });
    view.unmount();
    // After a refresh with unread=1: the server is asked for unread chats only, with Archived and search kept.
    s.search = 'unread=1&client=c1';
    const again = show(<DirectChatsPage />);
    expect(await screen.findByText('Showing unread chats only · 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Show unread only' }).textContent).toBe('Unread');
    expect(s.calls.some((c) => c.path.includes('filter=unread') && c.path.includes('archived=false'))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /Archived/ }));
    await waitFor(() => expect(s.calls.some((c) => c.path.includes('filter=unread') && c.path.includes('archived=true'))).toBe(true));
    expect(screen.getByRole('link', { name: /David/ }).getAttribute('href')).toBe('/direct-clients/chats?client=c1&unread=1');
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(s.replace).toHaveBeenLastCalledWith('/direct-clients/chats?client=c1', { scroll: false });
    again.unmount();
    // Everyone else: the Unread chip sets the same address.
    s.me = { roles: [], access: {}, nav, unread: 2 };
    s.search = '';
    show(<DirectChatsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Unread' }));
    expect(s.replace).toHaveBeenLastCalledWith('/direct-clients/chats?unread=1', { scroll: false });
  });
});
