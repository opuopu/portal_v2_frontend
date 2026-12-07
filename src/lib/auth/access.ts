'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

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
    | 'canUseOpsDesk'
    | 'isOpsMember'
    | 'isTeamLead',
    boolean
  >
>;
export type Access = { systemRole: string; menu: MenuKey[]; toolPermissions: ToolPermission[]; capabilities?: Capabilities };

/** My tasks menu item: the server's own My tasks check (anyone in an Operation team). */
export const seesMyTasks = (access: Access | undefined): boolean => access?.capabilities?.isOpsMember === true;

/** Ops desk menu item: the server's own desk check (a Lead, the backup today, an Operation Manager, the Super Admin). */
export const seesOpsDesk = (access: Access | undefined): boolean => access?.capabilities?.canUseOpsDesk === true;

/** What the backend says this person may open. Only used to hide menu items; routes still check themselves. */
export function useAccess() {
  return useQuery({ queryKey: ['access'], queryFn: () => api.request<Access>('/auth/me/access') });
}
