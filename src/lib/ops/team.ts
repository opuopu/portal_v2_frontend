import { ApiError } from '@/lib/api';
import { forViewer } from '@/lib/auth/wording';
import { TEXT } from '@/lib/shifts';

// T-305 (ADR 0060): the Lead's backup, Off today, ticket hours and a profile's default Ops team.
// All text is from docs/03-design/v4-ui-wording.md (3.12, 3.13, Settings, Friendly error messages).

export type Named = { id: string; name: string };
export type BackupItem = { id: string; teamId: string; lead: Named; backup: Named; awayFrom: string; awayTo: string; coversToday: boolean };
export type BackupList = { teamId: string; lead: Named | null; deputy: Named | null; routingToday: Named | null; backupToday: Named | null; items: BackupItem[]; line: string | null };
export type OffToday = { teamId: string; day: string; userIds: string[] };
export type BackupToday = { isBackup: boolean; teams: { teamId: string; teamName: string; leadName: string; awayTo: string }[] };

export type HoursStep = { step: 'REMINDER' | 'ESCALATION_1' | 'ESCALATION_2'; key: string; hours: number; to: string[] };
export type HoursTicket = { type: string; name: string; steps: HoursStep[] };
export type TicketHoursData = { tickets: HoursTicket[]; hours: Record<string, number> };

export const backupsKey = (teamId: string) => ['ops-team', teamId, 'backups'] as const;
export const offTodayKey = (teamId: string) => ['ops-team', teamId, 'off-today'] as const;
export const BACKUP_TODAY_KEY = ['ops-team', 'backup-today'] as const;
export const TICKET_HOURS_KEY = ['settings', 'ticket-hours'] as const;

export const OPS_TEXT = {
  backupLine: 'While you are away, new orders and QC go to your backup.',
  noDates: 'No away dates set. Your Deputy covers by default.',
  badDates: '"Away to" must be on or after "Away from".',
  pickPerson: 'Pick a person first.',
  pickDates: 'Pick the "Away from" and "Away to" dates.',
  offHint: 'Shows in the assign list. Turns off by itself tomorrow.',
  hoursLine: 'Changes apply to open tickets from the next minute.',
  badNumber: 'Use a whole number from 1 to 720.',
  saved: 'Saved.',
} as const;

// Sentences the server sends that are plain enough to show as they are.
const KNOWN: RegExp[] = [
  /^Only the Lead of this team can do this\.$/,
  /^This team has no Lead yet\.$/,
  /^Pick someone from this team\.$/,
  /^Pick someone other than the Lead\.$/,
  /^"Away to" must be on or after "Away from"\.$/,
  /^Away dates cannot end in the past\.$/,
  /^Pick today or a later day\.$/,
  /^These dates overlap another backup\. Remove it first\.$/,
  /^Each escalation must come after the step before it\.$/,
  /^Only Super Admin or a Manager can set the default Ops team\.$/,
  /^Pick an Operation team\.$/,
  /^You cannot do this\. Ask your Lead\.$/,
  /^You have view-only access\.$/,
];

/** The message for a refused save on these screens. Never technical text. */
export function opsTeamError(e: unknown): string {
  if (!(e instanceof ApiError)) return TEXT.noConnection;
  if (e.status === 429) return TEXT.tooMany;
  if (KNOWN.some((r) => r.test(e.message))) return forViewer(e.message);
  if (e.status === 403) return forViewer(TEXT.notAllowed);
  if (e.status === 404) return 'This is no longer here. Reload and try again.';
  return forViewer(TEXT.unexpected);
}

export const isForbidden = (e: unknown): boolean => e instanceof ApiError && e.status === 403;

/** Hours typed into a box: a whole number from 1 to 720, or null. */
export const parseHours = (text: string): number | null => {
  const t = text.trim();
  if (!/^\d{1,3}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 720 ? n : null;
};

/** "10 Dec 2026" from a YYYY-MM-DD day, without moving it across time zones. */
export const formatDay = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};
