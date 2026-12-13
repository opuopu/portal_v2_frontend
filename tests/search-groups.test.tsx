import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-285 (ADR 0060 §3.2, §5.3): search groups, Ask Sales to add and the held-by line.

vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/access', () => ({ useAccess: () => ({ data: { systemRole: 'USER', capabilities: {} }, isLoading: false }) }));

import { api, ApiError } from '../src/lib/api';
import { HeldByLine, SearchGroups } from '../src/components/work/search-groups';
import type { Holding, SearchGroup, SearchKamRow, SearchProjectRow } from '../src/lib/work/search-groups';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const project = (id: string, clientName: string, extra: Partial<SearchProjectRow> = {}): SearchProjectRow => ({
  id,
  orderNumber: `FO${id}`,
  clientName,
  profileName: 'AppCake',
  status: 'WIP',
  dueAt: null,
  operationTeam: 'Code Crafters',
  salesTeam: 'Sales A',
  tab: 'WIP',
  ...extra,
});
const kamRow: SearchKamRow = { projectKey: 'newclient|appcake', clientUserId: 'newclient', profileName: 'AppCake', profileId: 'p1', orderNumbers: ['FO900'], rowCount: 1 };
const group = (key: SearchGroup['key'], rows: unknown[], extra: Partial<SearchGroup> = {}) =>
  ({ key, label: key, rows, nextCursor: null, hasMore: false, ...extra }) as SearchGroup;

const allFour = (): SearchGroup[] => [
  group('mine', [project('1', 'acme')]),
  group('team', [project('2', 'acme-two', { heldBy: { id: 'u2', name: 'Rahim' } }), project('3', 'acme-three', { heldBy: null })]),
  group('closed', [project('4', 'acme-old')]),
  group('kam', [kamRow]),
];

const handlers = () => ({ onOpen: vi.fn(), onKam: vi.fn(), onMaintenance: vi.fn(), notify: vi.fn() });
const show = (who: 'SALES' | 'OPS' | null, h = handlers(), term = 'acme') => {
  wrap(<SearchGroups term={term} who={who} selected={null} {...h} />);
  return h;
};

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
});

describe('search groups', () => {
  it('shows the four groups in order for Sales, with the holder, and opens each row with one click', async () => {
    // The server's order is not trusted: the page orders the groups itself.
    request.mockResolvedValue({ q: 'acme', groups: [...allFour()].reverse() });
    const h = show('SALES');
    await screen.findByRole('region', { name: 'My projects' });
    expect(request).toHaveBeenCalledWith('/work/search/groups?q=acme', expect.anything());
    expect(screen.getAllByRole('heading', { level: 3 }).map((x) => x.textContent)).toEqual(['My projects', 'My team', 'Closed', 'From KAM']);

    const team = within(screen.getByRole('region', { name: 'My team' }));
    expect(team.getByText('Held by Rahim')).toBeTruthy();
    expect(team.getByText('Nobody holding')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Closed' })).getByText('A new message reopens it')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'My projects' })).queryByText(/Held by/)).toBeNull();

    fireEvent.click(team.getByText('Held by Rahim').closest('button')!);
    expect(h.onOpen).toHaveBeenCalledTimes(1);
    expect(h.onOpen.mock.calls[0][0].id).toBe('2');
    fireEvent.click(within(screen.getByRole('region', { name: 'From KAM' })).getByRole('button'));
    expect(h.onKam).toHaveBeenCalledWith(kamRow);
  });

  it('under My tickets (only): shows just the asked groups, and nothing at all when they are empty', async () => {
    request.mockResolvedValue({ q: 'acme', groups: allFour() });
    const h = handlers();
    const view = wrap(<SearchGroups term="acme" who="SALES" selected={null} only={['closed', 'kam']} {...h} />);
    await screen.findByRole('region', { name: 'From KAM' });
    expect(screen.getAllByRole('heading', { level: 3 }).map((x) => x.textContent)).toEqual(['Closed', 'From KAM']);
    fireEvent.click(within(screen.getByRole('region', { name: 'From KAM' })).getByRole('button'));
    expect(h.onKam).toHaveBeenCalledWith(kamRow);
    view.unmount();

    request.mockResolvedValue({ q: 'zzz', groups: [group('mine', [project('1', 'acme')]), group('kam', [])] });
    const empty = wrap(<SearchGroups term="zzz" who="SALES" selected={null} only={['closed', 'kam']} {...handlers()} />);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(empty.container.textContent).toBe(''));
    expect(screen.queryByText(/Nothing found/)).toBeNull();
  });

  it('hides empty groups and shows no From KAM for Ops', async () => {
    request.mockResolvedValue({ q: 'acme', groups: [group('mine', [project('1', 'acme')]), group('closed', [])] });
    show('OPS');
    await screen.findByRole('region', { name: 'My projects' });
    expect(screen.queryByRole('region', { name: 'Closed' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'My team' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'From KAM' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Show more/ })).toBeNull();
  });

  it('Show more asks for that group with its cursor and adds the rows', async () => {
    request.mockImplementation(async (path: string) => {
      if (path.includes('group=team')) return { q: 'acme', groups: [group('team', [project('9', 'acme-nine', { heldBy: { id: 'u3', name: 'Karim' } })])] };
      return { q: 'acme', groups: [group('mine', [project('1', 'acme')]), group('team', [project('2', 'acme-two', { heldBy: null })], { nextCursor: 'c1', hasMore: true })] };
    });
    show('SALES');
    const more = await screen.findByRole('button', { name: 'Show more: My team' });
    expect(more.textContent).toBe('Show more');
    expect(screen.queryByRole('button', { name: 'Show more: My projects' })).toBeNull();
    fireEvent.click(more);
    await screen.findByText('Held by Karim');
    expect(request).toHaveBeenCalledWith('/work/search/groups?q=acme&group=team&cursor=c1');
    expect(screen.getByText('Nobody holding')).toBeTruthy();
    // The last page: the link is gone.
    expect(screen.queryByRole('button', { name: 'Show more: My team' })).toBeNull();
  });

  it('Sales, nothing found: the text and Create maintenance project', async () => {
    request.mockResolvedValue({ q: 'zzz', groups: [group('mine', []), group('team', []), group('closed', []), group('kam', [])] });
    const h = show('SALES', handlers(), 'zzz');
    await screen.findByText('Nothing found for "zzz". If it is new work, add the order to the KAM sheet first, or create a maintenance project.');
    expect(screen.queryByRole('button', { name: 'Ask Sales to add' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create maintenance project' }));
    expect(h.onMaintenance).toHaveBeenCalled();
  });

  it('friendly messages when the search fails or is pressed too often', async () => {
    request.mockRejectedValueOnce(new ApiError(429, 'rate limit exceeded'));
    show('SALES');
    expect((await screen.findByRole('alert')).textContent).toBe('Too many tries. Wait a minute and try again.');
    cleanup();
    request.mockRejectedValueOnce(new ApiError(500, 'PrismaClientKnownRequestError'));
    show('SALES');
    expect((await screen.findByRole('alert')).textContent).toBe('Search did not work. Try again in a moment.');
  });
});

describe('Ask Sales to add (Ops)', () => {
  const serve = (ask: () => unknown) =>
    request.mockImplementation(async (path: string) => {
      if (path.startsWith('/work/search/groups')) return { q: 'newclient', groups: [group('mine', []), group('closed', [])] };
      if (path === '/profiles') return [{ id: 'p1', name: 'AppCake' }, { id: 'p2', name: 'CodeNest' }];
      if (path === '/work/search/ask-sales') return ask();
      return null;
    });
  const openForm = async () => {
    await screen.findByText('Nothing found for "newclient". Ask Sales to add it.');
    expect(screen.queryByRole('button', { name: 'Create maintenance project' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ask Sales to add' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Ask Sales to add' }));
    await dialog.findByRole('option', { name: 'CodeNest' });
    return dialog;
  };

  it('sends the client and profile and confirms', async () => {
    serve(() => ({ message: 'The Sales Lead has been asked to add it.' }));
    const h = show('OPS', handlers(), 'newclient');
    const dialog = await openForm();
    expect((dialog.getByLabelText('Client User ID') as HTMLInputElement).value).toBe('newclient');
    // A profile is needed first.
    fireEvent.click(dialog.getByRole('button', { name: 'Ask Sales to add' }));
    expect(dialog.getByRole('alert').textContent).toBe('Pick a profile');
    fireEvent.change(dialog.getByLabelText('Profile'), { target: { value: 'p2' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Ask Sales to add' }));
    await waitFor(() => expect(h.notify).toHaveBeenCalledWith({ text: 'The Sales Lead has been asked to add it.' }));
    expect(request).toHaveBeenCalledWith('/work/search/ask-sales', { method: 'POST', body: { clientUserId: 'newclient', profileId: 'p2' } });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows friendly messages for 409, 429 and anything unexpected', async () => {
    const answers: Error[] = [
      new ApiError(409, 'This project is already in the portal. Search for it again.'),
      new ApiError(429, 'limit'),
      new ApiError(500, 'TypeError: x is undefined'),
    ];
    serve(() => {
      throw answers.shift();
    });
    const h = show('OPS', handlers(), 'newclient');
    const dialog = await openForm();
    fireEvent.change(dialog.getByLabelText('Profile'), { target: { value: 'p1' } });
    for (const text of [
      'This project is already in the portal. Search for it again.',
      'Too many tries. Wait a minute and try again.',
      'Something went wrong. Try again. If it keeps happening, tell your Lead.',
    ]) {
      fireEvent.click(dialog.getByRole('button', { name: 'Ask Sales to add' }));
      await waitFor(() => expect(dialog.getByRole('alert').textContent).toBe(text));
    }
    expect(h.notify).not.toHaveBeenCalled();
  });
});

describe('held-by line', () => {
  const held = (extra: Partial<Holding> = {}): Holding => ({
    profileId: 'p1',
    profileName: 'AppCake',
    holder: { id: 'u2', name: 'Rahim' },
    youHold: false,
    canTakeOver: true,
    canTakeProfile: false,
    ...extra,
  });
  const line = (initial: Holding | null | undefined) => {
    const notify = vi.fn();
    wrap(<HeldByLine projectId="pr1" initial={initial} notify={notify} />);
    return notify;
  };
  const takeOverCalls = () => request.mock.calls.filter(([p]) => p === '/shifts/holds/p1/take-over');

  it('shows nothing on my own profile or a project with no Sales profile', () => {
    line(held({ youHold: true, canTakeOver: false }));
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    line(null);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows the holder without a button to people who may not take over', () => {
    line(held({ canTakeOver: false }));
    expect(screen.getByRole('status').textContent).toBe('AppCake is held by Rahim. Ops requests go to them.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('Take over asks first, then takes the profile and says so', async () => {
    request.mockImplementation(async (path: string) => (path.includes('/take-over') ? { id: 's1' } : { holding: held({ holder: { id: 'u1', name: 'Me' }, youHold: true, canTakeOver: false }) }));
    const notify = line(held());
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Take over AppCake?' }));
    expect(dialog.getByText('Rahim will be told. Their open tickets on this profile move to you.')).toBeTruthy();
    expect(takeOverCalls()).toHaveLength(0);
    fireEvent.click(dialog.getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'You now hold AppCake.' }));
    expect(takeOverCalls()).toEqual([['/shifts/holds/p1/take-over', { method: 'POST' }]]);
    // The line is gone once I hold the profile.
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Cancel takes nothing', () => {
    line(held());
    fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it('nobody holding: Take profile takes it with one click', async () => {
    request.mockImplementation(async (path: string) => (path.includes('/take-over') ? { id: 's1' } : { holding: held({ youHold: true, canTakeOver: false }) }));
    const notify = line(held({ holder: null, canTakeOver: false, canTakeProfile: true }));
    expect(screen.getByRole('status').textContent).toBe('Nobody holds AppCake. Ops requests go to the Sales Lead.');
    fireEvent.click(screen.getByRole('button', { name: 'Take profile' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'You now hold AppCake.' }));
    expect(takeOverCalls()).toHaveLength(1);
  });

  it('friendly messages for a 409 and a 429, and the line stays', async () => {
    const answers: Error[] = [new ApiError(409, 'AppCake is free now. Tick it to take it.'), new ApiError(429, 'limit'), new ApiError(409, 'P2034 write conflict')];
    request.mockImplementation(async (path: string) => {
      if (path.includes('/take-over')) throw answers.shift();
      return { holding: held() };
    });
    const notify = line(held());
    for (const text of ['AppCake is free now. Tick it to take it.', 'Too many tries. Wait a minute and try again.', 'Something went wrong. Try again. If it keeps happening, tell your Lead.']) {
      fireEvent.click(screen.getByRole('button', { name: 'Take over' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Take over' }));
      await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(text));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Take over' })).toHaveProperty('disabled', false));
    }
    expect(notify).not.toHaveBeenCalled();
    expect(screen.getByRole('status').textContent).toBe('AppCake is held by Rahim. Ops requests go to them.');
  });
});
