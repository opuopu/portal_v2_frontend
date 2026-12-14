import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// ADR 0043 follow-up: /meetings?meeting=<id> and /issues?issue=<id> open the page that holds the row, scroll to it and ring it.
// T-323: the lists are numbered pages, so the link looks through them one by one.

const state = vi.hoisted(() => ({ params: new URLSearchParams(), pages: [] as unknown[][], calls: [] as string[] }));

vi.mock('next/navigation', () => ({ useSearchParams: () => state.params }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/api', () => ({
  api: {
    request: async () => ({ sides: ['SALES'], teams: [], profiles: [] }),
    requestFull: async (path: string) => {
      if (path === '/work/me') return { data: { sides: ['SALES'], teams: [], profiles: [] }, meta: null };
      const page = new URL(`http://x${path}`).searchParams.get('page') ?? '';
      state.calls.push(page);
      const n = Number(page);
      const counts = { upcoming: 3, past: 0, open: 3, resolved: 0 };
      return { data: { counts, items: state.pages[n - 1] ?? [] }, meta: { page: n, limit: 20, total: state.pages.length, totalPage: state.pages.length } };
    },
  },
}));

import { MeetingsView } from '../src/components/work/meetings-page';
import { IssuesView } from '../src/components/work/issues-page';

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const meeting = (id: string) => ({ id, scheduledAt: '2026-12-01T10:00:00.000Z', note: `note ${id}`, scheduledBy: { id: 'x', fullName: 'Nadia' }, project: null, canChange: false });
const issue = (id: string) => ({
  id, reason: 'CUSTOM', reasonLabel: `reason ${id}`, summary: null, status: 'OPEN', version: 1, createdAt: '2026-12-01T10:00:00.000Z', raisedBy: { id: 'x', fullName: 'Nadia' },
  resolvedBy: null, resolvedAt: null, project: null, canChangeStatus: false, statusChoices: [],
});

afterEach(() => {
  cleanup();
  state.calls = [];
});

describe('deep link to a row', () => {
  it('meetings: looks through the pages until the meeting is found, then shows that page and rings it', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    state.params = new URLSearchParams('meeting=m3');
    state.pages = [[meeting('m1')], [meeting('m2')], [meeting('m3')]];
    wrap(<MeetingsView />);
    await waitFor(() => expect(document.getElementById('row-m3')?.className).toContain('ring-2'));
    expect([...new Set(state.calls)]).toEqual(['1', '2', '3']);
    expect(document.getElementById('row-m1')).toBeNull();
    expect(screen.getByText('Page 3 of 3')).toBeTruthy();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it('issues: rings the issue, and shows page 1 when the list ends without it', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    state.params = new URLSearchParams('issue=i2');
    state.pages = [[issue('i1')], [issue('i2')]];
    wrap(<IssuesView />);
    await waitFor(() => expect(document.getElementById('row-i2')?.className).toContain('ring-2'));
    cleanup();
    state.calls = [];
    state.params = new URLSearchParams('issue=gone');
    wrap(<IssuesView />);
    await screen.findByText('reason i1');
    expect([...new Set(state.calls)]).toEqual(['1', '2']);
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();
    expect(document.querySelector('.ring-2')).toBeNull();
  });

  it('does nothing without a link', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    state.params = new URLSearchParams();
    state.pages = [[meeting('m1')], [meeting('m2')]];
    wrap(<MeetingsView />);
    await waitFor(() => expect(document.getElementById('row-m1')).not.toBeNull());
    expect(document.querySelector('.ring-2')).toBeNull();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  });
});
