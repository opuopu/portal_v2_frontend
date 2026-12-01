// ADR 0048: Sales profile shapes and the words for the profile log.

export type TakenProfile = { id: string; name: string; teamName: string };

export type AddProfilesResult = {
  added: { id: string; name: string }[];
  alreadyAssigned: TakenProfile[];
  alreadyHere: { id: string; name: string }[];
  linkedProjects: number;
};

export type ProfileLogRow = {
  id: string;
  action: string;
  profileId: string;
  name: string | null;
  fromName: string | null;
  toName: string | null;
  teamName: string | null;
  fromTeamName: string | null;
  toTeamName: string | null;
  actorName: string | null;
  createdAt: string;
};

/** Splits pasted text the way the server does: commas and new lines only, never spaces. */
export const splitProfileNames = (text: string): string[] =>
  text
    .split(/[,\r\n]+/)
    .map((n) => n.trim())
    .filter(Boolean);

const count = (v: unknown): number => (Array.isArray(v) ? v.length : Number(v) || 0);

/** "Added 5 · Already in this team 2 · In another team 1", plus the linked projects when there are any. */
export const addSummary = (r: AddProfilesResult): string => {
  const parts = [`Added ${count(r.added)}`, `Already in this team ${count(r.alreadyHere)}`, `In another team ${count(r.alreadyAssigned)}`];
  if (r.linkedProjects > 0) parts.push(`${r.linkedProjects} project${r.linkedProjects === 1 ? '' : 's'} linked`);
  return parts.join(' · ');
};

/** What happened, in a few words: "renamed a → b", "moved Team A → Team B". */
export const logAction = (r: ProfileLogRow): string => {
  switch (r.action) {
    case 'PROFILE_ADD':
      return r.teamName ? `added to ${r.teamName}` : 'added';
    case 'PROFILE_REMOVE':
      return r.teamName ? `removed from ${r.teamName}` : 'removed from its team';
    case 'PROFILE_MOVE':
      return `moved ${r.fromTeamName ?? 'Unassigned'} → ${r.toTeamName ?? 'a team'}`;
    case 'PROFILE_RENAME':
      return `renamed ${r.fromName ?? ''} → ${r.toName ?? ''}`;
    case 'PROFILE_DELETE':
      return 'deleted';
    case 'CREATE':
      return 'created';
    default:
      return r.fromName && r.toName ? `renamed ${r.fromName} → ${r.toName}` : 'changed';
  }
};
