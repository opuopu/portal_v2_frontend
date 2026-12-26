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
import { dhakaTime, orderLines, type KamImportRow } from '../src/lib/work/kam-import';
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
  orderNumbers: ['FO2209'],
  threads: [],
  ...extra,
});

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
});

describe('KAM import card', () => {
  const card = (r: KamImportRow) => render(<ul><KamCard row={r} busy={false} error="" onCreate={vi.fn()} onOpen={vi.fn()} /></ul>);

  const old = { existing: { id: 'p9', name: 'Old' }, threads: [{ id: 'p9', name: 'Old', team: 'Code Crafters', orderNumber: 'FO1' }] };
  const create = () => screen.getByRole('button', { name: 'Create thread' }) as HTMLButtonElement;

  it('shows only the client, the profile and the order numbers, and one button', () => {
    card(row({ orderNumbers: ['FO101', 'FO102'] }));
    expect(screen.getByRole('listitem').textContent).toBe('112345AppCakeFO101FO102Create thread');
    expect(create().disabled).toBe(false);
    expect(orderLines(['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(orderLines(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', '+3 more']);
  });

  it('blocks Create and lists the missing fields', () => {
    card(row({ missing: ['Amount', 'Instruction Sheet'], totalValueCents: null, instructionUrl: null }));
    expect(screen.getByRole('alert').textContent).toBe('Fill these in the KAM sheet first, then try again: Amount, Instruction Sheet.');
    expect(create().disabled).toBe(true);
  });

  it('lists the threads of the client by team, and opens the one picked', () => {
    const onOpen = vi.fn();
    const threads = [...old.threads, { id: 'p10', name: 'Two', team: 'Tech Code Solution', orderNumber: 'FO2' }, { id: 'p11', name: 'Three', team: null, orderNumber: 'FO3' }];
    render(<ul><KamCard row={row({ ...old, threads })} busy={false} error="" onCreate={vi.fn()} onOpen={onOpen} /></ul>);
    const list = within(screen.getByRole('list', { name: 'Threads' }));
    expect(list.getAllByRole('button').map((b) => b.textContent)).toEqual(['Code CraftersOpen', 'Tech Code SolutionOpen', 'Needs a teamOpen']);
    fireEvent.click(list.getAllByRole('button')[1]);
    expect(onOpen).toHaveBeenCalledWith('p10', 'Two');
    expect(screen.queryByRole('button', { name: 'Create thread' })).toBeNull();
    expect(screen.getByText('No new order in the KAM sheet.')).toBeTruthy();
  });

  it('two threads without a team carry their order number', () => {
    card(row({ ...old, threads: [{ id: 'a', name: 'A', team: null, orderNumber: 'FO3' }, { id: 'b', name: 'B', team: null, orderNumber: 'FO4' }] }));
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Needs a teamFO3Open', 'Needs a teamFO4Open']);
  });

  const withNew = row({ ...old, newOrders: [{ orderNumber: 'FO2210', missing: [] }], orderNumbers: ['FO2210'] });
  const addCard = (r: KamImportRow, canAddOrder: boolean | undefined, onAddOrder = vi.fn()) => {
    render(<ul><KamCard row={r} busy={false} error="" onCreate={vi.fn()} onOpen={vi.fn()} canAddOrder={canAddOrder} onAddOrder={onAddOrder} /></ul>);
    return onAddOrder;
  };

  it('lets Sales make a thread for a new order of a known client; Ops and a Viewer cannot', () => {
    const onAddOrder = addCard(withNew, true);
    fireEvent.click(create());
    expect(onAddOrder).toHaveBeenCalledTimes(1);
    for (const may of [false, undefined]) {
      cleanup();
      addCard(withNew, may);
      expect(screen.queryByRole('button', { name: 'Create thread' })).toBeNull();
    }
  });

  it('says what a new order still needs in the sheet', () => {
    addCard(row({ ...old, newOrders: [{ orderNumber: 'FO2210', missing: ['Amount'] }] }), true);
    expect(screen.getByRole('alert').textContent).toBe('Fill these in the KAM sheet first, then try again: Amount.');
  });

  it('ADR 0127: a profile not in the portal can be created, with a note that it is added', () => {
    card(row({ profileKnown: false, profileId: null }));
    expect(screen.getByText('This profile is not in the portal yet. Creating the thread adds it.')).toBeTruthy();
    expect(create().disabled).toBe(false);
  });

  it('formats Dhaka time', () => {
    expect(dhakaTime('2026-12-01T04:42:00.000Z')).toBe('10:42');
  });
});

describe('Import from KAM dialog', () => {
  const search = async (id = '12345') => {
    fireEvent.change(screen.getByLabelText('Client User ID'), { target: { value: id } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  };

  it('uses the ADR placeholder and says when nothing matches', async () => {
    request.mockResolvedValue({ rows: [] });
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} />);
    expect(screen.getByPlaceholderText('Client User ID')).toBeTruthy();
    await search();
    expect(await screen.findByText("Not in this month's KAM sheet.")).toBeTruthy();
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
    fireEvent.click(await screen.findByRole('button', { name: 'Create thread' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('Thread created: 12345 | AppCake | $250', { id: 'p5', name: '12345 | AppCake | $250' }, true));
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
    fireEvent.click(await screen.findByRole('button', { name: 'Create thread' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith('Thread created: N', { id: 'p5', name: 'N' }, false));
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
    fireEvent.click(await screen.findByRole('button', { name: 'Create thread' }));
    await waitFor(() => expect(onOrderAdded).toHaveBeenCalledWith('Order #FO2210 added to 12345.', { id: 'p9', name: 'Old' }));
    expect(request).toHaveBeenCalledWith('/work/kam-import/order', { method: 'POST', body: { clientUserId: '12345', profileName: 'AppCake', orderNumber: 'FO2210' } });
    // The order is in the project now: the mark and the button go.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Create thread' })).toBeNull());
    expect(screen.getByText('No new order in the KAM sheet.')).toBeTruthy();
  });

  it('hides Create new thread in the dialog without the permission', async () => {
    request.mockResolvedValue({ rows: [row({ existing: { id: 'p9', name: 'Old' }, newOrders: [{ orderNumber: 'FO2210', missing: [] }] })] });
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} />);
    await search();
    expect(await screen.findByText('12345')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create thread' })).toBeNull();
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
    const add = () => fireEvent.click(screen.getByRole('button', { name: 'Create thread' }));
    await screen.findByRole('button', { name: 'Create thread' });
    add();
    expect((await screen.findByRole('alert')).textContent).toBe('This profile belongs to another team. Only its own team can import it.');
    reply = () => {
      throw new ApiError(409, 'This order is already in the portal.');
    };
    add();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('This order is already in the portal.'));
    reply = () => {
      throw new ApiError(500, 'PrismaClientKnownRequestError: relation "Order" does not exist');
    };
    add();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe("Couldn't create the thread. Try again."));
    expect(document.body.textContent).not.toMatch(/Prisma|relation/);
  });

  it('shows the 422 message on the card, and after a created:false reply shows the thread someone else made', async () => {
    let made = false;
    const theirs = { existing: { id: 'p9', name: 'Old' }, threads: [{ id: 'p9', name: 'Old', team: 'Code Crafters', orderNumber: null }] };
    let reply: () => unknown = () => {
      throw new ApiError(422, 'Fill these in the KAM sheet first, then try again: Amount.');
    };
    request.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url.startsWith('/work/kam-import?')) return { rows: [made ? row(theirs) : row()] };
      if (init?.method === 'POST') return reply();
      return [];
    });
    wrap(<KamImportDialog onClose={vi.fn()} onOpen={vi.fn()} onCreated={vi.fn()} />);
    await search();
    fireEvent.click(await screen.findByRole('button', { name: 'Create thread' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Fill these in the KAM sheet first, then try again: Amount.');
    reply = () => {
      made = true;
      return { created: false, project: { id: 'p9', name: 'Old' } };
    };
    fireEvent.click(screen.getByRole('button', { name: 'Create thread' }));
    expect(await screen.findByRole('button', { name: /Code Crafters/ })).toBeTruthy();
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
