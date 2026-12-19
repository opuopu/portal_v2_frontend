import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

import { ForgetOnLogout } from '../src/app/providers';
import { LoginForm } from '../src/app/(auth)/login/login-form';
import { AuthGate } from '../src/components/auth-gate';
import { createApiClient } from '../src/lib/api/client';
import { SessionProvider, useSession } from '../src/lib/auth/session';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const clientWith = (handler: (path: string) => Response) =>
  createApiClient({
    baseUrl: 'http://api.test',
    fetchImpl: (async (url: RequestInfo | URL) => handler(String(url).replace('http://api.test', ''))) as typeof fetch,
  });

const USER = { id: 'u1', name: 'Rina', employeeId: 'E1' };

beforeEach(() => replace.mockClear());
afterEach(cleanup);

describe('portal route guard', () => {
  it('redirects to login and shows nothing when there is no session', async () => {
    const client = clientWith(() => json(401, { success: false, message: 'You are not logged in' }));
    render(
      <SessionProvider client={client}>
        <AuthGate>
          <p>secret page</p>
        </AuthGate>
      </SessionProvider>,
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
    expect(screen.queryByText('secret page')).toBeNull();
  });

  it('shows the page when the refresh cookie brings the session back', async () => {
    const client = clientWith((path) =>
      path === '/auth/refresh' ? json(200, { success: true, data: { accessToken: 't' } }) : json(200, { success: true, data: USER }),
    );
    render(
      <SessionProvider client={client}>
        <AuthGate>
          <p>secret page</p>
        </AuthGate>
      </SessionProvider>,
    );
    expect(await screen.findByText('secret page')).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();
  });
});

describe('login form', () => {
  const setup = (loginResponse: Response) => {
    const client = clientWith((path) => (path === '/auth/login' ? loginResponse : json(401, { success: false })));
    render(
      <SessionProvider client={client}>
        <LoginForm />
      </SessionProvider>,
    );
  };
  const fill = (id: string, password: string) => {
    fireEvent.change(screen.getByLabelText('Email or Employee ID'), { target: { value: id } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
  };

  it('shows a message at each empty field and sends nothing', async () => {
    setup(json(200, {}));
    fireEvent.click(screen.getByRole('button', { name: 'Log in' }));
    expect(await screen.findByText('Enter your email or employee ID.')).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
  });

  it('shows one message at the password field for any wrong login, never saying if the account exists', async () => {
    setup(json(401, { success: false, message: 'Invalid employee ID or password' }));
    fill('E404', 'nope');
    const msg = await screen.findByText(/Email, employee ID or password is not right/);
    expect(msg.id).toBe('password-error');
    expect(document.body.textContent).not.toMatch(/exist|not found|no such|unknown user/i);
  });

  it('goes to the home dashboard after a good login', async () => {
    setup(json(200, { success: true, data: { accessToken: 'tok', user: USER } }));
    fill('E1', 'right');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
  });

  it('says to wait when the limit is hit', async () => {
    setup(json(429, { success: false, message: 'Too many attempts' }));
    fill('E1', 'x');
    expect(await screen.findByText(/Too many attempts/)).toBeTruthy();
  });
});

describe('one browser, two people', () => {
  function LogOut() {
    const { status, logout } = useSession();
    return status === 'authenticated' ? <button onClick={() => void logout()}>Log out</button> : <p>signed out</p>;
  }

  it('forgets everything the first person loaded when they log out', async () => {
    const client = clientWith((path) =>
      path === '/auth/refresh' ? json(200, { success: true, data: { accessToken: 't' } }) : json(200, { success: true, data: USER }),
    );
    const queries = new QueryClient();
    queries.setQueryData(['scope'], { role: 'leader' });
    render(
      <QueryClientProvider client={queries}>
        <SessionProvider client={client}>
          <ForgetOnLogout />
          <LogOut />
        </SessionProvider>
      </QueryClientProvider>,
    );
    const button = await screen.findByRole('button', { name: 'Log out' });
    expect(queries.getQueryData(['scope'])).toEqual({ role: 'leader' });
    fireEvent.click(button);
    await screen.findByText('signed out');
    await waitFor(() => expect(queries.getQueryData(['scope'])).toBeUndefined());
  });

  it('after Log out goes to plain login, but a session that ended by itself comes back to the same page', async () => {
    window.history.pushState({}, '', '/quality-check');
    try {
      const client = clientWith((path) =>
        path === '/auth/refresh' ? json(200, { success: true, data: { accessToken: 't' } }) : json(200, { success: true, data: USER }),
      );
      const first = render(
        <SessionProvider client={client}>
          <LogOut />
          <AuthGate>
            <p>secret page</p>
          </AuthGate>
        </SessionProvider>,
      );
      fireEvent.click(await screen.findByRole('button', { name: 'Log out' }));
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
      expect(replace).toHaveBeenCalledTimes(1);
      first.unmount();
      replace.mockClear();

      render(
        <SessionProvider client={clientWith(() => json(401, { success: false }))}>
          <AuthGate>
            <p>secret page</p>
          </AuthGate>
        </SessionProvider>,
      );
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/login?next=%2Fquality-check'));
    } finally {
      window.history.pushState({}, '', '/');
    }
  });
});
