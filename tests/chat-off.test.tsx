import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// ADR 0052 (T-239): with NEXT_PUBLIC_CHAT_ENABLED off there is no Chat menu entry, no /chat/unread or /chat/seen
// request, chat socket events are ignored, and the chat layout sends people to My Work. The live connection
// (token from /chat/token) keeps running for My Work and the bell. With it on, all of that is back.

const calls: string[] = [];
const redirect = vi.fn();
vi.mock('../src/lib/api', () => ({
  api: {
    request: async (path: string) => {
      calls.push(path);
      return path === '/notifications/unread-count' ? { count: 0 } : path === '/chat/unread' ? { total: 3 } : { token: 'x' };
    },
    requestFull: async () => ({ data: [], meta: { nextCursor: null } }),
  },
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/my-work', useRouter: () => ({ push: () => {} }), redirect: (to: string) => redirect(to) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/components/chat/chat-shell', () => ({ ChatShell: ({ children }: { children: React.ReactNode }) => <div data-testid="chat-shell">{children}</div> }));

afterEach(() => {
  cleanup();
  calls.length = 0;
  redirect.mockClear();
  vi.unstubAllEnvs();
  vi.resetModules();
});

const withChat = async (on: boolean) => {
  vi.stubEnv('NEXT_PUBLIC_CHAT_ENABLED', on ? 'true' : 'false');
  vi.resetModules();
  const { Nav } = await import('../src/components/shell/nav');
  const { NotificationsProvider } = await import('../src/components/notifications/notifications-provider');
  const { useChatUnread } = await import('../src/lib/realtime/chat-events');
  const { default: ChatLayout } = await import('../src/app/(portal)/chat/layout');
  return { Nav, NotificationsProvider, useChatUnread, ChatLayout };
};

const mount = async (on: boolean) => {
  const m = await withChat(on);
  let publish: (data: unknown) => void = () => {};
  let connected: () => void = () => {};
  const client = {
    on: (event: string, cb: (ctx: { data: unknown }) => void) => {
      if (event === 'publication') publish = (data) => cb({ data });
      else if (event === 'connected') connected = cb as () => void;
    },
    connect: () => {},
    disconnect: () => {},
  };
  const seen: unknown[] = [];
  const Probe = () => <p data-testid="chat-unread">{m.useChatUnread()}</p>;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <m.NotificationsProvider createClient={(getToken) => (void getToken(), client as never)}>
        <m.Nav menu={['my-work', 'chat', 'team']} />
        <Probe />
      </m.NotificationsProvider>
    </QueryClientProvider>,
  );
  return { ...m, publish: (d: unknown) => act(() => publish(d)), connect: () => act(() => connected()), seen };
};

describe('chat off', () => {
  it('shows no Chat menu entry, asks for no chat unread or last seen, and still gets a live token', async () => {
    const m = await mount(false);
    m.connect();
    expect(screen.queryByRole('link', { name: /Chat/ })).toBeNull();
    expect(screen.getByRole('link', { name: /My Work/ })).toBeTruthy();
    await waitFor(() => expect(calls).toContain('/chat/token'));
    expect(calls).not.toContain('/chat/unread');
    expect(calls).not.toContain('/chat/seen');
    // A chat event changes nothing.
    m.publish({ type: 'message', action: 'new', conversationId: 'c1', message: { id: '1' } });
    expect(calls).not.toContain('/chat/unread');
    expect(screen.getByTestId('chat-unread').textContent).toBe('0');
  });

  it('sends any chat page to My Work', async () => {
    const { ChatLayout } = await withChat(false);
    ChatLayout({ children: null });
    expect(redirect).toHaveBeenCalledWith('/my-work');
  });
});

describe('chat on', () => {
  it('shows Chat with its unread count and does not redirect', async () => {
    const m = await mount(true);
    m.connect();
    await waitFor(() => expect(screen.getByTestId('chat-unread').textContent).toBe('3'));
    expect(screen.getByRole('link', { name: /Chat/ })).toBeTruthy();
    expect(calls).toContain('/chat/seen');
    render(<>{m.ChatLayout({ children: <span>inside</span> })}</>);
    expect(redirect).not.toHaveBeenCalled();
    expect(screen.getByTestId('chat-shell')).toBeTruthy();
  });
});
