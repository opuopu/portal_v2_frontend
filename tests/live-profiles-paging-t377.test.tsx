import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-377: each Live profiles list shows 20 rows, with page numbers under it.

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => '/live-profiles', useSearchParams: () => null }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER', menu: [], toolPermissions: [], capabilities: { canSeeLiveProfiles: true, canSeeProfilesBoard: true }, features: {} }, isLoading: false }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));

import { ProfilesCover } from '../src/components/shifts/lead-profiles';
import type { BoardData, BoardRow } from '../src/components/shifts/profiles-board';

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const FREE = { take: false, release: false, give: true, temporary: true };
const free = (n: number): BoardRow[] =>
  Array.from({ length: n }, (_, i) => ({ profileId: `f${i}`, name: `Free ${String(i).padStart(2, '0')}`, teamId: 't1', holder: null, since: null, openProjects: 0, openRequests: 0, openTickets: 0, waiting: 0, oldestWaitAt: null, can: FREE }));
const board = (n: number): BoardData => ({
  viewer: { userId: 'u1', canHold: false, onShift: false },
  teams: [{ teamId: 't1', name: 'Code Crafters', leads: true, members: [] }],
  profiles: free(n),
});
const rows = () => document.querySelectorAll('[data-free]').length;
const pages = () => screen.queryByRole('navigation', { name: 'Pages of free profiles' });

afterEach(cleanup);

describe('Live profiles paging (T-377)', () => {
  it('45 free profiles: 20 rows a page, the last page has 5', () => {
    wrap(<ProfilesCover data={board(45)} />);
    expect(rows()).toBe(20);
    const nav = within(pages() as HTMLElement);
    expect(nav.getByText('1 to 20 of 45')).toBeTruthy();
    fireEvent.click(nav.getByRole('button', { name: 'Page 3' }));
    expect(rows()).toBe(5);
    expect(nav.getByRole('button', { name: 'Page 3' }).getAttribute('aria-current')).toBe('page');
    expect((nav.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('20 or fewer free profiles have no page buttons', () => {
    wrap(<ProfilesCover data={board(20)} />);
    expect(rows()).toBe(20);
    expect(pages()).toBeNull();
  });
});
