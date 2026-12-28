import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/api', () => ({ api: { request: vi.fn() } }));

import { teamGroups } from '@/lib/flow/api';

type Team = { id: string; name: string; line?: string; manager?: string };

describe('teamGroups', () => {
  it('shows "My teams" first, then one group per other Manager', () => {
    const teams: Team[] = [
      { id: '1', name: 'Code Crafters' },
      { id: '2', name: 'Team SEO', line: 'Digital Marketing', manager: 'Fahim' },
      { id: '3', name: 'Binary Bards' },
      { id: '4', name: 'Team Meta Ads', line: 'Digital Marketing', manager: 'Fahim' },
      { id: '5', name: 'Team Shopify', line: 'Shopify', manager: 'Opu' },
      { id: '6', name: 'Team Wix', line: 'Wix' },
    ];
    // "No manager" goes last even when it comes first.
    expect(teamGroups([teams[5], teams[1]]).map((g) => g.title)).toEqual(['Fahim · Digital Marketing', 'No manager · Wix']);
    const groups = teamGroups(teams);
    expect(groups.map((g) => g.title)).toEqual(['My teams', 'Fahim · Digital Marketing', 'Opu · Shopify', 'No manager · Wix']);
    expect(groups.map((g) => g.teams.map((t) => t.id))).toEqual([['1', '3'], ['2', '4'], ['5'], ['6']]);
  });

  it('shows one untitled group when there are only own teams', () => {
    const own: Team[] = [
      { id: '1', name: 'A' },
      { id: '2', name: 'B' },
    ];
    const other: Team[] = [{ id: '2', name: 'B', line: 'X' }];
    const none: Team[] = [];
    expect(teamGroups(own)).toEqual([{ title: '', teams: own }]);
    expect(teamGroups(other)[0].title).toBe('No manager · X');
    expect(teamGroups(none)).toEqual([{ title: '', teams: [] }]);
  });
});
