import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// ADR 0155: an order can have several members. The Assign pop-up has one card per team with a checkbox per member,
// chips of who is ticked, and sends the full set. Lists show every member's name.

import { AssignDialog } from '../src/components/ops/ops-desk-dialogs';
import { type ApiClient } from '../src/lib/api';
import { assigneeNames, assigneesOf } from '../src/lib/assignees';
import { isAssignedIn } from '../src/lib/realtime/holder-events';

type Opts = { method?: string; body?: Record<string, unknown> };
const fakeClient = (handler: (path: string, opts?: Opts) => unknown) => {
  const request = vi.fn(async (path: string, opts?: Opts) => handler(path, opts));
  return { client: { request } as unknown as ApiClient, request };
};
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
afterEach(cleanup);

const row = (id: string, name: string, n: number, self = false) => ({ id, name, activeOrders: n, offToday: false, self, line: `${name} · ${n} active orders` });
const me = row('m1', 'Me (Manager)', 0, true);
const meta = [row('u1', 'Adil Khan', 5), row('u2', 'Ashraful Islam', 2)];
const google = [row('u3', 'Nahida Aktar', 8), row('u4', 'Masud Rana', 9)];
const list = {
  orderId: 'o1',
  orderNumber: '2',
  teamId: 't1',
  teamName: 'Team Meta Ads',
  assignee: null,
  assignees: [],
  priority: 'MEDIUM',
  internalDeadlineAt: null,
  defaultInternalDeadlineAt: null,
  suggestion: { userId: 'u3', name: 'Nahida Aktar', label: 'Assign to Nahida Aktar' },
  self: me,
  groups: [
    { teamId: 't1', teamName: 'Team Meta Ads', main: true, heading: 'Team Meta Ads (main)', members: meta },
    { teamId: 't2', teamName: 'Team Google Ads', main: false, heading: 'Team Google Ads', members: google },
  ],
  members: [me, ...meta, ...google],
};
const target = { orderId: 'o1', projectId: 'p1', client: 'acme_client', title: 'DM · 2 teams' };
const chips = () => screen.getAllByRole('button', { name: /^Remove / }).map((b) => b.getAttribute('aria-label'));

describe('Assign pop-up with several members (ADR 0155)', () => {
  it('ticks across cards, shows chips and the count, unticks with ×, is off at 0, and the helper ticks its person', async () => {
    const { client, request } = fakeClient((path, opts) => (opts?.method ? { message: 'Assigned to 2 members.' } : list));
    const done = vi.fn();
    wrap(<AssignDialog order={target} client={client} onClose={() => undefined} onDone={done} />);
    const group = await screen.findByRole('group', { name: 'Team members' });
    const metaCard = within(group).getByRole('group', { name: 'Team Meta Ads' });
    const googleCard = within(group).getByRole('group', { name: 'Team Google Ads' });

    // Nobody ticked: the hint, and Assign is off.
    expect(screen.getByText('Tick one or more members')).toBeTruthy();
    expect(within(metaCard).getByText('2 members')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(true);

    // One from each card.
    fireEvent.click(within(metaCard).getByLabelText('Adil Khan · 5 active orders'));
    fireEvent.click(within(googleCard).getByLabelText('Masud Rana · 9 active orders'));
    expect(screen.getByText('2 selected:')).toBeTruthy();
    expect(chips()).toEqual(['Remove Adil Khan', 'Remove Masud Rana']);
    expect(within(metaCard).getByText('1 selected')).toBeTruthy();
    expect(within(googleCard).getByText('1 selected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Assign 2 members' })).toBeTruthy();

    // × unticks.
    fireEvent.click(screen.getByRole('button', { name: 'Remove Masud Rana' }));
    expect((within(googleCard).getByLabelText('Masud Rana · 9 active orders') as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole('button', { name: 'Assign' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Adil Khan' }));
    expect(screen.getByText('Tick one or more members')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Assign' }) as HTMLButtonElement).disabled).toBe(true);

    // The helper only ticks its person; Me (Manager) can be ticked too.
    fireEvent.click(screen.getByRole('button', { name: 'Assign to Nahida Aktar' }));
    expect((within(googleCard).getByLabelText('Nahida Aktar · 8 active orders') as HTMLInputElement).checked).toBe(true);
    expect(request.mock.calls.filter(([, o]) => o?.method)).toHaveLength(0);
    fireEvent.click(within(group).getByLabelText('Me (Manager) · 0 active orders'));
    expect(chips()).toEqual(['Remove Nahida Aktar', 'Remove Me (Manager)']);

    fireEvent.click(screen.getByRole('button', { name: 'Assign 2 members' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('Assigned to 2 members.'));
    expect(request.mock.calls.find(([, o]) => o?.method)?.[1]).toEqual({ method: 'POST', body: { assigneeIds: ['u3', 'm1'], priority: 'MEDIUM' } });
  });

  it('pre-ticks the current members', async () => {
    const { client } = fakeClient(() => ({ ...list, assignee: { id: 'u1', name: 'Adil Khan' }, assignees: [{ id: 'u1', name: 'Adil Khan' }, { id: 'u4', name: 'Masud Rana' }] }));
    wrap(<AssignDialog order={target} reassign client={client} onClose={() => undefined} onDone={() => undefined} />);
    await screen.findByRole('group', { name: 'Team members' });
    expect(chips()).toEqual(['Remove Adil Khan', 'Remove Masud Rana']);
    expect(screen.getByRole('button', { name: 'Assign 2 members' })).toBeTruthy();
  });
});

describe('Assign pop-up with another manager’s team (ADR 0157)', () => {
  it('lists that team’s members as text, with no ×, and never sends them', async () => {
    const current = [{ id: 'u1', name: 'Adil Khan' }, { id: 'x1', name: 'Sadia Noor' }, { id: 'x2', name: 'Tanvir Alam' }];
    const { client, request } = fakeClient((path, opts) => (opts?.method ? {} : { ...list, assignees: current, otherTeams: [{ teamId: 'tb', teamName: 'Team Astra', main: false }] }));
    const done = vi.fn();
    wrap(<AssignDialog order={target} reassign client={client} onClose={() => undefined} onDone={done} />);
    const other = await screen.findByRole('group', { name: 'Team Astra' });
    expect(within(other).getByText('Members: Sadia Noor, Tanvir Alam')).toBeTruthy();
    expect(within(other).queryByRole('checkbox')).toBeNull();
    expect(chips()).toEqual(['Remove Adil Khan']);
    fireEvent.click(screen.getByRole('button', { name: 'Reassign' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(request.mock.calls.find(([, o]) => o?.method)?.[1]?.body?.assigneeIds).toEqual(['u1']);
  });
});

describe('member names', () => {
  it('reads assignees, falls back to assignee, and shortens', () => {
    const two = { assignee: { id: 'a', name: 'Rafi' }, assignees: [{ id: 'a', name: 'Rafi' }, { id: 'b', name: 'Mitu' }] };
    expect(assigneeNames(two)).toBe('Rafi, Mitu');
    expect(assigneeNames(two, true)).toBe('Rafi +1');
    expect(assigneeNames({ assignee: { id: 'a', name: 'Rafi' } })).toBe('Rafi');
    expect(assigneeNames({ assignee: null })).toBeNull();
    expect(assigneesOf({ assignee: { id: 'a', name: 'Rafi' } })).toEqual([{ id: 'a', name: 'Rafi' }]);
  });

  it('a user in assigneeIds counts as assigned', () => {
    expect(isAssignedIn({ type: 'assignment.changed', assigneeIds: ['a', 'b'], fromUserIds: ['c'] }, 'b')).toBe(true);
    expect(isAssignedIn({ type: 'assignment.changed', assigneeIds: ['a'], fromUserIds: ['c'] }, 'c')).toBe(false);
    expect(isAssignedIn({ type: 'assignment.changed', assigneeId: 'a' }, 'a')).toBe(true);
  });
});
