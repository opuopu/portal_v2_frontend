import { describe, expect, it } from 'vitest';
import { groupByCategory, profilesByStation, type Station } from '../src/lib/stations/stations';

const st = (id: string, name: string, category: string): Station => ({
  id,
  name,
  category,
  leader: null,
  members: [],
  profiles: [],
});

describe('stations helpers', () => {
  it('groups stations by category, both in name order', () => {
    const groups = groupByCategory([st('1', 'Zeta', 'Mobile app'), st('2', 'Game', 'Game'), st('3', 'Alpha', 'Mobile app')]);
    expect(groups.map((g) => g.category)).toEqual(['Game', 'Mobile app']);
    expect(groups[1].stations.map((s) => s.name)).toEqual(['Alpha', 'Zeta']);
  });

  it('splits profiles by station, with no station under null', () => {
    const map = profilesByStation([
      { id: 'a', name: 'a', stationId: 's1' },
      { id: 'b', name: 'b', stationId: null },
      { id: 'c', name: 'c', stationId: 's1' },
    ]);
    expect(map.get('s1')?.map((p) => p.id)).toEqual(['a', 'c']);
    expect(map.get(null)?.map((p) => p.id)).toEqual(['b']);
  });
});
