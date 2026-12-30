import type { PeoplePanelData } from '../src/lib/direct-clients/people-panel-state';

// One chat: two Ops Managers' teams, a person in two teams, a sales team, an inactive member.
export const superAdminPanel = (): PeoplePanelData => ({
  version: 4,
  role: 'SUPER_ADMIN',
  can: { managers: 'many', opsTeams: 'any', opsMembers: 'any', salesTeams: 'many', salesMembers: 'any' },
  managers: [
    { id: 'm1', name: 'Md Nur Mohammod', active: true, locked: false },
    { id: 'm2', name: 'Anisur Rahman', active: true, locked: false },
  ],
  opsTeams: [
    { id: 't1', name: 'Neural Nexus', managerId: 'm1', managerName: 'Md Nur Mohammod', mine: false, leader: { id: 'tl1', name: 'Hasibul Hasan Shanto' }, locked: false },
    { id: 't2', name: 'Team Meta Ads', managerId: 'm2', managerName: 'Anisur Rahman', mine: false, leader: { id: 'tl2', name: 'Tauhidul Islam' }, locked: false },
  ],
  opsMembers: [
    { userId: 'u1', name: 'Sadia Islam', teamIds: ['t1'], active: true, locked: false },
    { userId: 'u2', name: 'Rakib Akter', teamIds: ['t1', 't2'], active: true, locked: false },
    { userId: 'u9', name: 'Karim Uddin', teamIds: ['t2'], active: false, locked: false },
  ],
  salesTeams: [{ id: 's1', name: 'Fiverr Sales A', leader: { id: 'sl1', name: 'Jubeyar Hossain' }, locked: false }],
  salesMembers: [{ userId: 'v1', name: 'Nusrat Jahan', salesTeamId: 's1', active: true, locked: false }],
  others: [],
  inChat: [
    { userId: 'sa', name: 'Super Admin', role: 'SUPER_ADMIN', why: 'Always', active: true, removable: false },
    { userId: 'm1', name: 'Md Nur Mohammod', role: 'OPS_MANAGER', why: 'Auto', active: true, removable: false },
    { userId: 'm2', name: 'Anisur Rahman', role: 'OPS_MANAGER', why: 'Auto', active: true, removable: false },
    { userId: 'tl1', name: 'Hasibul Hasan Shanto', role: 'TEAM_LEADER', why: 'Auto', active: true, removable: false },
    { userId: 'tl2', name: 'Tauhidul Islam', role: 'TEAM_LEADER', why: 'Auto', active: true, removable: false },
    { userId: 'u1', name: 'Sadia Islam', role: 'MEMBER', why: 'Member', active: true, removable: true },
    { userId: 'u2', name: 'Rakib Akter', role: 'MEMBER', why: 'Member', active: true, removable: true },
    { userId: 'u9', name: 'Karim Uddin', role: 'MEMBER', why: 'Member', active: false, removable: true },
    { userId: 'sl1', name: 'Jubeyar Hossain', role: 'SALES_LEADER', why: 'Auto', active: true, removable: false },
    { userId: 'v1', name: 'Nusrat Jahan', role: 'MEMBER', why: 'Member', active: true, removable: true },
  ],
});
