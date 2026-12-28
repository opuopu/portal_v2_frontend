import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssignTeamJob } from '@/components/flow/ops/assign-cards';
import type { AssignTeamCard } from '@/lib/flow/types';

// ADR 0131: the needs-a-team card says why it is there and suggests the team of the client's last order.
vi.mock('@/lib/flow/api', async (original) => ({
  ...(await original<typeof import('@/lib/flow/api')>()),
  useTeamChoices: () => ({
    data: [
      { id: 't1', name: 'Alpha' },
      { id: 't2', name: 'Beta' },
    ],
    isPending: false,
    isError: false,
  }),
  useAssignTeam: () => ({ mutate: vi.fn(), isPending: false }),
}));

const card = (over: Partial<AssignTeamCard> = {}) =>
  ({
    orderId: 'o1',
    projectId: 'p1',
    orderNumber: 'N-1',
    client: 'Client One',
    profile: 'main_profile',
    orderDate: '2026-12-20',
    service: 'Web',
    phase: null,
    dueAt: null,
    overdue: false,
    salesPerson: null,
    sheetStatus: 'WIP',
    remarks: null,
    projectTypeId: null,
    deliveredBy: null,
    earlierTeam: null,
    ...over,
  }) as AssignTeamCard;

const show = (c: AssignTeamCard) => render(<AssignTeamJob card={c} types={[]} onDone={vi.fn()} />);

describe('AssignTeamJob', () => {
  afterEach(cleanup);
  it('explains an order with no Delivered By and preselects nothing', () => {
    show(card());
    expect(screen.getByText('New order from the KAM sheet with no team in Delivered By. Choose the team.')).toBeTruthy();
    expect(screen.getByText(/^Profile: main_profile · Order date: (20 Dec 2026|Dec 20, 2026)$/)).toBeTruthy();
    expect(screen.queryByText(/Repeat client/)).toBeNull();
    expect((screen.getByLabelText('Team') as HTMLSelectElement).value).toBe('');
  });

  it('quotes the sheet text and suggests the team of the last order', () => {
    show(card({ deliveredBy: 'Somebody', earlierTeam: { id: 't2', name: 'Beta' }, orderDate: null }));
    expect(screen.getByText('Delivered By in the sheet says "Somebody", which is not a portal team. Choose the team.')).toBeTruthy();
    expect(screen.getByText('Profile: main_profile')).toBeTruthy();
    expect(screen.getByText('Repeat client: the last order was done by Beta')).toBeTruthy();
    expect((screen.getByLabelText('Team') as HTMLSelectElement).value).toBe('t2');
    expect(screen.getByRole('option', { name: 'Beta (suggested)' })).toBeTruthy();
  });
});
