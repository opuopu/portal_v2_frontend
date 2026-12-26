import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-191 (ADR 0040): Add maintenance project, plus the project Refresh timer and the update bar count rules.

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(async () => 'key-1'), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', async () => {
  const real = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { api: { request: vi.fn(), requestFull: vi.fn(async () => ({ data: [], meta: { unreadCount: 0 } })) }, ApiError: real.ApiError };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER' }, isLoading: false }) }));
vi.mock('../src/components/work/work-project', () => ({ ProjectPane: ({ projectId }: { projectId: string }) => <p>open:{projectId}</p>, projectKey: (id: string) => ['work', 'project', id] }));

import { api, ApiError } from '../src/lib/api';
import { MyWorkScreen } from '../src/components/work/my-work-screen';
import { NotificationsProvider, type RealtimeClient } from '../src/components/notifications/notifications-provider';
import { useWorkUpdates } from '../src/lib/work/updates';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const posts: unknown[] = [];
let lookupReply: { matches: unknown[]; existing: unknown } = { matches: [], existing: null };
let createError: unknown = null;

beforeEach(() => {
  posts.length = 0;
  lookupReply = { matches: [], existing: null };
  createError = null;
  request.mockReset();
  request.mockImplementation(async (url: string, init?: { method?: string; body?: unknown }) => {
    if (url === '/work/me') return { sides: ['SALES'], readOnly: false, teams: [], profiles: [] };
    if (url === '/work/maintenance/options')
      return { profiles: [{ id: 'pr1', name: 'Alpha' }], teams: [{ id: 't1', name: 'Code Crafters' }], newProfile: { allowed: true, teamName: 'Sales A' } };
    if (url.startsWith('/work/maintenance/lookup')) return lookupReply;
    if (url === '/work/maintenance' && init?.method === 'POST') {
      posts.push(init.body);
      if (createError) throw createError;
      return { projectId: 'new1' };
    }
    if (url === '/work/sync-status') return { lastSuccessAt: null };
    return [];
  });
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ADR 0088: Sales opens on My tickets; Add maintenance project is in the "More list actions" menu (no Maintenance list).
const openForm = async (side: 'SALES' | 'OPERATION' | null) => {
  wrap(<MyWorkScreen side={side} />);
  if (side === 'SALES') fireEvent.click(await screen.findByRole('button', { name: 'More list actions' }));
  else fireEvent.click(await screen.findByRole('tab', { name: /Maintenance/ }));
};
const startForm = async () => fireEvent.click(await screen.findByRole('menuitem', { name: 'Add maintenance project' }));
const fill = async (profile: 'Alpha' | null = 'Alpha') => {
  await screen.findByRole('button', { name: 'Alpha' });
  fireEvent.change(screen.getByLabelText('Client User ID'), { target: { value: 'client9' } });
  if (profile) {
    fireEvent.change(screen.getByLabelText('Profile'), { target: { value: 'alp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Alpha' }));
  }
  fireEvent.change(screen.getByLabelText('Operation team'), { target: { value: 't1' } });
  fireEvent.change(screen.getByLabelText('First message'), { target: { value: 'Please take over' } });
};

describe('button visibility', () => {
  it('shows for Sales only', async () => {
    await openForm('SALES');
    expect(await screen.findByRole('menuitem', { name: 'Add maintenance project' })).toBeTruthy();
    // ADR 0088: the menu no longer switches to WIP, Maintenance or Delivered, and Import from KAM is the Add project button.
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Add maintenance project']);
    cleanup();
    await openForm(null);
    await screen.findByRole('tab', { name: /Maintenance/ });
    expect(screen.queryByRole('button', { name: 'Add maintenance project' })).toBeNull();
    cleanup();
    // T-323: Operation has My tickets, with no Maintenance list to switch to.
    wrap(<MyWorkScreen side="OPERATION" />);
    await screen.findByRole('heading', { level: 1, name: 'Projects' });
    expect(screen.queryByRole('tab', { name: /Maintenance/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add maintenance project' })).toBeNull();
  });
});

describe('form', () => {
  it('a suggestion opens that project and creates nothing', async () => {
    lookupReply = { matches: [{ id: 'px', name: 'client9 | Alpha | $5', tab: 'DELIVERED' }], existing: null };
    await openForm('SALES');
    await startForm();
    fireEvent.change(screen.getByLabelText('Client User ID'), { target: { value: 'client9' } });
    fireEvent.click(await screen.findByRole('button', { name: 'client9 | Alpha | $5 · Delivered' }));
    expect(await screen.findByText('open:px')).toBeTruthy();
    expect(screen.queryByLabelText('Client User ID')).toBeNull();
    expect(posts).toEqual([]);
  });

  it('an existing project replaces Create with Open it', async () => {
    lookupReply = { matches: [], existing: { id: 'px', name: 'client9 | Alpha | $5', tab: 'WIP' } };
    await openForm('SALES');
    await startForm();
    await fill();
    const btn = await screen.findByRole('button', { name: 'This project already exists · Open it' });
    expect(screen.queryByRole('button', { name: 'Create' })).toBeNull();
    fireEvent.click(btn);
    expect(await screen.findByText('open:px')).toBeTruthy();
    expect(posts).toEqual([]);
  });

  it('create posts the form and opens the new project', async () => {
    await openForm('SALES');
    await startForm();
    await fill();
    fireEvent.change(screen.getByLabelText(/Total Project Value/), { target: { value: '1200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('open:new1')).toBeTruthy();
    expect(posts).toEqual([{ clientUserId: 'client9', profileId: 'pr1', teamId: 't1', body: 'Please take over', attachments: [], totalValue: 1200 }]);
  });

  it('a 409 shows the already exists state', async () => {
    await openForm('SALES');
    await startForm();
    await fill();
    createError = new ApiError(409, 'exists');
    lookupReply = { matches: [], existing: { id: 'px', name: 'n', tab: 'WIP' } };
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByRole('button', { name: 'This project already exists · Open it' })).toBeTruthy();
  });

  it('ADR 0127: the profile search finds a profile; Change clears it; an exact name in another case offers no new profile', async () => {
    await openForm('SALES');
    await startForm();
    await fill();
    expect(screen.getByLabelText('Chosen profile').textContent).toContain('Alpha');
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.change(screen.getByLabelText('Profile'), { target: { value: ' ALPHA ' } });
    expect(screen.getByRole('button', { name: 'Alpha' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /as a new profile/ })).toBeNull();
  });

  it('ADR 0127: a name with no match can be added as a new profile, and the form sends newProfileName', async () => {
    await openForm('SALES');
    await startForm();
    await fill(null);
    fireEvent.change(screen.getByLabelText('Profile'), { target: { value: 'Zed   Pro' } });
    expect(screen.getByText('No profile called “Zed Pro” in the portal.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '+ Add “Zed Pro” as a new profile' }));
    expect(screen.getByText('New profile · will be added to your team, Sales A')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Operation team'), { target: { value: 't1' } });
    fireEvent.change(screen.getByLabelText('First message'), { target: { value: 'Please take over' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('open:new1')).toBeTruthy();
    expect(posts).toEqual([{ clientUserId: 'client9', newProfileName: 'Zed Pro', teamId: 't1', body: 'Please take over', attachments: [] }]);
  });

  it('shows errors at the fields when empty', async () => {
    await openForm('SALES');
    await startForm();
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Enter the Client User ID.')).toBeTruthy();
    expect(screen.getByText('Choose a profile.')).toBeTruthy();
    expect(screen.getByText('Choose an Operation team.')).toBeTruthy();
    expect(screen.getByText('Write a message or attach a file.')).toBeTruthy();
    expect(posts).toEqual([]);
  });
});

describe('updates bar count', () => {
  function Bar() {
    const u = useWorkUpdates(null);
    return <p>count:{u.count}</p>;
  }
  const handlers: Record<string, () => void> = {};
  let publish: (d: unknown) => void = () => {};
  const client: RealtimeClient = {
    on: ((event: string, cb: (ctx: { data: unknown }) => void) => {
      if (event === 'publication') publish = (data) => cb({ data });
      else handlers[event] = cb as () => void;
    }) as RealtimeClient['on'],
    connect: () => {},
    disconnect: () => {},
  };

  it('skips my own work_changed and a reconnect, counts someone else', async () => {
    wrap(
      <NotificationsProvider createClient={() => client}>
        <Bar />
      </NotificationsProvider>,
    );
    await screen.findByText('count:0');
    act(() => handlers.connected());
    act(() => handlers.connected()); // second one is a reconnect
    act(() => publish({ type: 'work_changed', projectId: 'p1', byId: 'me' }));
    await waitFor(() => expect(screen.getByText('count:0')).toBeTruthy());
    act(() => publish({ type: 'work_changed', projectId: 'p1', byId: 'other' }));
    expect(await screen.findByText('count:1')).toBeTruthy();
  });
});
