import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Ticket } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { greetingFor } from '../src/components/dashboard/greeting';
import { NeedsNow, type Need } from '../src/components/dashboard/needs-now';
import { salesNeeds } from '../src/components/dashboard/sales-board';
import { memberNeeds } from '../src/components/ops/my-dashboard';
import type { BoardProject, SalesBoard } from '../src/lib/work/sales-board';

// T-376 / ADR 0100: "Needs you now" on every dashboard.
afterEach(cleanup);

const need = (key: string, count: number, more: Partial<Need> = {}): Need => ({ key, icon: Ticket, count, text: `${count} ${key}`, href: `/${key}`, ...more });

describe('NeedsNow', () => {
  it('leaves out empty rows, shows three, and opens the rest', () => {
    render(<NeedsNow needs={[need('a', 5), need('zero', 0), need('b', 1), need('c', 2), need('d', 3)]} />);
    const box = screen.getByRole('region', { name: 'Needs you now' });
    expect(within(box).getAllByRole('listitem')).toHaveLength(3);
    expect(within(box).queryByText('0 zero')).toBeNull();
    expect(screen.getByRole('link', { name: 'See all 5: 5 a' }).getAttribute('href')).toBe('/a');
    expect(screen.getByRole('link', { name: 'Open: 1 b' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 more' }));
    expect(within(box).getAllByRole('listitem')).toHaveLength(4);
  });

  it('says so on a quiet day', () => {
    render(<NeedsNow needs={[need('a', 0)]} />);
    expect(screen.getByText(/Nothing needs you right now/)).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('runs the action of the page', () => {
    const onSelect = vi.fn();
    render(<NeedsNow needs={[need('a', 2, { onSelect })]} />);
    fireEvent.click(screen.getByRole('button', { name: 'See all 2: 2 a' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

const project = (id: string, p: Partial<BoardProject> = {}): BoardProject => ({
  projectId: id, projectName: `Project ${id}`, client: `Client ${id}`, profileId: 'p', profileName: 'shop', orderId: null, orderNumber: null, stage: null, stageLabel: null,
  waitingOn: null, waitingSince: null, itemId: null, deadlineAt: null, late: false, lateMinutes: 0, readyToDeliver: false, clientIssue: false, holderId: null, holderName: null, ...p,
});
const board = (projects: BoardProject[], lead = false): SalesBoard => ({
  lead, teams: [], projects, meetingsToday: [], clientUpdatesDue: [],
  counts: { waitingOnMe: 0, waitingOnOps: 0, readyToDeliver: 0, clientIssues: 0, meetingsToday: 0, late: 0, clientUpdatesDue: 0 },
  members: [{ userId: null, name: 'Nobody holds', onShift: false, profiles: [{ id: '1', name: 'free_shop' }], projects: 1, waitingOnMe: 2, readyToDeliver: 0, clientIssues: 0, late: 0 }],
});
const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000 - 1000).toISOString();

describe('what each role sees', () => {
  it('Sales: the tickets waiting for a reply, the longest wait named', () => {
    const open = vi.fn();
    const rows = salesNeeds(board([project('1', { waitingOn: 'SALES', waitingSince: ago(1) }), project('2', { waitingOn: 'SALES', waitingSince: ago(3) })]), open);
    expect(rows[0]).toMatchObject({ key: 'waitingOnMe', count: 2, text: '2 tickets wait for your reply', detail: 'Client 2 has waited the longest, 3 hours.' });
    rows[0].onSelect?.();
    expect(open).toHaveBeenCalledWith('waitingOnMe');
  });

  it('Sales: one ticket opens its own thread', () => {
    const row = salesNeeds(board([project('7', { waitingOn: 'SALES' })]), vi.fn())[0];
    expect(row.action).toBe('Reply');
    expect(row.href).toContain('7');
    expect(row.onSelect).toBeUndefined();
  });

  it('only a Lead is told about profiles nobody holds', () => {
    const of = (lead: boolean) => salesNeeds(board([], lead), vi.fn()).find((n) => n.key === 'nobody');
    expect(of(false)?.count).toBe(0);
    expect(of(true)).toMatchObject({ count: 1, detail: 'free_shop. 2 replies are waiting.', href: '/live-profiles' });
  });

  it('Operation member: tickets, late work and client issues', () => {
    const rows = memberNeeds({ running: 4, late: 1, atRisk: 0, maintenance: 0, delivered: 0 }, 3, 2).filter((n) => n.count > 0);
    expect(rows.map((n) => n.text)).toEqual(['3 tickets wait for your reply', '1 of your projects is late', '2 client issues are open']);
  });
});

describe('greeting', () => {
  it('uses Dhaka time and the first name', () => {
    expect(greetingFor('Nadia Karim', new Date('2026-12-16T03:00:00Z'))).toBe('Good morning, Nadia');
    expect(greetingFor('Nadia Karim', new Date('2026-12-16T09:00:00Z'))).toBe('Good afternoon, Nadia');
    expect(greetingFor(null, new Date('2026-12-16T14:00:00Z'))).toBe('Good evening');
  });
});
