'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { FlowRole } from '@/lib/flow/types';
import { rememberViewer } from '@/lib/auth/wording';

export type MenuKey = 'my-work' | 'projects' | 'issues' | 'chat' | 'team' | 'more';
export type ToolPermission =
  | 'UPDATE_SHEET_CREATE'
  | 'UPDATE_SHEET_TL_CHECK'
  | 'UPDATE_SHEET_DONE'
  | 'ISSUE_CREATE'
  | 'ISSUE_UPDATE'
  | 'ANNOUNCEMENT_CREATE';
/** Yes/no flags for screens. Missing means no. Only used to hide buttons; the backend checks again. */
export type Capabilities = Partial<
  Record<
    | 'isComplaintManager'
    | 'canReadAuditLog'
    | 'canRegisterSheet'
    | 'canSyncNow'
    | 'canSyncStatus'
    | 'canMapTeamNames'
    | 'canOpenStations'
    | 'canManageProfiles'
    | 'canSeeNoTeamProjects'
    | 'canHoldProfiles'
    | 'canEditShifts'
    | 'canSeeLiveProfiles'
    | 'canSeeProfilesBoard'
    | 'canUseOpsDesk'
    | 'isOpsMember'
    | 'canSeeDashboard'
    | 'canSeeSalesDesk'
    | 'isTeamLead'
    | 'canAddPeople'
    | 'canManagePeople',
    boolean
  >
>;
/** T-337: the server's feature switches. Missing means off. */
export type Features = { clientUpdates: boolean; ai: boolean; dailyLog: boolean };
export type Access = { systemRole: string; flowRole?: FlowRole; menu: MenuKey[]; toolPermissions: ToolPermission[]; capabilities?: Capabilities; features?: Partial<Features> };

/** In an Operation team: the server's own check for GET /work/my-tasks and GET /work/my-desk. */
export const seesMyTasks = (access: Access | undefined): boolean => access?.capabilities?.isOpsMember === true;

/** The Lead's desk: the server's own desk check (a Lead, the backup today, an Operation Manager, the Super Admin). */
export const seesOpsDesk = (access: Access | undefined): boolean => access?.capabilities?.canUseOpsDesk === true;

/**
 * T-323: has a "My dashboard" (/ops-desk): the Lead's desk for whoever the server lets into it, and their own orders
 * and tickets for anyone else in an Operation team. Each view asks its own route, which checks again.
 */
export const seesMyDashboard = (access: Access | undefined): boolean => seesOpsDesk(access) || seesMyTasks(access);

/** T-323: works on the Operation side (member, Lead, backup or Manager). The Super Admin is not counted: they keep the company menu. */
export const isOperationUser = (access: Access | undefined): boolean => access?.systemRole !== 'SUPER_ADMIN' && seesMyDashboard(access);

/** T-322: has a team dashboard: the server's own check for GET /work/dashboard (Super Admin, a Team Lead, a Manager). */
export const seesDashboard = (access: Access | undefined): boolean => access?.capabilities?.canSeeDashboard === true;

/** T-324: in a Sales team or leading one: the server's own check for GET /work/sales-desk (the Sales "My dashboard"). */
export const seesSalesDesk = (access: Access | undefined): boolean => access?.capabilities?.canSeeSalesDesk === true;

/** What the backend says this person may open. Only used to hide menu items; routes still check themselves. */
export function useAccess() {
  return useQuery({
    queryKey: ['access'],
    queryFn: async () => {
      const a = await api.request<Access>('/auth/me/access');
      rememberViewer(a);
      return a;
    },
  });
}
