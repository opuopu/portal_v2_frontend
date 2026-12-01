import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { ForgotPasswordForm, RESET_SENT_MESSAGE } from '../src/components/auth/forgot-password-form';
import { TokenPasswordForm } from '../src/components/auth/token-password-form';
import { createApiClient } from '../src/lib/api/client';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const clientWith = (handler: (path: string, init?: RequestInit) => Response) =>
  createApiClient({
    baseUrl: 'http://api.test',
    fetchImpl: (async (url: RequestInfo | URL, init?: RequestInit) => handler(String(url).replace('http://api.test', ''), init)) as typeof fetch,
  });

beforeEach(() => {
  window.location.hash = '';
});
afterEach(cleanup);

const setHash = (h: string) => window.history.replaceState(null, '', '/x' + h);

describe('set password from a link', () => {
  const props = {
    path: '/invites/accept' as const,
    title: 'Welcome',
    submitLabel: 'Set password',
    doneMessage: 'Done.',
    retry: { href: '/login', label: 'Ask for a new link' },
  };

  it('shows the server message and a way forward when the token is expired', async () => {
    setHash('#token=old');
    const client = clientWith(() => json(400, { success: false, message: 'This invite link is invalid or has expired' }));
    render(<TokenPasswordForm {...props} client={client} />);
    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'longenough1' } });
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'longenough1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This invite link is invalid or has expired');
    expect(screen.getByRole('link', { name: 'Ask for a new link' })).toBeTruthy();
  });

  it('removes the token from the address bar', async () => {
    setHash('#token=abc');
    render(<TokenPasswordForm {...props} client={clientWith(() => json(200, { success: true, data: null }))} />);
    await screen.findByLabelText('New password');
    expect(window.location.hash).toBe('');
  });

  it('rejects mismatched passwords without calling the server', async () => {
    setHash('#token=abc');
    const spy = vi.fn(() => json(200, { success: true, data: null }));
    render(<TokenPasswordForm {...props} client={clientWith(spy)} />);
    fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'longenough1' } });
    fireEvent.change(screen.getByLabelText('Type it again'), { target: { value: 'different12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Set password' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/not the same/);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('forgot password', () => {
  it('shows the same message for any email', async () => {
    const seen: string[] = [];
    for (const email of ['real@example.com', 'nobody@example.com']) {
      const client = clientWith(() => json(200, { success: true, message: 'x', data: null }));
      render(<ForgotPasswordForm client={client} />);
      fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
      fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
      await waitFor(() => expect(screen.getByRole('status')).toBeTruthy());
      seen.push(screen.getByRole('status').textContent ?? '');
      cleanup();
    }
    expect(seen[0]).toBe(RESET_SENT_MESSAGE);
    expect(seen[1]).toBe(seen[0]);
  });
});
