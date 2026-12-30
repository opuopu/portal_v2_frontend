import { describe, expect, it } from 'vitest';
import {
  cascadePreview,
  changedSince,
  changes,
  chatRows,
  countInChat,
  fromPanel,
  mergeOptions,
  readWidth,
  remove,
  removeMember,
  restorePerson,
  savedChatCount,
  toBody,
  toggle,
  undoChange,
  wantedPeople,
} from '../src/lib/direct-clients/people-panel-state';
import { superAdminPanel } from './people-panel-fixture';

const start = () => fromPanel(superAdminPanel());
const norm = (s: Record<string, string[]>) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [...v].sort()]));

describe('people panel state: cascade', () => {
  it('removing a team takes its members, but a person in two chosen teams stays', () => {
    const { sel, catalog } = start();
    const after = remove(sel, catalog, 'opsTeams', 't1');
    expect(after.opsTeams).toEqual(['t2']);
    expect(after.opsMembers).toEqual(['u2', 'u9']);
    expect(remove(after, catalog, 'opsTeams', 't2').opsMembers).toEqual([]);
  });

  it('removing a manager takes their teams and those teams’ members', () => {
    const { sel, catalog } = start();
    const after = remove(sel, catalog, 'managers', 'm1');
    expect(after.managers).toEqual(['m2']);
    expect(after.opsTeams).toEqual(['t2']);
    expect(after.opsMembers).toEqual(['u2', 'u9']);
  });

  it('removing a sales team takes its members; one-team mode replaces the team', () => {
    const { sel, catalog } = start();
    expect(remove(sel, catalog, 'salesTeams', 's1').salesMembers).toEqual([]);
    const replaced = toggle(sel, catalog, 'salesTeams', 's2', true);
    expect(replaced.salesTeams).toEqual(['s2']);
    expect(replaced.salesMembers).toEqual([]);
  });

  it('the confirm dialog names exactly who leaves', () => {
    const { sel, catalog } = start();
    expect(cascadePreview(sel, catalog, 'opsTeams', 't1')).toEqual({ title: 'Remove operation team Neural Nexus?', takes: ['Hasibul Hasan Shanto (leader)', 'Sadia Islam'] });
    expect(cascadePreview(sel, catalog, 'managers', 'm2')).toEqual({ title: 'Remove ops manager Anisur Rahman?', takes: ['Team Meta Ads (team)', 'Tauhidul Islam (leader)', 'Karim Uddin'] });
    expect(cascadePreview(sel, catalog, 'opsMembers', 'u1').takes).toEqual([]);
  });
});

describe('people panel state: changes and undo', () => {
  it('lists every change with a plain label', () => {
    const { sel, catalog } = start();
    const next = remove(toggle(sel, catalog, 'opsMembers', 'u1'), catalog, 'opsTeams', 't2');
    expect(changes(sel, next, catalog).map((c) => c.label)).toEqual(['Operation team Team Meta Ads removed', 'Member Sadia Islam removed', 'Member Karim Uddin removed']);
  });

  it('undoing a removed member brings back their team and manager', () => {
    const { sel, catalog } = start();
    const gone = remove(sel, catalog, 'managers', 'm1');
    const sadia = changes(sel, gone, catalog).find((c) => c.id === 'u1')!;
    const back = undoChange(gone, sel, catalog, sadia);
    expect(back.opsMembers).toContain('u1');
    expect(back.opsTeams).toContain('t1');
    expect(back.managers).toContain('m1');
  });

  it('undoing an added team removes it again; Undo on a leaving leader restores the saved team and its members', () => {
    const { sel, catalog: c0 } = start();
    const catalog = mergeOptions(c0, 'opsTeams', [{ id: 'm1', title: 'Md Nur Mohammod’s teams', items: [{ id: 't3', name: 'Binary Bards', sub: 'Leader: Nadir Hossain', auto: false, locked: false }] }]);
    const added = toggle(sel, catalog, 'opsTeams', 't3');
    const ch = changes(sel, added, catalog);
    expect(ch.map((x) => x.label)).toEqual(['Operation team Binary Bards added']);
    expect(undoChange(added, sel, catalog, ch[0])).toEqual(sel);

    const gone = remove(sel, catalog, 'opsTeams', 't1');
    expect(norm(restorePerson(gone, sel, catalog, 'tl1'))).toEqual(norm(sel));
  });

  it('counts what changed in one dropdown since it opened', () => {
    const { sel, catalog } = start();
    expect(changedSince(sel, toggle(sel, catalog, 'managers', 'm3'), 'managers')).toBe('+1');
    expect(changedSince(sel, sel, 'managers')).toBe('');
  });
});

describe('people panel state: who is in the chat', () => {
  it('marks new people and people who leave on Save', () => {
    const d = superAdminPanel();
    const { sel, catalog: c0 } = fromPanel(d);
    const catalog = mergeOptions(c0, 'opsMembers', [{ id: 't2', title: 'Team Meta Ads', items: [{ id: 'tl2', name: 'Tauhidul Islam', sub: 'Team Leader', auto: true, locked: false }, { id: 'u5', name: 'Tania Hasan', sub: 'Member', auto: false, locked: false }] }]);
    const next = toggle(removeMember(sel, 'u1'), catalog, 'opsMembers', 'u5');
    const rows = chatRows(d, next, catalog, true);
    expect(rows.find((r) => r.userId === 'u1')).toMatchObject({ leaving: true });
    expect(rows.find((r) => r.userId === 'u5')).toMatchObject({ isNew: true, removable: true, teams: ['Team Meta Ads'] });
    expect(rows.find((r) => r.userId === 'sa')).toMatchObject({ leaving: false, why: 'Always' });
    expect(rows.find((r) => r.userId === 'u9')).toMatchObject({ active: false, leaving: false });
  });

  it('orders the chat by role, then A to Z, and shows a manager’s chosen teams', () => {
    const d = superAdminPanel();
    const { sel, catalog } = fromPanel(d);
    const rows = chatRows(d, sel, catalog, true);
    expect(rows.map((r) => r.name)).toEqual(['Super Admin', 'Anisur Rahman', 'Md Nur Mohammod', 'Hasibul Hasan Shanto', 'Tauhidul Islam', 'Jubeyar Hossain', 'Karim Uddin', 'Nusrat Jahan', 'Rakib Akter', 'Sadia Islam']);
    expect(rows.find((r) => r.userId === 'm1')!.teams).toEqual(['Neural Nexus']);
  });

  it('counts the saved chat the same way as the list, Super Admin included', () => {
    const d = superAdminPanel();
    const { sel, catalog } = fromPanel(d);
    expect(savedChatCount(d)).toBe(10);
    expect(savedChatCount(d)).toBe(countInChat(chatRows(d, sel, catalog, true)));
  });

  it('lists a person in two teams once', () => {
    const { sel, catalog } = start();
    const rakib = [...wantedPeople(sel, catalog).values()].filter((w) => w.userId === 'u2');
    expect(rakib).toHaveLength(1);
    expect(rakib[0].teams).toEqual(['Neural Nexus', 'Team Meta Ads']);
  });

  it('builds the full wanted state for the save', () => {
    const { sel } = start();
    expect(toBody(sel, 4)).toEqual({ version: 4, managerIds: ['m1', 'm2'], opsTeamIds: ['t1', 't2'], opsMemberIds: ['u1', 'u2', 'u9'], salesTeamIds: ['s1'], salesMemberIds: ['v1'], otherIds: [] });
  });

  it('keeps the remembered width between 300 and 640', () => {
    expect(readWidth(null)).toBe(360);
    expect(readWidth('100')).toBe(300);
    expect(readWidth('900')).toBe(640);
    expect(readWidth('512')).toBe(512);
    expect(readWidth('wide')).toBe(360);
  });
});
