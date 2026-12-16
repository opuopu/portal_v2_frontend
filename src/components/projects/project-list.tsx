'use client';

import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Search } from 'lucide-react';
import { dhakaTime } from '@/lib/work/kam-import';
import { ApiError, api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { X } from 'lucide-react';
import { useTeamDashboard } from '@/lib/work/dashboard';
import { TeamPicker } from '@/components/work/my-tickets-list';
import { SideFilters } from '@/components/work/side-filters';
import { useSideFilters } from '@/lib/work/side-filters';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page';
import { Pager } from '@/components/pager';
import { statusFilterOf, type Project, type StatusCounts, type StatusFilter, type SyncStatus, type PageMeta } from '@/lib/projects/types';
import { ProjectRow, ProjectTable, StaleBanner, StatusTabs, SyncNote } from './project-parts';

const LIMIT = 20;

// ADR 0088: "My projects" left this page; a person's own projects are the Projects tab of My Work.
type Show = 'all' | 'none';

// ADR 0098: what a dashboard number narrows the list to, shown as one chip.
type Narrow = { key: 'due' | 'waiting'; value: string; label: string };
const NARROW: Narrow[] = [
  { key: 'due', value: 'late', label: 'Late' },
  { key: 'due', value: 'soon', label: 'Due in 2 days' },
  { key: 'waiting', value: 'ops', label: 'Waiting on Operation' },
  { key: 'waiting', value: 'sales', label: 'Waiting on Sales' },
];

export function ProjectList({ team: teamParam, scope, status: statusParam, due, waiting }: { /** T-322: start filtered to this team (?team=). */ team?: string; /** T-322: "noteam" with a team = that Sales team's projects with no Operation team. */ scope?: string; /** T-322: start on this status (?status=); a team link with none starts on Open. */ status?: string; /** ADR 0098: ?due=late|soon, ?waiting=ops|sales. */ due?: string; waiting?: string } = {}) {
  const [team, setTeam] = useState<string | null>(teamParam || null);
  const [noOps, setNoOps] = useState(scope === 'noteam');
  const access = useAccess().data;
  // ADR 0098: Operation and Sales team filters for the Super Admin.
  const sf = useSideFilters();
  // The team's name comes from the dashboard answer the person just left; without it (or without a dashboard) the chip says "One team".
  // ADR 0094: a Manager, Lead or the Super Admin also picks a team from a menu (the teams of their dashboard).
  const myTeams = useTeamDashboard({ enabled: access?.capabilities?.canSeeDashboard === true }).data?.teams ?? [];
  const teamName = myTeams.find((t) => t.teamId === team)?.teamName ?? 'One team';
  // The dashboard boxes count open projects, so a team link starts on Open.
  const [status, setStatus] = useState<StatusFilter>(statusFilterOf(statusParam) ?? (teamParam ? 'open' : ''));
  const [show, setShow] = useState<Show>(scope === 'nosales' ? 'none' : 'all');
  const [narrow, setNarrow] = useState<Narrow | null>(() => NARROW.find((n) => (n.key === 'due' ? due : waiting) === n.value) ?? null);
  // ADR 0088: "Missing amount" moved here from My Work's WIP list.
  const [missing, setMissing] = useState(false);
  // ADR 0048: projects with no sales team, for Super Admin, the Sales Head and Sales Managers to fix.
  const canSeeNoTeam = !!access?.capabilities?.canSeeNoTeamProjects;
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const shared = new URLSearchParams();
  if (search) shared.set('search', search);
  if (show === 'none') shared.set('salesTeam', 'none');
  if (team) shared.set('teamId', team);
  // ?scope=noteam alone (an Operation manager's dashboard box): every project with no Operation team yet.
  if (noOps) shared.set('operationTeam', 'none');
  if (missing) shared.set('missingAmount', 'true');
  if (narrow) shared.set(narrow.key, narrow.value);
  sf.apply(shared);
  // A link with picked teams waits for the role, so the list does not load once without them.
  const known = sf.ready || sf.ops.length + sf.sales.length === 0;

  const sync = useQuery({ queryKey: ['sync-status'], queryFn: () => api.request<SyncStatus>('/sync/status'), refetchInterval: 60_000 });
  const counts = useQuery({
    queryKey: ['projects', 'counts', show, search, team, noOps, missing, narrow?.value, sf.key],
    queryFn: () => api.request<StatusCounts>(`/projects/counts?${shared}`),
    placeholderData: keepPreviousData,
    enabled: known,
  });
  const list = useQuery({
    queryKey: ['projects', 'list', show, search, status, page, team, noOps, missing, narrow?.value, sf.key],
    queryFn: () => {
      const q = new URLSearchParams(shared);
      q.set('page', String(page));
      q.set('limit', String(LIMIT));
      if (status) q.set('status', status);
      return api.requestFull<Project[], PageMeta>(`/projects?${q}`);
    },
    // The old rows stay, dimmed, while the next page or filter loads, so the table does not jump.
    placeholderData: keepPreviousData,
    enabled: known,
  });

  const rows = list.data?.data ?? [];
  const filtered = !!status || show !== 'all' || !!search || !!team || missing || !!narrow || sf.active;
  const reset = () => setPage(1);
  // E2E finding: an Operation manager fills every project with no Operation team from the KAM sheet in one press.
  const qc = useQueryClient();
  const fillAll = useMutation({
    mutationFn: () => api.request<{ message: string }>('/work/kam-fill-no-team', { method: 'POST', body: {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['projects'] }),
  });
  const clearAll = () => {
    setStatus('');
    setShow('all');
    setTeam(null);
    setNoOps(false);
    setMissing(false);
    setNarrow(null);
    sf.setOps([]);
    sf.setSales([]);
    setDraft('');
    setSearch('');
    reset();
  };

  const scopes: [Show, string][] = [
    ['all', 'All projects'],
    ...(canSeeNoTeam ? ([['none', 'No team']] as [Show, string][]) : []),
  ];

  return (
    <section className="space-y-4">
      <PageHeader title="Projects" subtitle={sf.on ? 'Every project from this month\'s KAM sheet.' : 'Every order from the KAM sheet that you can open.'} actions={<SyncNote status={sync.data} />} />
      <StaleBanner status={sync.data} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <form
          className="flex w-full items-center gap-2 sm:w-auto"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(draft.trim());
            reset();
          }}
        >
          <div className="relative w-full sm:w-[380px]">
            <label htmlFor="project-search" className="sr-only">
              Search
            </label>
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-icon" />
            <Input
              id="project-search"
              type="search"
              className="bg-paper pl-9"
              placeholder="Search by order, profile or client"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                // Emptying the box takes the search off straight away.
                if (e.target.value === '' && search) {
                  setSearch('');
                  reset();
                }
              }}
            />
          </div>
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>

        {sf.on && <SideFilters state={sf} onChange={reset} />}
        {!sf.on && myTeams.length > 1 && (
          <TeamPicker
            teams={myTeams.map((t) => ({ id: t.teamId, name: t.teamName }))}
            value={team}
            onChange={(id) => {
              setTeam(id);
              setNoOps(false);
              reset();
            }}
          />
        )}

        <Button
          type="button"
          variant={missing ? 'default' : 'outline'}
          size="sm"
          aria-pressed={missing}
          onClick={() => {
            setMissing((m) => !m);
            reset();
          }}
        >
          Missing amount
        </Button>

        {scopes.length > 1 && (<div role="group" aria-label="Show" className="flex items-center gap-0.5 rounded-lg bg-paper shadow-card p-0.5">
          {scopes.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={show === k}
              onClick={() => {
                setShow(k);
                reset();
              }}
              className={cn(
                'h-8 rounded-md px-3 text-[13px] font-medium whitespace-nowrap focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                show === k ? 'bg-brand-soft text-brand' : 'text-ink-2 hover:bg-surface-2 hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>)}
      </div>

      {narrow && (
        <div>
          <span className="inline-flex h-7 items-center gap-1 rounded-full bg-chip-warn-bg pr-1 pl-3 text-[13px] font-medium text-chip-warn-ink">
            {narrow.label}
            <button
              type="button"
              aria-label={`Remove ${narrow.label} filter`}
              onClick={() => {
                setNarrow(null);
                reset();
              }}
              className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-paper"
            >
              <X aria-hidden className="h-3 w-3" />
            </button>
          </span>
        </div>
      )}

      {(team || noOps) && (
        <div className="flex flex-wrap items-center gap-2" aria-label="Team filter">
          {team && (<span className="inline-flex h-7 items-center gap-1 rounded-full bg-brand-soft pr-1 pl-3 text-[13px] font-medium text-brand">
            {teamName}
            <button
              type="button"
              aria-label="Remove team filter"
              onClick={() => {
                setTeam(null);
                setNoOps(false);
                reset();
              }}
              className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-paper"
            >
              <X aria-hidden className="h-3 w-3" />
            </button>
          </span>)}
          {noOps && (
            <span className="inline-flex h-7 items-center gap-1 rounded-full bg-chip-warn-bg pr-1 pl-3 text-[13px] font-medium text-chip-warn-ink">
              No Operation team
              <button
                type="button"
                aria-label="Remove no Operation team filter"
                onClick={() => {
                  setNoOps(false);
                  reset();
                }}
                className="flex h-5 w-5 items-center justify-center rounded-full hover:bg-paper"
              >
                <X aria-hidden className="h-3 w-3" />
              </button>
            </span>
          )}
          {noOps && !team && (
            <Button type="button" size="sm" variant="outline" disabled={fillAll.isPending} onClick={() => fillAll.mutate()}>
              <RefreshCw aria-hidden className={cn('h-3.5 w-3.5', fillAll.isPending && 'animate-spin')} />
              {fillAll.isPending ? 'Syncing…' : 'Sync all from KAM'}
            </Button>
          )}
          {noOps && !team && (fillAll.data || fillAll.isError) && (
            <p role="status" className={cn('text-[13px]', fillAll.isError ? 'text-late-text' : 'text-ink-2')}>
              {fillAll.isError
                ? fillAll.error instanceof ApiError && fillAll.error.message
                  ? fillAll.error.message
                  : "Couldn't sync. Try again."
                : `${fillAll.data?.message ?? ''} · Synced ${dhakaTime(new Date(fillAll.submittedAt).toISOString())}`}
            </p>
          )}
        </div>
      )}

      <StatusTabs counts={counts.data} value={status} onChange={(v) => { setStatus(v); reset(); }} />

      {list.isLoading && <p className="rounded-xl bg-paper shadow-card px-4 py-10 text-center text-sm text-ink-2">Loading…</p>}
      {list.isError && <p role="alert" className="rounded-xl bg-paper shadow-card px-4 py-4 text-sm text-late-text">{list.error.message}</p>}
      {list.isSuccess && rows.length === 0 && (
        <div className="rounded-xl bg-paper shadow-card px-4 py-10 text-center">
          <p className="text-sm text-ink-2">
            {filtered
              ? 'No projects match. Clear the filters to see everything you can open.'
              : 'No projects yet. They appear here after the sheet syncs.'}
          </p>
          {filtered && (
            <Button variant="outline" size="sm" className="mt-3" onClick={clearAll}>
              Clear filters
            </Button>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <ProjectTable dim={list.isPlaceholderData}>
          {rows.map((p) => (
            <ProjectRow key={p.id} project={p} />
          ))}
        </ProjectTable>
      )}
      <Pager meta={list.data?.meta} onPage={setPage} />
    </section>
  );
}
