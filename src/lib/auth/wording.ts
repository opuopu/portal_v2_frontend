import type { Access } from '@/lib/auth/access';

// 2026-12-14 wording check: a Lead is never told to ask "your Lead" or that tickets go "to your Lead".
// Kept apart from access.ts so screens and their tests that replace access.ts still get these helpers.

/** The viewer leads a team (any side). */
export const isLeadViewer = (a: Access | undefined): boolean => a?.capabilities?.isTeamLead === true;
/** A Manager, Head or Super Admin (has a team dashboard but leads no single team). */
const isAboveLead = (a: Access | undefined): boolean => !isLeadViewer(a) && a?.capabilities?.canSeeDashboard === true;

// The last access payload, so plain helpers (error texts) can word a sentence for the viewer without a hook.
let viewer: Access | undefined;
export const rememberViewer = (a: Access | undefined): void => {
  viewer = a;
};

/** Who the viewer should ask: a member asks their Lead, a Lead asks their Manager, anyone above asks the Super Admin. */
export const askWho = (a: Access | undefined = viewer): string => (isLeadViewer(a) ? 'your Manager' : isAboveLead(a) ? 'the Super Admin' : 'your Lead');

/** "Ask your Lead." / "tell your Lead." reworded for a Lead or anyone above. */
export const forViewer = (text: string, a: Access | undefined = viewer): string =>
  isLeadViewer(a) || isAboveLead(a) ? text.replace(/\b(Ask|ask|tell|Tell) your Lead\b/g, (_m, verb: string) => `${verb} ${askWho(a)}`) : text;
