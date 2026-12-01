import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ access: {} as Record<string, unknown>, calls: [] as string[] }));

vi.mock('../src/lib/api', () => ({
  ApiError: class extends Error {
    errorSources: unknown[] = [];
  },
  api: {
    request: async (path: string) => {
      state.calls.push(path);
      if (path === '/auth/me/access') return state.access;
      return [];
    },
    requestFull: async (path: string) => {
      state.calls.push(path);
      return { data: [], meta: null };
    },
  },
}));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { ComplaintList } from '../src/components/complaints/complaint-list';
import { AnnouncementList } from '../src/components/announcements/announcement-list';

afterEach(cleanup);
beforeEach(() => {
  state.calls = [];
});

const show = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const base = { systemRole: 'USER', menu: ['more'], toolPermissions: [] as string[] };

describe('complaint list', () => {
  it('hides the manager list from a non-manager', async () => {
    state.access = { ...base, capabilities: { isComplaintManager: false } };
    show(<ComplaintList />);
    await screen.findByText(/You have not raised a complaint/);
    expect(screen.queryByRole('button', { name: 'All complaints' })).toBeNull();
    expect(state.calls.some((c) => c.startsWith('/complaints?'))).toBe(false);
    expect(state.calls.some((c) => c.startsWith('/complaints/me'))).toBe(true);
  });

  it('shows the manager list to a complaint manager', async () => {
    state.access = { ...base, capabilities: { isComplaintManager: true } };
    show(<ComplaintList />);
    expect(await screen.findByRole('button', { name: 'All complaints' })).toBeTruthy();
  });
});

describe('announcements', () => {
  it('hides the post button without the permission', async () => {
    state.access = { ...base };
    show(<AnnouncementList />);
    await screen.findByText(/No announcements yet/);
    expect(screen.queryByRole('button', { name: 'Post announcement' })).toBeNull();
  });

  it('shows the post button with the permission', async () => {
    state.access = { ...base, toolPermissions: ['ANNOUNCEMENT_CREATE'] };
    show(<AnnouncementList />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Post announcement' })).toBeTruthy());
  });
});
