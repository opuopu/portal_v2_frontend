import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: (to: string) => window.history.replaceState(null, '', to) }) }));

// T-262 (ADR 0058): Import from KAM cards, Sync from KAM, Sync status now, Portal Bot bubble.

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  const request = vi.fn();
  return { ApiError, api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER' }, isLoading: false }) }));

import { api, ApiError } from '../src/lib/api';
import { KamCard, KamImportDialog, SyncStatusNow } from '../src/components/work/kam-import';
import { ProjectPane } from '../src/components/work/work-project';
import { History } from '../src/components/work/work-history';
import { dhakaTime, kamMoney, teamNote, type KamImportRow } from '../src/lib/work/kam-import';
import type { ProjectView } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const row = (extra: Partial<KamImportRow> = {}): KamImportRow => ({
  clientUserId: '12345',
  profileName: 'AppCake',
  profileId: 'pr1',
  profileKnown: true,
  totalValueCents: '25000',
  instructionUrl: 'https://docs.example.com/sheet',
  deliveredBy: 'Tech Squad',
  teamId: 't1',
  teamName: 'Tech Squad',
  sheetRows: [14],
  rowCount: 1,
  missing: [],
  existing: null,
  name: '12345 | AppCake | $250',
  ...extra,
});

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
});

describe('KAM import card', () => {
  const card = (r: KamImportRow) => render(<ul><KamCard row={r} busy={false} error="" onCreate={vi.fn()} onOpen={vi.fn()} /></ul>);

  it('shows the fields with the ADR wording and an enabled Create', () => {
    card(row());
    expect(screen.getByText('Profile')).toBeTruthy();
    expect(screen.getByText('Total Project Value')).toBeTruthy();
    expect(screen.getByText('$250')).toBeTruthy();
    const link = screen.getByRole('link', { name: 'https://docs.example.com/sheet' });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getByText('Sheet row 14 (info only)')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Create project' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('says how many rows share the key', () => {
    card(row({ sheetRows: [9, 14, 20], rowCount: 3 }));
    expect(screen.getByText(/3 rows in the sheet; showing the latest/)).toBeTruthy();
  });

  it('blocks Create and lists the missing fields', () => {
    card(row({ missing: ['Amount', 'Instruction Sheet'], totalValueCents: null, instructionUrl: null }));
    expect(screen.getByRole('alert').textContent).toBe('Fill these in the KAM sheet first, then try again: Amount, Instruction Sheet.');
    expect((screen.getByRole('button', { name: 'Create project' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows Already in portal with Open project instead of Create', () => {
    const onOpen = vi.fn();
    render(<ul><KamCard row={row({ existing: { id: 'p9', name: 'Old' } })} busy={false} error="" onCreate={vi.fn()} onOpen={onOpen} /></ul>);
    expect(screen.getByText('Already in portal')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create project' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open project' }));
    expect(onOpen).toHaveBeenCalledWith('p9', 'Old');
  });

  // T-272: "New order" mark and "Create new thread".
  const withNew = row({ existing: { id: 'p9', name: 'Old' }, newOrders: [{ orderNumber: 'FO2210', missing: [] }] });
  const addCard = (r: KamImportRow, canAddOrder: boolean | undefined, onAddOrder = vi.fn()) => {
    render(<ul><KamCard row={r} busy={false} error="" onCreate={vi.fn()} onOpen={vi.fn()} canAddOrder={canAddOrder} onAddOrder={onAddOrder} /></ul>);
    return onAddOrder;
  };

  it('marks a new order and lets Sales add it to the project', () => {
    const onAddOrder = addCard(withNew, true);
    expect(screen.getByText('New order')).toBeTruthy();
    expect(screen.getByText('Already in portal')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create project' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create new thread' }));
    expect(onAddOrder).toHaveBeenCalledTimes(1);
  });

  it('hides Create new thread for an Ops member and a Viewer', () => {
    addCard(withNew, false);
    expect(screen.queryByRole('button', { name: 'Create new thread' })).toBeNull();
    cleanup();
    addCard(withNew, undefined);
    expect(screen.queryByRole('button', { name: 'Create new thread' })).toBeNull();
  });

  it('shows no mark or button without a new order', () => {
    addCard(row({ existing: { id: 'p9', name: 'Old' }, newOrders: [] }), true);
    expect(screen.queryByText('New order')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create new thread' })).toBeNull();
  });

  it('says what a new order still needs in the sheet', () => {
    addCard(row({ existing: { id: 'p9', name: 'Old' }, newOrders: [{ orderNumber: 'FO2210', missing: ['Amount'] }] }), true);
    expect(screen.getByRole('alert').textContent).toBe('Fill these in the KAM sheet first, then try again: Amount.');
  });

  it('disables a profile that is not in the portal', () => {
    card(row({ profileKnown: false, profileId: null }));
    expect(screen.getByText('This profile is not set up in the portal yet. Ask an admin to add it.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Create project' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('notes a missing or unmapped team but still allows Create', () => {
    expect(teamNote({ deliveredBy: null, teamId: null })).toBe('Delivered By is empty. The Managers of its service line will give it to a team.');
    expect(teamNote({ deliveredBy: 'Pixel Crew', teamId: null })).toBe('Delivered By: "Pixel Crew" is not linked to a team. The Managers of its service line will give it to a team.');
    expect(teamNote({ deliveredBy: 'Tech Squad', teamId: 't1' })).toBeNull();
    card(row({ deliveredBy: 'Pixel Crew', teamId: null, teamName: null }));
    expect(screen.getByText(/"Pixel Crew" is not linked to a team/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Create project' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('formats money and Dhaka time', () => {
    expect(kamMoney('25000')).toBe('$250');
    expect(kamMoney('25050')).toBe('$250.50');
    expect(dhakaTime('2026-12-01T04:42:00.000Z')).toBe('10:42');
  });
});

describe('Import from KAM dialog', () => {
  const search = async (id = '12345') => {
    fireEvent.change(screen.getByLabelText('Client User ID'), { target: { value: id } });
    fireEvent.click(screen.getByRole('button', { name: 'Search KAM' }));
  };

  it('uses the ADR placeholder and says when nothing matches', async () => {
    request.mockResolvedValue({ rows: [] });
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} />);
    expect(screen.getByPlaceholderText("Type the client's user ID")).toBeTruthy();
    await search();
    expect(await screen.findByText("No row in this month's KAM sheet has this Client User ID.")).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/work/kam-import?clientUserId=12345');
  });

  it('shows the 503 message as-is', async () => {
    request.mockRejectedValue(new ApiError(503, 'KAM sheet not reachable, try again later.'));
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} />);
    await search();
    expect((await screen.findByRole('alert')).textContent).toBe('KAM sheet not reachable, try again later.');
  });

  it('creates by Client User ID and profile, then reports the toast text and visibility', async () => {
    request.mockImplementation(async (url: string, init?: { method?: string; body?: unknown }) => {
      if (url.startsWith('/work/kam-import?')) return { rows: [row()] };
      if (url === '/work/kam-import' && init?.method === 'POST') return { created: true, project: { id: 'p5', name: '12345 | AppCake | $250' } };
      if (url === '/work/projects/p5') return {};
      return [];
    });
    const onCreated = vi.fn();
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={onCreated} />);
    await search();
    fireEvent.click(await screen.findByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('Project created: 12345 | AppCake | $250', { id: 'p5', name: '12345 | AppCake | $250' }, true));
    expect(request).toHaveBeenCalledWith('/work/kam-import', { method: 'POST', body: { clientUserId: '12345', profileName: 'AppCake' } });
  });

  it('does not open a project the importer cannot see', async () => {
    request.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.startsWith('/work/kam-import?')) return { rows: [row()] };
      if (init?.method === 'POST') return { created: true, project: { id: 'p5', name: 'N' } };
      throw new ApiError(403, 'Forbidden');
    });
    const onCreated = vi.fn();
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={onCreated} />);
    await search();
    fireEvent.click(await screen.findByRole('button', { name: 'Create project' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('Project created: N', { id: 'p5', name: 'N' }, false));
  });

  it('adds the order by Client User ID, profile and order number, then reports the server text', async () => {
    const onOrderAdded = vi.fn();
    request.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.startsWith('/work/kam-import?')) return { rows: [row({ existing: { id: 'p9', name: 'Old' }, newOrders: [{ orderNumber: 'FO2210', missing: [] }] })] };
      if (init?.method === 'POST') return { project: { id: 'p9', name: 'Old' }, added: [{ id: 'o2', orderNumber: 'FO2210' }], message: 'Order #FO2210 added to 12345.' };
      return [];
    });
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} canAddOrder onOrderAdded={onOrderAdded} />);
    await search();
    fireEvent.click(await screen.findByRole('button', { name: 'Create new thread' }));
    await waitFor(() => expect(onOrderAdded).toHaveBeenCalledWith('Order #FO2210 added to 12345.', { id: 'p9', name: 'Old' }));
    expect(request).toHaveBeenCalledWith('/work/kam-import/order', { method: 'POST', body: { clientUserId: '12345', profileName: 'AppCake', orderNumber: 'FO2210' } });
    // The order is in the project now: the mark and the button go.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Create new thread' })).toBeNull());
    expect(screen.queryByText('New order')).toBeNull();
  });

  it('hides Create new thread in the dialog without the permission', async () => {
    request.mockResolvedValue({ rows: [row({ existing: { id: 'p9', name: 'Old' }, newOrders: [{ orderNumber: 'FO2210', missing: [] }] })] });
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} />);
    await search();
    expect(await screen.findByText('New order')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create new thread' })).toBeNull();
  });

  it('shows the server sentence for a refused order and never technical text', async () => {
    let reply: () => unknown = () => {
      throw new ApiError(403, 'This profile belongs to another team. Only its own team can import it.');
    };
    request.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.startsWith('/work/kam-import?')) return { rows: [row({ existing: { id: 'p9', name: 'Old' }, newOrders: [{ orderNumber: 'FO2210', missing: [] }] })] };
      if (init?.method === 'POST') return reply();
      return [];
    });
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} canAddOrder />);
    await search();
    const add = () => fireEvent.click(screen.getByRole('button', { name: 'Create new thread' }));
    await screen.findByRole('button', { name: 'Create new thread' });
    add();
    expect((await screen.findByRole('alert')).textContent).toBe('This profile belongs to another team. Only its own team can import it.');
    reply = () => {
      throw new ApiError(409, 'This order is already in the portal.');
    };
    add();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('This order is already in the portal.'));
    expect(screen.getByRole('button', { name: 'Open project' })).toBeTruthy();
    reply = () => {
      throw new ApiError(500, 'PrismaClientKnownRequestError: relation "Order" does not exist');
    };
    add();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe("Couldn't create the thread. Try again."));
    expect(document.body.textContent).not.toMatch(/Prisma|relation/);
  });

  it('shows the 422 message on the card, and turns a created:false reply into Already in portal', async () => {
    let reply: () => unknown = () => {
      throw new ApiError(422, 'Fill these in the KAM sheet first, then try again: Amount.');
    };
    request.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.startsWith('/work/kam-import?')) return { rows: [row()] };
      if (init?.method === 'POST') return reply();
      return [];
    });
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} />);
    await search();
    fireEvent.click(await screen.findByRole('button', { name: 'Create project' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Fill these in the KAM sheet first, then try again: Amount.');
    reply = () => ({ created: false, project: { id: 'p9', name: 'Old' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create project' }));
    expect(await screen.findByText('Already in portal')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open project' })).toBeTruthy();
  });
});

describe('Sync status now', () => {
  it('is hidden without canSyncStatus', async () => {
    request.mockResolvedValue({ registered: true, lastSyncAt: null, stale: false, canSyncStatus: false });
    wrap(<SyncStatusNow notify={vi.fn()} />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/sync/status'));
    expect(screen.queryByRole('button', { name: 'Update order statuses' })).toBeNull();
  });

  it('shows the Dhaka time, the done toast and the 429 message as-is', async () => {
    let post: () => unknown = () => ({ changed: 4, syncedAt: '2026-12-01T04:45:00.000Z' });
    request.mockImplementation(async (url: string) => {
      if (url === '/sync/status') return { registered: true, lastSyncAt: '2026-12-01T04:42:00.000Z', stale: false, canSyncStatus: true, nextAllowedAt: null };
      if (url === '/sync/status-now') return post();
      return [];
    });
    const notify = vi.fn();
    wrap(<SyncStatusNow notify={notify} />);
    expect(await screen.findByText('Status last synced: 10:42')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Update order statuses' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'Status synced. 4 projects changed.' }));
    post = () => {
      throw new ApiError(429, 'Synced at 10:42. You can sync again at 10:47.');
    };
    await waitFor(() => expect((screen.getByRole('button', { name: 'Update order statuses' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Update order statuses' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'Synced at 10:42. You can sync again at 10:47.', error: true }));
  });
});

const head = { id: 'p1', orderNumber: null, clientName: null, profileName: 'AppCake', status: 'WIP', dueAt: null, operationTeam: null, salesTeam: 'Sales A', name: '12345 | AppCake | $250' };
const view = (extra: Partial<ProjectView> = {}): ProjectView => ({
  project: head,
  mySide: 'SALES',
  readOnly: false,
  issueOpen: false,
  nextMeeting: null,
  lastEventId: 'e1',
  syncedAt: new Date().toISOString(),
  items: [],
  events: [],
  ...extra,
});

describe('Sync from KAM in a project', () => {
  const serve = (v: ProjectView) =>
    request.mockImplementation(async (url: string) => {
      if (url === '/work/projects/p1/kam-fill') return { filled: ['operationTeam'], message: 'Filled from the KAM sheet: Operation team (Tech Squad).' };
      if (url.startsWith('/work/projects/p1')) return v;
      if (url === '/work/quick-phrases') return { OPERATION: [], SALES: [] };
      return [];
    });

  it('shows the button only with canKamFill and toasts the reply message', async () => {
    serve(view({ canKamFill: true }));
    const notify = vi.fn();
    wrap(<ProjectPane projectId="p1" focusId={null} notify={notify} offline={false} onBack={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sync from KAM' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'Filled from the KAM sheet: Operation team (Tech Squad).' }));
  });

  it('ADR 0106: names the orders without a team in a box, and follows an order to the thread its team has', async () => {
    serve(view({ canKamFill: true }));
    const base = request.getMockImplementation() as (u: string) => Promise<unknown>;
    request.mockImplementation(async (url: string) => (url.endsWith('/kam-fill') ? { filled: [], message: 'Order updated.', noTeam: ['FO5', 'FO6'], projectId: 'p2' } : base(url)));
    const notify = vi.fn();
    wrap(<ProjectPane projectId="p1" focusId={null} notify={notify} offline={false} onBack={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sync from KAM' }));
    const box = await screen.findByRole('dialog', { name: 'Orders without a team' });
    expect(box.textContent).toContain('2 orders have no team in the KAM sheet: FO5, FO6');
    expect(notify).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe('/orders/p2');
    fireEvent.click(within(box).getByRole('button', { name: 'OK' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('hides the button without canKamFill', async () => {
    serve(view({ canKamFill: false }));
    wrap(<ProjectPane projectId="p1" focusId={null} notify={vi.fn()} offline={false} onBack={() => {}} />);
    expect(await screen.findByRole('heading', { name: '12345 | AppCake | $250' })).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Sync from KAM' })).toBeNull();
  });
});

describe('Portal Bot bubble', () => {
  it('gives the same Instruction Sheet once in a thread; another link still shows', () => {
    const sheet = (id: string, url: string, minute: string) => ({ id, itemId: null, type: 'INSTRUCTION_SHEET' as const, meta: { url }, at: `2026-12-01T04:${minute}:00.000Z`, actor: null });
    const v = view({ events: [sheet('e1', 'https://docs.example.com/a', '10'), sheet('e2', 'https://docs.example.com/a', '20'), sheet('e3', 'https://docs.example.com/b', '30')] });
    const { container } = render(<History view={v} focusId={null} actions={{} as never} />);
    expect(within(container).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['https://docs.example.com/a', 'https://docs.example.com/b']);
  });

  it('draws the INSTRUCTION_SHEET event as a bot bubble with a new-tab link', () => {
    const v = view({ events: [{ id: 'e1', itemId: null, type: 'INSTRUCTION_SHEET', meta: { url: 'https://docs.example.com/sheet' }, at: '2026-12-01T04:42:00.000Z', actor: null }] });
    const { container } = render(<History view={v} focusId={null} actions={{} as never} />);
    expect(container.textContent).toContain('Portal Bot · Instruction Sheet: https://docs.example.com/sheet');
    const link = within(container).getByRole('link', { name: 'https://docs.example.com/sheet' });
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});
