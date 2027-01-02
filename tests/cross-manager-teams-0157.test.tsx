import { describe, expect, it } from 'vitest';
import { assignCards, OTHER_TEAM_NOTE, type AssignList } from '@/lib/ops/desk';

// ADR 0157: another Manager's team on the same order is a header-only card, with no members to tick.
const member = (id: string, name: string) => ({ id, name, activeOrders: 0, offToday: false, self: false, line: name });
const data: Pick<AssignList, 'groups' | 'members' | 'teamId' | 'teamName' | 'otherTeams'> = {
  teamId: 'ta',
  teamName: 'Code Crafters',
  groups: [{ teamId: 'ta', teamName: 'Code Crafters', main: true, heading: 'Code Crafters (main)', members: [member('u1', 'Rakib Hasan')] }],
  otherTeams: [{ teamId: 'tb', teamName: 'Team Astra', main: false }],
  members: [member('u1', 'Rakib Hasan')],
};

describe('assign cards with another manager’s team', () => {
  it('lists own team members, then the other team as a locked header with no members', () => {
    const cards = assignCards(data);
    expect(cards.map((c) => [c.key, c.name, c.members.length, !!c.locked])).toEqual([
      ['ta', 'Code Crafters', 1, false],
      ['tb', 'Team Astra', 0, true],
    ]);
  });

  it('keeps the header when the caller has no members of their own, and the note reads as agreed', () => {
    expect(assignCards({ ...data, groups: [] }).map((c) => c.key)).toEqual(['tb']);
    expect(OTHER_TEAM_NOTE).toBe("Members are chosen by this team's manager or Lead");
  });
});
