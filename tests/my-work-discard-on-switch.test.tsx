import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Opening another project over a filled post panel asks first, as the panel's Cancel does.

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: true, ai: true, dailyLog: true }), featuresOf: () => ({ clientUpdates: true, ai: true, dailyLog: true }) }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: { limit: 30, nextCursor: null, at: '2026-11-30T00:00:00.000Z', changedIds: [] } }) } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER' }, isLoading: false }) }));
vi.mock('../src/components/work/work-project', async () => {
  const { PostPanel } = await vi.importActual<typeof import('../src/components/work/work-composer')>('../src/components/work/work-composer');
  return {
    ProjectPane: ({ projectId }: { projectId: string }) => (
      <div>
        <p>{`open:${projectId}`}</p>
        <PostPanel side="OPERATION" order={`O-${projectId}`} onClose={() => {}} onPost={async () => {}} />
      </div>
    ),
    projectKey: (id: string) => ['work', 'project', id],
  };
});

import { api } from '../src/lib/api';
import { MyWorkScreen } from '../src/components/work/my-work-screen';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const row = (id: string, client: string) => ({
  id, orderNumber: `O-${id}`, clientName: client, profileName: 'Logo', status: 'WIP', dueAt: null, operationTeam: 'Ops A', salesTeam: 'Sales A', name: `${client} | Logo`, amountCents: 125000,
  lastLine: null, newCount: 0, late: false, unread: false, activityAt: new Date().toISOString(), canClose: false,
});

beforeEach(() => {
  request.mockReset();
  window.localStorage.clear();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [] };
    if (url.startsWith('/work/open-projects')) return [row('p1', 'Maria99'), row('p2', 'Karim22')];
    if (url.startsWith('/work/tab-counts')) return { open: 2, wip: 0, maintenance: 0, delivered: 0 };
    if (url === '/work/sync-status') return { lastSuccessAt: null };
    return [];
  });
});
afterEach(cleanup);

describe('switching project in My Work', () => {
  it('asks before dropping a filled post panel; Keep writing stays, Discard opens the other project', async () => {
    wrap(<MyWorkScreen side={null} initialProject="p1" />);
    expect(await screen.findByText('open:p1')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Work update text' }), { target: { value: 'Half of the logo notes' } });

    fireEvent.click(await screen.findByText('Karim22 | Logo'));
    const ask = screen.getByRole('dialog', { name: 'Discard this update?' });
    expect(within(ask).getByText('What you wrote will be lost.')).toBeTruthy();
    fireEvent.click(within(ask).getByRole('button', { name: 'Keep writing' }));
    expect(screen.queryByRole('dialog', { name: 'Discard this update?' })).toBeNull();
    expect(screen.getByText('open:p1')).toBeTruthy();
    expect(screen.getByDisplayValue('Half of the logo notes')).toBeTruthy();

    fireEvent.click(screen.getByText('Karim22 | Logo'));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Discard this update?' })).getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('open:p2')).toBeTruthy();
  });

  it('switches at once when the panel is empty', async () => {
    wrap(<MyWorkScreen side={null} initialProject="p1" />);
    expect(await screen.findByText('open:p1')).toBeTruthy();
    fireEvent.click(await screen.findByText('Karim22 | Logo'));
    expect(screen.queryByRole('dialog', { name: 'Discard this update?' })).toBeNull();
    expect(await screen.findByText('open:p2')).toBeTruthy();
  });
});
