import { api } from '@/lib/api';
import { SALES_DESK_KEY, type DeskMeeting, type DeskTicket } from '@/lib/work/sales-desk';

// T-348 / ADR 0087: the one Sales dashboard (GET /work/sales-board), for a Sales member and a Sales Lead. Its key sits
// under the Sales desk key, so every live event that refetches the desk refetches this too.

export type BoardCardKey = 'waitingOnMe' | 'waitingOnOps' | 'readyToDeliver' | 'clientIssues' | 'meetingsToday' | 'late' | 'clientUpdatesDue';

export type BoardProject = {
  projectId: string;
  projectName: string;
  client: string | null;
  profileId: string | null;
  profileName: string | null;
  orderId: string | null;
  orderNumber: string | null;
  stage: string | null;
  stageLabel: string | null;
  /** Whose turn the thread is: Sales (waiting on me), Operation (or a Client issue open), or nobody. */
  waitingOn: 'SALES' | 'OPERATION' | null;
  waitingSince: string | null;
  itemId: string | null;
  deadlineAt: string | null;
  late: boolean;
  lateMinutes: number;
  readyToDeliver: boolean;
  clientIssue: boolean;
  holderId: string | null;
  holderName: string | null;
};

export type BoardMember = {
  /** null: the projects on profiles nobody holds now. */
  userId: string | null;
  name: string;
  onShift: boolean;
  profiles: { id: string; name: string }[];
  projects: number;
  waitingOnMe: number;
  readyToDeliver: number;
  clientIssues: number;
  late: number;
};

export type SalesBoard = {
  lead: boolean;
  teams: { teamId: string; name: string }[];
  counts: Record<BoardCardKey, number>;
  projects: BoardProject[];
  meetingsToday: DeskMeeting[];
  clientUpdatesDue: DeskTicket[];
  members: BoardMember[];
};

export const salesBoardKey = (teamId?: string | null) => [...SALES_DESK_KEY, 'board', teamId ?? 'all'] as const;
export const fetchSalesBoard = (teamId?: string | null) => api.request<SalesBoard>(`/work/sales-board${teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''}`);

/** The project cards: each is the number of project rows with its flag, so a card equals the rows it opens. */
export const PROJECT_CARD: Partial<Record<BoardCardKey, (p: BoardProject) => boolean>> = {
  waitingOnMe: (p) => p.waitingOn === 'SALES',
  waitingOnOps: (p) => p.waitingOn === 'OPERATION',
  readyToDeliver: (p) => p.readyToDeliver,
  clientIssues: (p) => p.clientIssue,
  late: (p) => p.late,
};

/** "Late by 3 d", "Late by 5 h", "Late by 20 min". */
export const lateText = (minutes: number): string => {
  if (minutes >= 48 * 60) return `Late by ${Math.floor(minutes / (24 * 60))} d`;
  if (minutes >= 60) return `Late by ${Math.floor(minutes / 60)} h`;
  return `Late by ${Math.max(1, minutes)} min`;
};
