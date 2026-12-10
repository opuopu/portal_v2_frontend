'use client';

import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';

export type Position = 'HEAD' | 'DEPUTY' | 'MEMBER';

export type OrgMember = {
  membershipId: string;
  userId: string;
  name: string;
  /** Null unless the caller may manage this member or is Super Admin. */
  employeeId: string | null;
  email?: string | null;
  designation: string | null;
  position: Position;
  status?: 'ACTIVE' | 'BLOCKED' | 'MUST_CHANGE_PASSWORD';
  mustChangePassword?: boolean;
  lastLoginAt?: string | null;
  /** Reset password, block or unblock and permanent delete are allowed for the caller. */
  canManage?: boolean;
};

export type OrgUnitNode = {
  id: string;
  name: string;
  type: 'DEPARTMENT' | 'SERVICE_LINE' | 'TEAM';
  departmentKind: 'SALES' | 'OPERATION' | 'BDT' | null;
  parentId: string | null;
  isActive: boolean;
  /** The caller may add members and invite into this unit. */
  canManage: boolean;
  /** Flags that show the department and team controls. The server checks every write. */
  canAddTeam?: boolean;
  canAddSubDepartment?: boolean;
  canEdit?: boolean;
  canAppointHead?: boolean;
  canRemoveMembers?: boolean;
  /** ADR 0077: the viewer leads this team and may remove its plain members. */
  canRemoveTeamMembers?: boolean;
  /** The caller may change this team's Lead (Managers and Super Admin). */
  canChangeLead?: boolean;
  /** Sales team: the caller may move profiles into it (Super Admin or Sales Manager). */
  canMoveProfiles?: boolean;
  /** Sales team: the caller may add and remove its profiles. */
  canEditProfiles?: boolean;
  members: OrgMember[];
};

/** Coarse flags used only to hide actions. The backend checks every write. */
export type OrgMe = {
  systemRole: string;
  canInvite: boolean;
  canListUsers: boolean;
  canBlock: boolean;
  canGrantTools: boolean;
  canRestore: boolean;
  canEditDesignations: boolean;
  canCreateDepartment?: boolean;
};

export type OrgSuperAdmin = { id: string; name: string; employeeId: string };
export type OrgTreeData = { me: OrgMe; units: OrgUnitNode[]; superAdmins?: OrgSuperAdmin[] };
export type Designation = { id: string; name: string; isActive: boolean; sortOrder: number };

export const useOrgTree = () =>
  useQuery({ queryKey: ['org-tree'], queryFn: () => api.request<OrgTreeData>('/org-units/tree') });

/** What the Team page shows: the whole tree for Super Admin and Viewer, a department or sub-department for its Head or Manager, one team for its Leader. Others get 403. */
export const useTeamView = () =>
  useQuery({
    queryKey: ['org-tree', 'team'],
    queryFn: () => api.request<OrgTreeData>('/org-units/team'),
    retry: false,
  });

export const useDesignations = (includeInactive = false) =>
  useQuery({
    queryKey: ['designations', includeInactive],
    queryFn: () => api.request<Designation[]>(`/designations${includeInactive ? '?includeInactive=true' : ''}`),
  });

export const POSITION_LABEL: Record<Position, string> = { HEAD: 'Head', DEPUTY: 'Deputy', MEMBER: 'Member' };

/** A message to show next to the control, with what to do next. */
export const errorText = (e: unknown): string => {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'You are not allowed to do this. Ask your Head or an admin.';
    if (e.status === 409 || e.status === 400) return e.message;
    return `${e.message}. Try again.`;
  }
  return 'Could not reach the server. Check your connection and try again.';
};
