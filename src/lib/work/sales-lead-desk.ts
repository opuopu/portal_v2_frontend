import { api } from '@/lib/api';
import { SALES_DESK_KEY, type DeskTicket } from './sales-desk';

// T-332 / ADR 0069 §5: the Sales Lead's team dashboard (GET /work/sales-lead-desk). Read-only; it sits under the
// Sales desk key, so the same live events refetch it.

export type LeadBoxKey = 'freeWithOpenWork' | 'opsRequestsOver12h' | 'clientUpdatesDue' | 'lateOrders' | 'proofPending' | 'deliveredToday';

export type LeadFreeProfile = {
  profileId: string;
  name: string;
  teamId: string | null;
  stationId: string | null;
  stationName: string | null;
  openProjects: number;
  openTickets: number;
  freeSince: string | null;
};

export type LeadOrder = {
  id: string;
  projectId: string;
  orderNumber: string | null;
  client: string | null;
  projectName: string | null;
  profileName: string | null;
  stage: string;
  stageLabel: string;
  deadlineAt: string | null;
  late: boolean;
  lateMinutes: number;
  deliveredAt?: string;
};

export type LeadStation = {
  stationId: string | null;
  stationName: string | null;
  profiles: number;
  holdersOnShift: number;
  updatesDue: number;
  opsRequests: number;
  opsRequestsOver12h: number;
  highRiskClients: number;
};

export type SalesLeadDesk = {
  teams: { teamId: string; name: string }[];
  counts: Record<LeadBoxKey, number>;
  freeWithOpenWork: LeadFreeProfile[];
  opsRequestsOver12h: DeskTicket[];
  clientUpdatesDue: DeskTicket[];
  lateOrders: LeadOrder[];
  proofPending: LeadOrder[];
  deliveredToday: LeadOrder[];
  stations: LeadStation[];
};

/** `teamId` narrows the answer to one team the Lead leads; the server refuses any other. */
export const salesLeadDeskKey = (teamId?: string | null) => [...SALES_DESK_KEY, 'lead', teamId ?? 'all'] as const;
export const fetchSalesLeadDesk = (teamId?: string | null) => api.request<SalesLeadDesk>(`/work/sales-lead-desk${teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''}`);
