import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/more/sync-log', useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import { ImportDetails } from '../src/components/work/sync-log';
import { syncRunSummary, type SyncRunDetails } from '../src/lib/work/v2';

afterEach(cleanup);

const details: SyncRunDetails = {
  created: 2,
  joined: 1,
  skipped: 1,
  items: [
    { kind: 'created', client: 'acme', profile: 'Prime', orderNumber: 'FO1', team: 'FSD Team 4', projectId: 'p-1', reason: null },
    { kind: 'created', client: 'beta', profile: 'Prime', orderNumber: 'FO2', team: 'FSD Team 2', projectId: 'p-2', reason: null },
    { kind: 'joined', client: 'acme', profile: 'Prime', orderNumber: 'FO3', team: 'FSD Team 4', projectId: 'p-1', reason: null },
    { kind: 'skipped', client: 'gamma', profile: 'Prime', orderNumber: 'FO4', team: null, projectId: null, reason: 'Delivered By is empty' },
  ],
};

describe('sync log import details (ADR 0118)', () => {
  it('builds the short line from the counts, leaving out zeros', () => {
    expect(syncRunSummary(details)).toBe('2 new threads, 1 order joined, 1 skipped');
    expect(syncRunSummary({ created: 1, joined: 0, skipped: 3 })).toBe('1 new thread, 3 skipped');
    expect(syncRunSummary({ created: 0, joined: 0, skipped: 0 })).toBe('Nothing new');
  });

  it('shows the short line, and each order with its team, reason and thread link when opened', () => {
    render(<ImportDetails details={details} />);
    const toggle = screen.getByRole('button', { name: /2 new threads, 1 order joined, 1 skipped/ });
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const created = screen.getByRole('link', { name: 'acme | Prime | FO1' });
    expect(created.getAttribute('href')).toContain('p-1');
    expect(screen.getByRole('link', { name: 'acme | Prime | FO3' })).toBeTruthy();
    expect(screen.getByText('gamma | Prime | FO4').closest('a')).toBeNull();
    expect(screen.getByText('Delivered By is empty')).toBeTruthy();
    expect(screen.getAllByText(/FSD Team 4/)).toHaveLength(2);
    fireEvent.click(toggle);
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('ADR 0120: an updated order shows each field old → new, and the short line counts it', () => {
    const d: SyncRunDetails = {
      created: 0,
      joined: 0,
      updated: 1,
      skipped: 0,
      items: [
        {
          kind: 'updated',
          client: 'acme',
          profile: 'Prime',
          orderNumber: 'FO9',
          team: 'FSD Team 4',
          projectId: 'p-9',
          reason: null,
          changes: [
            { field: 'Order status', from: 'WIP', to: 'DELIVERED' },
            { field: 'Amount', from: '$100.00', to: '$120.00' },
            { field: 'Instruction Sheet', from: null, to: 'https://docs.example/x' },
          ],
        },
      ],
    };
    expect(syncRunSummary(d)).toBe('1 order updated');
    render(<ImportDetails details={d} />);
    fireEvent.click(screen.getByRole('button', { name: /1 order updated/ }));
    expect(screen.getByText('Updated')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'acme | Prime | FO9' }).getAttribute('href')).toContain('p-9');
    expect(screen.getByText('Order status: WIP → Delivered')).toBeTruthy();
    expect(screen.getByText('Amount: $100.00 → $120.00')).toBeTruthy();
    expect(screen.getByText('Instruction Sheet: empty → https://docs.example/x')).toBeTruthy();
  });

  it('has nothing to open when the run imported nothing', () => {
    render(<ImportDetails details={{ created: 0, joined: 0, skipped: 0, items: [] }} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Nothing new')).toBeTruthy();
  });
});
