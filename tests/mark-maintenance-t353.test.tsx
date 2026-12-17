import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-353 / ADR 0090: "Mark as maintenance" in the More actions menu of a delivered project.

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

import { noteFor, type WorkEvent } from '../src/lib/work/v2';

afterEach(cleanup);

const head = {
  id: 'p1', orderNumber: 'ORD-1', name: 'Harbor | wx_a | $500', amountMissing: false, noTeam: false, operationTeamId: 't1',
  clientName: 'Harbor', profileName: 'wx_a', status: 'DELIVERED', dueAt: null, operationTeam: 'Code Crafters', salesTeam: 'Sales A',
};

const renderPane = async (over: Record<string, unknown>, status = 'DELIVERED') => {
  vi.resetModules();
  const base = {
    project: { ...head, status }, mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '1', syncedAt: new Date().toISOString(),
    items: [], events: [], open: true, canClose: false, ...over,
  };
  const request = vi.fn(async (path: string) => {
    if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
    if (path === '/notifications/read-item') return { count: 0 };
    if (path.endsWith('/maintenance')) return { id: 'p1', status: 'MAINTENANCE' };
    return base;
  });
  vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) } }));
  vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
  const RQ = await import('@tanstack/react-query');
  const { ProjectPane } = await import('../src/components/work/work-project');
  const notify = vi.fn();
  render(
    <RQ.QueryClientProvider client={new RQ.QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProjectPane projectId="p1" focusId={null} notify={notify} offline={false} onBack={() => {}} />
    </RQ.QueryClientProvider>,
  );
  expect((await screen.findByRole('heading', { level: 2 })).textContent).toBe('Harbor || wx_a');
  const more = screen.queryByRole('button', { name: 'More actions' });
  if (more) fireEvent.click(more);
  return { request, notify };
};

const posts = (request: ReturnType<typeof vi.fn>) => request.mock.calls.filter((c) => String(c[0]).endsWith('/maintenance'));

describe('Mark as maintenance', () => {
  it('asks once, then posts and tells the user', async () => {
    const { request, notify } = await renderPane({ canMarkMaintenance: true });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as maintenance' }));
    expect(screen.getByText('Move this delivered project to Maintenance?')).toBeTruthy();
    expect(posts(request)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Mark as maintenance' }));
    await waitFor(() => expect(posts(request)).toHaveLength(1));
    expect(posts(request)[0][0]).toBe('/work/projects/p1/maintenance');
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'Project moved to Maintenance' }));
    expect(screen.queryByText('Move this delivered project to Maintenance?')).toBeNull();
  });

  it('Cancel closes the question without posting', async () => {
    const { request } = await renderPane({ canMarkMaintenance: true });
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mark as maintenance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Move this delivered project to Maintenance?')).toBeNull();
    expect(posts(request)).toHaveLength(0);
  });

  it('is hidden without the permission or when the project is not delivered', async () => {
    await renderPane({ canMarkMaintenance: false });
    expect(screen.queryByRole('menuitem', { name: 'Mark as maintenance' })).toBeNull();
    cleanup();
    await renderPane({ canMarkMaintenance: true }, 'MAINTENANCE');
    expect(screen.queryByRole('menuitem', { name: 'Mark as maintenance' })).toBeNull();
  });

  it('the history line names who moved it', () => {
    const e = { id: '1', itemId: null, type: 'KAM_STATUS', meta: { from: 'DELIVERED', to: 'MAINTENANCE', manual: true }, at: '2026-12-14T09:05:00.000Z', actor: { id: 'u1', fullName: 'Nadia Rahman', side: 'SALES' } } as WorkEvent;
    expect(noteFor(e)?.text).toMatch(/^Nadia moved the project to Maintenance · /);
    expect(noteFor({ ...e, meta: { from: 'WIP', to: 'DELIVERED' }, actor: null } as WorkEvent)?.text).toBe('Status changed to Delivered (KAM sheet)');
  });
});
