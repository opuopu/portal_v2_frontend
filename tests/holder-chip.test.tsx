import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// T-320: the Operation side sees who holds the project's Sales profile as a chip in the project header.

vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(async () => ({ holding: null })) } }));

import { HolderChip, HolderPill } from '../src/components/work/search-groups';

afterEach(cleanup);

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const base = { profileId: 'pf1', profileName: 'app_cake_fiverr', youHold: false, canTakeOver: false, canTakeProfile: false };

describe('HolderChip', () => {
  it('names the holder, with the full line as its tooltip', () => {
    wrap(<HolderChip projectId="p1" initial={{ ...base, holder: { id: 'u1', name: 'Coord Sales Member' } }} />);
    const chip = screen.getByRole('status');
    expect(chip.textContent).toBe('Sales: Coord Sales Member');
    expect(chip.getAttribute('title')).toBe('app_cake_fiverr is held by Coord Sales Member. Ops requests go to them.');
  });

  it('says nobody is holding when the profile is free', () => {
    wrap(<HolderChip projectId="p1" initial={{ ...base, holder: null }} />);
    expect(screen.getByRole('status').textContent).toBe('Sales: nobody holding');
  });

  it('shows nothing for a project with no Sales profile', () => {
    const { container } = wrap(<HolderChip projectId="p1" initial={null} />);
    expect(container.querySelector('[data-holder-chip]')).toBeNull();
  });
});

describe('HolderPill', () => {
  it('held: names the holder, with where Ops requests go', () => {
    wrap(<HolderPill projectId="p1" initial={{ ...base, holder: { id: 'u1', name: 'Jubeyar' } }} notify={vi.fn()} />);
    const pill = screen.getByRole('status');
    expect(pill.textContent).toBe('Sales · Jubeyar');
    expect(pill.getAttribute('aria-label')).toBe('Ops requests go to Jubeyar');
    expect(pill.getAttribute('title')).toBe('Ops requests go to Jubeyar');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('not held: No holder, and Take profile for those who may', () => {
    wrap(<HolderPill projectId="p1" initial={{ ...base, holder: null, canTakeProfile: true }} notify={vi.fn()} />);
    const pill = screen.getByRole('status');
    expect(pill.textContent).toBe('No holder');
    expect(pill.getAttribute('aria-label')).toBe('Nobody holds app_cake_fiverr. Ops requests go to the Sales Lead.');
    expect(screen.getByRole('button', { name: 'Take profile' })).toBeTruthy();
  });
});
