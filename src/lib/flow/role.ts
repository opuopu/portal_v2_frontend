'use client';

import { useAccess, type Access } from '@/lib/auth/access';
import type { FlowRole } from './types';

// ADR 0102: the one place that turns the access answer into a version 2 role. It only picks screens and menu items;
// every route on the server checks again.

export const ROLE_LABEL: Record<FlowRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  VIEWER: 'Viewer',
  OPS_MANAGER: 'Operations Manager',
  OPS_LEADER: 'Operations Leader',
  OPS_MEMBER: 'Operations Member',
  SALES_LEADER: 'Sales Leader',
  SALES_MEMBER: 'Sales Member',
  BDT: 'BDT',
  NONE: 'No team yet',
};

export function flowRole(access: Access | undefined): FlowRole {
  if (!access) return 'NONE';
  if (access.systemRole === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (access.systemRole === 'VIEWER') return 'VIEWER';
  const c = access.capabilities ?? {};
  // The server names the role. A member standing in for an away Leader today gets the Leader's screens.
  if (access.flowRole && access.flowRole !== 'NONE') return access.flowRole === 'OPS_MEMBER' && c.canUseOpsDesk ? 'OPS_LEADER' : access.flowRole;
  // An older answer without the role: the server puts Projects in the menu only for people who lead a part of Operation. A Manager leads a service line
  // and no team. Someone standing in for a Leader today has the desk without Projects.
  const leadsOperation = access.menu?.includes('projects') ?? false;
  if (leadsOperation && !c.isTeamLead && (c.canUseOpsDesk || !c.isOpsMember)) return 'OPS_MANAGER';
  if (c.canUseOpsDesk) return 'OPS_LEADER';
  if (c.isOpsMember) return 'OPS_MEMBER';
  if (c.canSeeLiveProfiles) return 'SALES_LEADER';
  if (c.canSeeSalesDesk) return 'SALES_MEMBER';
  if (c.canManageProfiles) return 'BDT';
  return 'NONE';
}

/** Where login lands. ADR 0123: BDT lands on Send update. */
export const homePath = (role: FlowRole): string => (role === 'BDT' ? '/send-update' : '/dashboard');

export const isSales = (role: FlowRole): boolean => role === 'SALES_LEADER' || role === 'SALES_MEMBER';

export function useFlowRole(): { role: FlowRole; loading: boolean } {
  const { data, isPending } = useAccess();
  return { role: flowRole(data), loading: isPending };
}
