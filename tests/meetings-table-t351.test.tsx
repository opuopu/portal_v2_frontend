import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-351 / ADR 0089: the Meetings page as a table, the Zoom logo, details dialog and the Project and From / To filters.

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  const requestFull = async (p: string) => {
    const r = await request(p);
    return r?.paged ?? { data: r, meta: null };
  };
  return { api: { request, requestFull }, ApiError: class extends Error {} };
});

import { api } from '../src/lib/api';
import { MeetingsView } from '../src/components/work/meetings-page';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MeetingsView /></QueryClientProvider>);
const person = { id: 'u', fullName: 'Nadia Rahman' };
const meetingsCalls = () => request.mock.calls.map((c) => c[0] as string).filter((u) => u?.startsWith('/work/meetings?'));

const items = [
  { id: 'm1', scheduledAt: '2030-12-20T10:00:00Z', note: 'Agenda: logo', link: 'https://zoom.example.test/j/1', joins: [{ id: 'a', fullName: 'Rakib Hasan' }], scheduledBy: person, project: { id: 'p1', orderNumber: 'ORD-1', name: 'Harbor site', clientName: 'Harbor Bites', profileName: 'ProfX' }, canChange: true },
  { id: 'm2', scheduledAt: '2030-12-21T10:00:00Z', note: null, link: null, scheduledBy: person, project: { id: 'p2', orderNumber: 'ORD-2', name: 'Acme app', clientName: 'Acme', profileName: 'ProfY' }, canChange: false },
];

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (url?: string) => {
    if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [] };
    if (url?.startsWith('/work/meetings?')) return { paged: { data: { counts: { upcoming: 2, past: 0 }, items }, meta: { page: 1, limit: 20, total: 2, totalPage: 1 } } };
    if (url?.startsWith('/projects?')) return [{ id: 'p9', clientUserId: 'Zed Co', profileName: 'ProfZ', orderNumber: 'ORD-9' }];
    return [];
  });
});
afterEach(cleanup);

describe('meetings table (T-351)', () => {
  it('shows one card per meeting with the time, Client || profile, who joins and View details', async () => {
    wrap();
    expect(await screen.findByText('Harbor Bites')).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Meetings' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('|| ProfX')).toBeTruthy();
    expect(screen.getByText('Acme')).toBeTruthy();
    // 10:00 UTC is 4:00 PM in Dhaka.
    expect(screen.getAllByText(/4:00 PM/).length).toBe(2);
    expect(screen.getByText('With Rakib Hasan')).toBeTruthy();
    expect(screen.getByText('Scheduled by Nadia Rahman')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^View details of/ })).toHaveLength(2);
  });

  it('a card has no Join button; the link is only in View details, and only when there is one', async () => {
    wrap();
    await screen.findByText('Harbor Bites');
    expect(screen.queryAllByRole('link', { name: /^Join/ })).toHaveLength(0);
    expect(screen.queryAllByRole('button', { name: /^Join/ })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'View details of Harbor Bites' }));
    const link = within(screen.getByRole('dialog')).getByRole('link', { name: 'https://zoom.example.test/j/1' });
    expect(link.getAttribute('href')).toBe('https://zoom.example.test/j/1');
    expect(link.getAttribute('target')).toBe('_blank');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'View details of Acme' }));
    expect(within(screen.getByRole('dialog')).queryByRole('link', { name: /zoom/ })).toBeNull();
  });

  it("marks today's meeting (data-today) and no other", async () => {
    const soon = new Date();
    items[0] = { ...items[0], scheduledAt: soon.toISOString() };
    try {
      wrap();
      await screen.findByText('Harbor Bites');
      const cards = within(screen.getByRole('list', { name: 'Meetings' })).getAllByRole('listitem');
      expect(cards[0].hasAttribute('data-today')).toBe(true);
      expect(cards[1].hasAttribute('data-today')).toBe(false);
    } finally {
      items[0] = { ...items[0], scheduledAt: '2030-12-20T10:00:00Z' };
    }
  });

  it('View details shows notes, attendees and the actions', async () => {
    wrap();
    await screen.findByText('Harbor Bites');
    fireEvent.click(screen.getByRole('button', { name: 'View details of Harbor Bites' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Agenda: logo');
    expect(dialog.textContent).toContain('Rakib Hasan');
    expect(screen.getByRole('button', { name: 'Reschedule' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel meeting' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'View details of Acme' }));
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
  });

  it('sends the From and To dates and the picked project, back on page 1', async () => {
    wrap();
    await screen.findByText('Harbor Bites');
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Date range' }));
    fireEvent.click(screen.getByRole('button', { name: 'This month' }));
    await waitFor(() => expect(meetingsCalls().at(-1)).toMatch(/from=\d{4}-\d{2}-01/));
    expect(meetingsCalls().at(-1)).toMatch(/to=\d{4}-\d{2}-\d{2}/);
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'zed' } });
    fireEvent.click(await screen.findByRole('button', { name: 'ORD-9 · Zed Co · ProfZ' }));
    await waitFor(() => expect(meetingsCalls().at(-1)).toContain('projectId=p9'));
    expect(meetingsCalls().at(-1)).toContain('page=1');
  });
});
