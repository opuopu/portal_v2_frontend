import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api', () => ({
  api: {
    // ADR 0047: the unread count has its own route.
    request: async (path: string) => (path === '/notifications/unread-count' ? { count: 2 } : { token: 'x' }),
    requestFull: async () => ({ data: [], meta: { nextCursor: null } }),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { NotificationsProvider, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { useUnreadCount } from '../src/components/notifications/unread';
import { createTokenKeeper } from '../src/lib/realtime/token-keeper';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const jwt = (expSeconds: number) => `h.${btoa(JSON.stringify({ exp: expSeconds }))}.s`;

describe('token refresh', () => {
  beforeEach(() => vi.useFakeTimers());

  it('fetches the next token before the current one expires', async () => {
    // Each token lives 15 minutes from the moment it is issued, as the backend does.
    const fetchToken = vi.fn(async () => jwt(Math.floor(Date.now() / 1000) + 900));
    const keeper = createTokenKeeper(fetchToken);
    const first = await keeper.get();
    expect(fetchToken).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(13 * 60 * 1000);
    expect(fetchToken).toHaveBeenCalledTimes(1); // still 2 minutes before the refresh point

    await vi.advanceTimersByTimeAsync(90 * 1000); // 14.5 minutes: past exp - 60s, before exp
    expect(fetchToken).toHaveBeenCalledTimes(2);
    const second = await keeper.get();
    expect(second).not.toBe(first);
    expect(fetchToken).toHaveBeenCalledTimes(2); // handed the prefetched token, no extra call
    keeper.stop();
  });
});

describe('unread count', () => {
  it('goes up by one when a notification event arrives, and reloads after a reconnect', async () => {
    let publish: (data: unknown) => void = () => {};
    let connected: () => void = () => {};
    const client: RealtimeClient = {
      on: ((event: string, cb: (ctx: { data: unknown }) => void) => {
        if (event === 'publication') publish = (data) => cb({ data });
        else if (event === 'connected') connected = cb as () => void;
      }) as RealtimeClient['on'],
      connect: () => {},
      disconnect: () => {},
    };
    const sound = vi.fn();
    const Count = () => <p data-testid="count">{useUnreadCount()}</p>;
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <NotificationsProvider createClient={() => client} sound={sound}>
          <Count />
        </NotificationsProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('2'));

    act(() =>
      publish({
        type: 'notification',
        notification: { id: '9', type: 'UPDATE_WAITING', payload: { clientName: 'Acme', orderNumber: 'FO1' }, createdAt: '2026-11-26T00:00:00Z' },
      }),
    );
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('3'));
    expect(screen.getByText(/Acme is waiting on you/)).toBeTruthy();
    expect(sound).toHaveBeenCalledTimes(1);

    act(() => publish({ type: 'chat-message' }));
    expect(screen.getByTestId('count').textContent).toBe('3');
    expect(sound).toHaveBeenCalledTimes(1);

    act(() => connected()); // first connect: nothing to reload
    act(() => connected()); // reconnect: the count is reloaded from the API
    await waitFor(() => expect(screen.getByTestId('count').textContent).toBe('2'));
  });
});
