import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NeedsTeam } from '@/components/flow/ops/needs-team';
import { ApiError } from '@/lib/api';
import type { AssignTeamCard, SheetTeam } from '@/lib/flow/types';

// Needs a team: one table, Choose team opens a modal that reads Delivered By from the KAM sheet again.
const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  sheet: { data: undefined, isError: false } as { data?: unknown; isError: boolean },
}));
vi.mock('next/link', () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/flow/api', () => ({
  useTeamChoices: () => ({
    data: [
      { id: 'binary', name: 'Binary Bards', leader: 'Nadir Hossain', selected: false },
      { id: 'game', name: 'Game Rangers', leader: 'Rafsan Hossain', selected: false },
      { id: 'fsd', name: 'FSD Team 4', leader: null, selected: false },
      { id: 'tech', name: 'Tech Squad Solutions', leader: 'Tofajjol Hosen Raju', selected: false },
    ],
    isPending: false,
    isError: false,
  }),
  useSheetTeam: () => h.sheet,
  useAssignTeam: () => ({ mutate: h.mutate, isPending: false, isError: false }),
}));

const card = (over: Partial<AssignTeamCard> = {}) =>
  ({
    orderId: 'o1',
    projectId: 'p1',
    orderNumber: 'FO2153BF8F2C4',
    client: 'richieb89',
    profile: 'play_lab_fiverr',
    orderDate: '2026-12-29',
    service: 'Game',
    phase: null,
    dueAt: null,
    overdue: false,
    salesPerson: null,
    sheetStatus: 'WIP',
    remarks: null,
    projectTypeId: null,
    deliveredBy: null,
    earlierTeam: null,
    why: 'Delivered By is empty',
    sheetRow: 1131,
    ...over,
  }) as AssignTeamCard;

const sheet = (over: Partial<SheetTeam>): SheetTeam => ({ source: 'sheet', text: null, sheetRow: 1131, match: 'empty', team: null, manager: null, closest: null, ...over });
const onChanged = vi.fn();

function openModal(c = card()) {
  render(<NeedsTeam cards={[c]} total={1} types={[]} onChanged={onChanged} />);
  fireEvent.click(screen.getByRole('button', { name: 'Choose team' }));
  return screen.getByRole('dialog');
}
const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
const saveBtn = () => within(screen.getByRole('dialog')).getAllByRole('button').find((b) => /^Save/.test(b.textContent ?? '')) as HTMLButtonElement;
const red = () => screen.queryAllByRole('alert').map((a) => a.textContent);

describe('Needs a team table', () => {
  beforeEach(() => {
    h.mutate.mockReset();
    onChanged.mockReset();
    h.sheet = { data: sheet({}), isError: false };
  });
  afterEach(cleanup);

  it('lists each order with its why and a Choose team button', () => {
    render(
      <NeedsTeam
        cards={[card({ why: 'Delivered By is empty · repeat client, last order by Team Astra' }), card({ orderId: 'o2', client: 'stand333', why: 'Sheet says "Tech squad", not a portal team' })]}
        total={4}
        types={[]}
        onChanged={onChanged}
      />,
    );
    const pill = within(screen.getByRole('region', { name: 'Needs a team' })).getByRole('heading').querySelector('.f-chip.Y');
    expect(pill?.textContent).toBe('4');
    const table = screen.getByRole('table', { name: 'Needs a team' });
    expect(within(table).getAllByRole('columnheader').map((c) => c.textContent)).toEqual(['Client', 'Service', 'Profile', 'Order date', 'Due', 'Why', 'Choose team']);
    // The quoted sheet text and the last team sit in a grey chip.
    expect(screen.getByText('"Tech squad"').className).toContain('f-chip');
    expect(screen.getByText('Team Astra').className).toContain('f-chip');
    expect(screen.getByText(/repeat client, last order by/).closest('td')?.textContent).toBe('Delivered By is empty · repeat client, last order by Team Astra');
    expect(screen.getAllByRole('button', { name: 'Choose team' })).toHaveLength(2);
  });

  it('empty: nothing ticked, the red line, Save disabled until a team is ticked', () => {
    const d = openModal();
    expect(within(d).getByText('richieb89 · FO2153BF8F2C4 · Game')).toBeTruthy();
    expect(screen.getAllByRole('checkbox').some((c) => (c as HTMLInputElement).checked)).toBe(false);
    expect(red()).toContain("Delivered By is empty in the KAM sheet. The first team you tick is the main team. Update it in the KAM sheet's Delivered By column.");
    expect(saveBtn().disabled).toBe(true);
    fireEvent.click(box('Game Rangers'));
    expect(saveBtn().textContent).toBe('Save · 1 team');
    expect(saveBtn().disabled).toBe(false);
  });

  it('own team: pre-ticked as Main with the green line; moving Main away turns it red', () => {
    h.sheet = { data: sheet({ match: 'own', text: 'game rangers ', team: { id: 'game', name: 'Game Rangers' } }), isError: false };
    openModal();
    expect(box('Game Rangers').checked).toBe(true);
    expect(screen.getByText('Main').closest('label')?.textContent).toContain('Game Rangers');
    expect(screen.getByText(/The KAM sheet already says/).textContent).toBe('The KAM sheet already says Game Rangers. It is ticked as the main team.');
    expect(screen.getByText('(Delivered By was empty at the last sync)')).toBeTruthy();
    expect(red()).toEqual([]);
    fireEvent.click(box('Binary Bards'));
    expect(saveBtn().textContent).toBe('Save · 2 teams');
    // Main is the first ticked: unticking it makes the next ticked Main.
    fireEvent.click(box('Game Rangers'));
    expect(screen.getByText('Main').closest('label')?.textContent).toContain('Binary Bards');
    expect(red()).toContain('Main differs from the KAM sheet (Game Rangers). Update Delivered By to Binary Bards.');
  });

  it("another manager's team: nothing ticked, Save stays disabled, red line names team and manager", () => {
    h.sheet = { data: sheet({ match: 'other', text: 'Team Astra', team: { id: 'astra', name: 'Team Astra' }, manager: 'Anisur Rahman' }), isError: false };
    openModal();
    expect(screen.getAllByRole('checkbox').some((c) => (c as HTMLInputElement).checked)).toBe(false);
    expect(red()).toContain('The KAM sheet says Team Astra, which belongs to Anisur Rahman. It moves there on the next sync. If that is wrong, update Delivered By first.');
    fireEvent.click(box('Game Rangers'));
    expect(saveBtn().disabled).toBe(true);
  });

  it('unknown text with a closest team: that team is ticked and named in the red line', () => {
    h.sheet = { data: sheet({ match: 'unknown', text: 'Tech squad', closest: { id: 'tech', name: 'Tech Squad Solutions' } }), isError: false };
    openModal(card({ deliveredBy: 'Tech squad' }));
    expect(box('Tech Squad Solutions').checked).toBe(true);
    expect(red()).toContain('The KAM sheet says "Tech squad", which is not a portal team. Update Delivered By to the exact name: Tech Squad Solutions.');
  });

  it('unknown text with no clear match: nothing ticked, the name left out', () => {
    h.sheet = { data: sheet({ match: 'unknown', text: 'xyz' }), isError: false };
    openModal();
    expect(screen.getAllByRole('checkbox').some((c) => (c as HTMLInputElement).checked)).toBe(false);
    expect(red()).toContain('The KAM sheet says "xyz", which is not a portal team. Update Delivered By to the exact name.');
  });

  it('last sync: the grey note; a failed sheet call still opens the modal with the last sync', () => {
    h.sheet = { data: sheet({ source: 'lastSync' }), isError: false };
    openModal();
    expect(screen.getByText("Couldn't read the KAM sheet just now; showing the last sync.")).toBeTruthy();
    cleanup();
    h.sheet = { data: undefined, isError: true };
    openModal(card({ deliveredBy: 'Tech squad' }));
    expect(screen.getByText("Couldn't read the KAM sheet just now; showing the last sync.")).toBeTruthy();
    expect(red()).toContain('The KAM sheet says "Tech squad", which is not a portal team. Update Delivered By to the exact name.');
    fireEvent.click(box('Game Rangers'));
    expect(saveBtn().disabled).toBe(false);
  });

  it('a team with no leader can be chosen and says who adds the members', () => {
    openModal();
    expect(screen.getByText('No leader yet')).toBeTruthy();
    fireEvent.click(box('FSD Team 4'));
    expect(screen.getByText('No leader yet: the Operations Manager adds the members.')).toBeTruthy();
  });

  it('search filters the teams', () => {
    openModal();
    fireEvent.change(screen.getByPlaceholderText('Type a team name'), { target: { value: 'bin' } });
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });

  it('save sends the teams main first, removes the row and shows the sheet reminder with the row', () => {
    vi.useFakeTimers();
    try {
      openModal();
      fireEvent.click(box('Game Rangers'));
      fireEvent.click(box('Binary Bards'));
      fireEvent.click(saveBtn());
      expect(h.mutate).toHaveBeenCalledWith({ orderId: 'o1', teamIds: ['game', 'binary'], expectNoTeam: true }, expect.anything());
      act(() => h.mutate.mock.calls[0][1].onSuccess({}));
      expect(screen.queryByRole('dialog')).toBeNull();
      // The row shows its teams for a moment, the count goes down, then the row leaves.
      const row = within(screen.getByRole('table')).getAllByRole('row')[1];
      expect(within(row).getByRole('status').textContent).toBe('Game Rangers, Binary Bards');
      expect(within(row).queryByRole('button', { name: 'Choose team' })).toBeNull();
      expect(screen.getByRole('heading').querySelector('.f-chip.Y')?.textContent).toBe('0');
      const reminder = () => screen.queryAllByRole('status').find((s) => s.textContent?.startsWith('Team assigned.'));
      expect(reminder()?.textContent).toContain("Team assigned. Don't leave the KAM sheet blank: update Game Rangers in Delivered By (row 1131).");
      act(() => vi.advanceTimersByTime(1500));
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.getByText('Every order has a team')).toBeTruthy();
      expect(onChanged).toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(4500));
      expect(reminder()).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it('save with Main equal to the sheet says it matches', () => {
    h.sheet = { data: sheet({ match: 'own', team: { id: 'game', name: 'Game Rangers' } }), isError: false };
    openModal();
    fireEvent.click(saveBtn());
    act(() => h.mutate.mock.calls[0][1].onSuccess({}));
    expect(screen.getAllByRole('status').some((s) => s.textContent?.includes('Team assigned. Matches the KAM sheet.'))).toBe(true);
  });

  it('409: shows who has it, blocks a second save and removes the row', () => {
    openModal();
    fireEvent.click(box('Game Rangers'));
    fireEvent.click(saveBtn());
    act(() => h.mutate.mock.calls[0][1].onError(new ApiError(409, 'Already given to Neural Nexus by Anisur Rahman')));
    expect(red()).toContain('Already given to Neural Nexus by Anisur Rahman');
    expect(saveBtn().disabled).toBe(true);
    expect(onChanged).toHaveBeenCalled();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('closes with Esc and with ×', () => {
    openModal();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Choose team' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('under 640 px each order is a card with a full-width Choose team, and no table', () => {
    const mm = window.matchMedia;
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      render(<NeedsTeam cards={[card({ orderNumber: 'FO123' })]} total={1} types={[]} onChanged={onChanged} />);
      expect(screen.queryByRole('table')).toBeNull();
      const item = within(screen.getByRole('list', { name: 'Needs a team' })).getByRole('listitem');
      expect(within(item).getByText('FO123')).toBeTruthy();
      expect(item.textContent).toContain('Delivered By is empty');
      fireEvent.click(within(item).getByRole('button', { name: 'Choose team' }));
      expect(screen.getByRole('dialog')).toBeTruthy();
    } finally {
      window.matchMedia = mm;
    }
  });
});
