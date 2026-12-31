'use client';

import { useQuery, type QueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';

/** MANAGER is the one optional leader of the BDT department. */
export type Position = 'HEAD' | 'DEPUTY' | 'MEMBER' | 'MANAGER';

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
  /** The team's Lead who is also an Operations Manager. */
  alsoManager?: boolean;
};

export type OrgUnitNode = {
  id: string;
  name: string;
  type: 'DEPARTMENT' | 'SERVICE_LINE' | 'TEAM';
  departmentKind: 'SALES' | 'OPERATION' | 'BDT' | null;
  parentId: string | null;
  isActive: boolean;
  /** ADR 0099: the department this unit sits in, also when that department is outside the caller's view. */
  side?: 'SALES' | 'OPERATION' | 'BDT' | null;
  /** The caller may add members and invite into this unit. */
  canManage: boolean;
  /** Flags that show the department and team controls. The server checks every write. */
  canAddTeam?: boolean;
  canAddSubDepartment?: boolean;
  canEdit?: boolean;
  canAppointHead?: boolean;
  canRemoveMembers?: boolean;
  /** ADR 0112: the caller may bring a new person into this unit. */
  canAddMembers?: boolean;
  /** ADR 0099: a Sales team may have several leaders. */
  severalLeaders?: boolean;
  /** ADR 0099: move this team to another sub-department (Super Admin). */
  canMove?: boolean;
  /** ADR 0099: close this unit; false on the three departments. */
  canClose?: boolean;
  /** ADR 0077: the viewer leads this team and may remove its plain members. */
  canRemoveTeamMembers?: boolean;
  /** The caller may change this team's Lead (Managers and Super Admin). */
  canChangeLead?: boolean;
  /** The caller may make themself this team's Lead. */
  canTakeLead?: boolean;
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
  /** ADR 0112: may add people to at least one team. */
  canAddPeople?: boolean;
};

export type OrgSuperAdmin = { id: string; name: string; employeeId: string };
export type OrgTreeData = { me: OrgMe; units: OrgUnitNode[]; superAdmins?: OrgSuperAdmin[] };
export type Designation = { id: string; name: string; isActive: boolean; sortOrder: number };

/** The department a unit sits in (its own kind, or the first ancestor's that has one). Only a DEPARTMENT row carries departmentKind. */
export const sideOfUnit = (units: OrgUnitNode[], unitId: string): OrgUnitNode['departmentKind'] => {
  const byId = new Map(units.map((u) => [u.id, u]));
  for (let u = byId.get(unitId); u; u = u.parentId ? byId.get(u.parentId) : undefined) if (u.departmentKind) return u.departmentKind;
  return null;
};

/** After any change to a person, a team or a leader: the teams (org-tree) and the People list (users) both show it at once. */
export const refreshPeople = (qc: QueryClient) => Promise.all([qc.invalidateQueries({ queryKey: ['org-tree'] }), qc.invalidateQueries({ queryKey: ['users'] })]);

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

export type ClosedUnit = { id: string; name: string; type: OrgUnitNode['type']; parentId: string | null; parentName: string | null; canReopen: boolean };
/** The closed units, for the Super Admin only. */
export const useClosedUnits = (enabled: boolean) =>
  useQuery({ queryKey: ['org-tree', 'closed'], queryFn: () => api.request<ClosedUnit[]>('/org-units/closed'), enabled, retry: false });

/** The people who lead a unit: every Leader of a Sales team, the one Leader or Manager elsewhere. */
export const leadersOf = (unit: Pick<OrgUnitNode, 'members'>): OrgMember[] => unit.members.filter((m) => m.position === 'HEAD' || m.position === 'MANAGER');

export const POSITION_LABEL: Record<Position, string> = { HEAD: 'Head', DEPUTY: 'Deputy', MEMBER: 'Member', MANAGER: 'Leader' };

/** A message to show next to the control, with what to do next. */
export const errorText = (e: unknown): string => {
  if (e instanceof ApiError) {
    if (e.status === 403) return 'You are not allowed to do this. Ask your Head or an admin.';
    // A refused field says why (for example, ADR 0137's official email rule), not just "Validation Error".
    if (e.status === 400 && e.errorSources[0]?.message) return e.errorSources[0].message;
    if (e.status === 409 || e.status === 400) return e.message;
    // ADR 0122: a message that already says what to do (the KAM sheet check) stays as it is.
    if (/Try again\.$/.test(e.message)) return e.message;
    return `${e.message}. Try again.`;
  }
  return 'Could not reach the server. Check your connection and try again.';
};
