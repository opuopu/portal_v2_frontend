import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// ADR 0142 follow-up: Assign/Reassign and Helpers list the members of every project team the caller may use, grouped
// by team with the main team first. "Me (Manager)" stays on top. ADR 0155: one card per team, checkboxes.

import { AssignDialog, HelperDialog } from '../src/components/ops/ops-desk-dialogs';
import { type ApiClient } from '../src/lib/api';
import { teamSections } from '../src/lib/ops/desk';

type Opts = { method?: string; body?: Record<string, unknown> };
const fakeClient = (handler: (path: string, opts?: Opts) => unknown) => {
  const request = vi.fn(async (path: string, opts?: Opts) => handler(path, opts));
  return { client: { request } as unknown as ApiClient, request };
};
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
afterEach(cleanup);

const row = (id: string, name: string, n: number, self = false) => ({ id, name, activeOrders: n, offToday: false, self, line: `${name} · ${n} active orders` });
const me = row('m1', 'Me (Manager)', 2, true);
const astra = [row('u1', 'Rafi', 3), row('u2', 'Mitu', 0)];
const squad = [row('u3', 'Shuvo', 1)];
const assignList = (groups: unknown[], self: unknown = null) => ({
  orderId: 'o1',
  orderNumber: '2',
  teamId: 't1',
  teamName: 'Team Astra',
  assignee: { id: 'u1', name: 'Rafi' },
  priority: 'MEDIUM',
  internalDeadlineAt: null,
  defaultInternalDeadlineAt: null,
  suggestion: null,
  self,
  groups,
  members: [...(self ? [self] : []), ...(groups as { members: unknown[] }[]).flatMap((g) => g.members)],
});
const target = { orderId: 'o1', projectId: 'p1', client: 'acme_client', title: 'acme_client · #2' };

describe('Reassign lists members grouped by team', () => {
  it('shows "Me (Manager)" first, then "Team Astra (main)", then the extra team, each with active orders; assigns an extra-team member', async () => {
    const { client, request } = fakeClient((path, opts) =>
      opts?.method
        ? { message: 'Assigned to Shuvo.' }
        : assignList(
            [
              { teamId: 't1', teamName: 'Team Astra', main: true, heading: 'Team Astra (main)', members: astra },
              { teamId: 't2', teamName: 'Tech Squad Solutions', main: false, heading: 'Tech Squad Solutions', members: squad },
            ],
            me,
          ),
    );
    const done = vi.fn();
    wrap(<AssignDialog order={target} reassign client={client} onClose={() => undefined} onDone={done} />);
    const group = await screen.findByRole('group', { name: 'Team members' });
    // ADR 0155: "Me (Manager)" in its own row, then one card per team (main first) with its members.
    expect(within(group).getByLabelText('Me (Manager) · 2 active orders')).toBeTruthy();
    const astraCard = within(group).getByRole('group', { name: 'Team Astra' });
    const squadCard = within(group).getByRole('group', { name: 'Tech Squad Solutions' });
    expect(within(astraCard).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Rafi · 3 active orders', 'Mitu · 0 active orders']);
    expect(within(squadCard).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Shuvo · 1 active orders']);
    expect(within(group).getAllByRole('checkbox')).toHaveLength(4);
    // The current member is ticked; swap Rafi for Shuvo.
    expect((screen.getByLabelText('Rafi · 3 active orders') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText('Rafi · 3 active orders'));
    fireEvent.click(screen.getByLabelText('Shuvo · 1 active orders'));
    fireEvent.click(screen.getByRole('button', { name: 'Reassign' }));
    await waitFor(() => expect(done).toHaveBeenCalledWith('Assigned to Shuvo.'));
    expect(request.mock.calls.find(([, o]) => o?.method)?.[1]?.body).toMatchObject({ assigneeIds: ['u3'] });
  });

  it('a Team Leader with only their own team sees one card', async () => {
    const { client } = fakeClient(() => ({ ...assignList([{ teamId: 't2', teamName: 'Tech Squad Solutions', main: false, heading: 'Tech Squad Solutions', members: squad }]), assignee: null }));
    wrap(<AssignDialog order={target} client={client} onClose={() => undefined} onDone={() => undefined} />);
    const group = await screen.findByRole('group', { name: 'Team members' });
    const cards = within(group).getAllByRole('group');
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByText('1 member')).toBeTruthy();
    expect(within(cards[0]).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Shuvo · 1 active orders']);
  });

  it('shows the server refusal for a person of another team', async () => {
    const { ApiError } = await import('../src/lib/api');
    const { client } = fakeClient((path, opts) => {
      if (opts?.method) throw new ApiError(403, 'Pick someone from a team you lead on this project.');
      return { ...assignList([{ teamId: 't2', teamName: 'Tech Squad Solutions', main: false, heading: 'Tech Squad Solutions', members: squad }]), assignee: null };
    });
    wrap(<AssignDialog order={target} client={client} onClose={() => undefined} onDone={() => undefined} />);
    fireEvent.click(await screen.findByLabelText('Shuvo · 1 active orders'));
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Pick someone from a team you lead on this project.');
  });
});

describe('Helpers list members grouped by team', () => {
  it('puts each team under its own heading, main first', async () => {
    const { client } = fakeClient(() => ({
      projectId: 'p1',
      teamId: 't1',
      helpers: [],
      groups: [
        { teamId: 't1', teamName: 'Team Astra', main: true, heading: 'Team Astra (main)', members: [{ id: 'u1', name: 'Rafi' }] },
        { teamId: 't2', teamName: 'Tech Squad Solutions', main: false, heading: 'Tech Squad Solutions', members: [{ id: 'u3', name: 'Shuvo' }] },
      ],
      members: [
        { id: 'u1', name: 'Rafi' },
        { id: 'u3', name: 'Shuvo' },
      ],
    }));
    wrap(<HelperDialog projectId="p1" clientName="acme_client" client={client} onClose={() => undefined} />);
    const select = (await screen.findByLabelText('Helper')) as HTMLSelectElement;
    const groups = Array.from(select.querySelectorAll('optgroup')).map((g) => [g.label, Array.from(g.querySelectorAll('option')).map((o) => o.textContent)]);
    expect(groups).toEqual([
      ['Team Astra (main)', ['Rafi']],
      ['Tech Squad Solutions', ['Shuvo']],
    ]);
  });
});

describe('teamSections', () => {
  it('keeps the flat list when the server sends no groups, and drops empty teams', () => {
    expect(teamSections(undefined, astra)).toEqual([{ key: 'all', heading: null, members: astra }]);
    const s = teamSections(
      [
        { teamId: 't1', teamName: 'A', main: true, heading: 'A (main)', members: [] },
        { teamId: 't2', teamName: 'B', main: false, heading: 'B', members: squad },
      ],
      squad,
    );
    expect(s).toEqual([{ key: 't2', heading: null, members: squad }]);
  });
});
