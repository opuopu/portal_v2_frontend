import { ApiError } from '@/lib/api';
import { forViewer } from '@/lib/auth/wording';
import type { ProjectHead } from '@/lib/work/v2';

// T-285 (ADR 0060 §3.2, §5.3): the search groups and the held-by line. All text is from docs/03-design/v4-ui-wording.md.

export type GroupKey = 'mine' | 'team' | 'closed' | 'kam';
export type Holder = { id: string; name: string };
/** A row of My projects, My team or Closed: the project head plus its tab; heldBy on rows of a Sales profile. */
export type SearchProjectRow = ProjectHead & { tab?: string; heldBy?: Holder | null };
/** A row of From KAM: one client and profile of the KAM mirror that is not a portal project yet. */
export type SearchKamRow = { projectKey: string; clientUserId: string; profileName: string; profileId: string | null; orderNumbers: string[]; rowCount: number };
export type SearchGroup =
  | { key: 'mine' | 'team' | 'closed'; label: string; rows: SearchProjectRow[]; nextCursor: string | null; hasMore: boolean }
  | { key: 'kam'; label: string; rows: SearchKamRow[]; nextCursor: string | null; hasMore: boolean };
export type SearchGroups = { q: string; groups: SearchGroup[] };

/** The held-by line of GET /work/projects/{id}; null when the project has no Sales profile with a team. */
export type Holding = {
  profileId: string;
  profileName: string;
  holder: Holder | null;
  youHold: boolean;
  canTakeOver: boolean;
  canTakeProfile: boolean;
};

export const GROUP_ORDER: GroupKey[] = ['mine', 'team', 'closed', 'kam'];
export const GROUP_LABEL: Record<GroupKey, string> = { mine: 'My projects', team: 'My team', closed: 'Closed', kam: 'From KAM' };

export const SEARCH_TEXT = {
  placeholder: 'Search by client, project, profile or order ID',
  showMore: 'Show more',
  nobodyHolding: 'Nobody holding',
  closedNote: 'A new message reopens it',
  createMaintenance: 'Create maintenance project',
  askSales: 'Ask Sales to add',
  asked: 'The Sales Lead has been asked to add it.',
  searchFailed: 'Search did not work. Try again in a moment.',
  tooMany: 'Too many tries. Wait a minute and try again.',
  noConnection: 'Could not save. Check your connection and try again.',
  unexpected: 'Something went wrong. Try again. If it keeps happening, tell your Lead.',
  notFound: 'Project not found. Check the link, or search for it.',
  /** T-334 / ADR 0071 §6: the server's 403 code when a Sales member does not hold the project's profile. */
  notHeldCode: 'PROFILE_NOT_HELD',
  notHeldFallback: 'This client is on a profile you do not hold. Find the profile in My shift to take it.',
  openMyShift: 'Open My shift',
  takeOver: 'Take over',
  takeProfile: 'Take profile',
  needClient: 'Enter the Client User ID',
  needProfile: 'Pick a profile',
} as const;

export const heldByMark = (h: Holder | null | undefined): string => (h ? `Held by ${h.name}` : SEARCH_TEXT.nobodyHolding);
export const nothingFoundText = (text: string, who: 'SALES' | 'OPS' | null): string =>
  who === 'SALES'
    ? `Nothing found for "${text}". If it is new work, add the order to the KAM sheet first, or create a maintenance project.`
    : who === 'OPS'
      ? `Nothing found for "${text}". Ask Sales to add it.`
      : `Nothing found for "${text}".`;

export const heldLineText = (h: Pick<Holding, 'profileName' | 'holder'>): string =>
  h.holder ? `${h.profileName} is held by ${h.holder.name}. Ops requests go to them.` : `Nobody holds ${h.profileName}. Ops requests go to the Sales Lead.`;
/** The pill in the chat header: its tooltip and accessible name. */
export const holderTipText = (h: Pick<Holding, 'profileName' | 'holder'>): string =>
  h.holder ? `Ops requests go to ${h.holder.name}` : `Nobody holds ${h.profileName}. Ops requests go to the Sales Lead.`;
export const takeOverTitle = (profile: string): string => `Take over ${profile}?`;
export const takeOverBody = (name: string): string => `${name} will be told. Their open tickets on this profile move to you.`;
export const nowHoldText = (profile: string): string => `You now hold ${profile}.`;

export const searchError = (e: unknown): string => (e instanceof ApiError && e.status === 429 ? SEARCH_TEXT.tooMany : SEARCH_TEXT.searchFailed);

/** Ask Sales to add: the server words its own 403, 404 and 409 for people; anything else gets a plain line. */
export const askSalesError = (e: unknown): string => {
  if (!(e instanceof ApiError) || e.status === 0) return SEARCH_TEXT.noConnection;
  if (e.status === 429) return SEARCH_TEXT.tooMany;
  if ([403, 404, 409].includes(e.status) && e.message) return forViewer(e.message);
  return forViewer(SEARCH_TEXT.unexpected);
};

export const groupsPath = (q: string, group?: GroupKey, cursor?: string | null): string => {
  const sp = new URLSearchParams({ q });
  if (group) sp.set('group', group);
  if (cursor) sp.set('cursor', cursor);
  return `/work/search/groups?${sp.toString()}`;
};
