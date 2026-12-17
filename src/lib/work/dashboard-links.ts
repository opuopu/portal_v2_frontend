import type { ProjectsOnly, ProjectsTab } from './my-projects';

// T-380: a dashboard shows only the summary; every list is the same route with the list named in the address, so a
// figure opens it with its filter set, Back returns to the summary, and the old links keep working.

export const BACK_TO_DASHBOARD = 'Back to My dashboard';

export type DeskList = { team?: string | null; tab?: string | null; only?: string | null; person?: string | null; list?: ProjectsTab | null };

const withQuery = (path: string, o: Record<string, string | null | undefined>): string => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) sp.set(k, v);
  const q = sp.toString();
  return q ? `${path}?${q}` : path;
};

/** The Operation dashboard, or one of its lists. `only` narrows My projects (or Needs attention, with "unassigned"). */
export const deskHref = ({ team, tab, only, person, list }: DeskList = {}): string => withQuery('/ops-desk', { team, tab, only, person, list });

const ONLY: readonly string[] = ['late', 'atRisk', 'qc', 'ticket'] satisfies ProjectsOnly[];
export const asOnly = (v: string | null | undefined): ProjectsOnly | null => (v && ONLY.includes(v) ? (v as ProjectsOnly) : null);
export const asList = (v: string | null | undefined): ProjectsTab | null => (v === 'running' || v === 'maintenance' || v === 'delivered' ? v : null);

/** The Sales dashboard, or one of its lists (`box`), for one team or one member. */
export const salesHref = ({ team, box, member }: { team?: string | null; box?: string | null; member?: string | null } = {}): string => withQuery('/dashboard', { team, box, member });
