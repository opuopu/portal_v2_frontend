'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { Pager } from '@/components/pager';
import type { Project, ProjectStatus, StatusCounts, SyncStatus, PageMeta } from '@/lib/projects/types';
import { ProjectRow, StaleBanner, StatusTabs } from './project-parts';

const LIMIT = 20;

export function ProjectList() {
  const [status, setStatus] = useState<ProjectStatus | ''>('');
  const [show, setShow] = useState<'all' | 'mine' | 'none'>('all');
  const mine = show === 'mine';
  // ADR 0048: projects with no sales team, for Super Admin, the Sales Head and Sales Managers to fix.
  const canSeeNoTeam = !!useAccess().data?.capabilities?.canSeeNoTeamProjects;
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const shared = new URLSearchParams({ mine: String(mine) });
  if (search) shared.set('search', search);
  if (show === 'none') shared.set('salesTeam', 'none');

  const sync = useQuery({ queryKey: ['sync-status'], queryFn: () => api.request<SyncStatus>('/sync/status'), refetchInterval: 60_000 });
  const counts = useQuery({
    queryKey: ['projects', 'counts', show, search],
    queryFn: () => api.request<StatusCounts>(`/projects/counts?${shared}`),
  });
  const list = useQuery({
    queryKey: ['projects', 'list', show, search, status, page],
    queryFn: () => {
      const q = new URLSearchParams(shared);
      q.set('page', String(page));
      q.set('limit', String(LIMIT));
      if (status) q.set('status', status);
      return api.requestFull<Project[], PageMeta>(`/projects?${q}`);
    },
  });

  const rows = list.data?.data ?? [];
  const filtered = !!status || show !== 'all' || !!search;
  const reset = () => setPage(1);

  return (
    <section className="space-y-6">
      <h1>Projects</h1>
      <StaleBanner status={sync.data} />

      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Show" className="flex gap-2">
          <Button variant={show === 'all' ? 'default' : 'outline'} size="sm" aria-pressed={show === 'all'} onClick={() => { setShow('all'); reset(); }}>
            All projects
          </Button>
          <Button variant={show === 'mine' ? 'default' : 'outline'} size="sm" aria-pressed={show === 'mine'} onClick={() => { setShow('mine'); reset(); }}>
            My projects
          </Button>
          {canSeeNoTeam && (
            <Button variant={show === 'none' ? 'default' : 'outline'} size="sm" aria-pressed={show === 'none'} onClick={() => { setShow('none'); reset(); }}>
              No team
            </Button>
          )}
        </div>
        <form
          className="flex items-end gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(draft.trim());
            reset();
          }}
        >
          <Field id="project-search" label="Search" placeholder="Order, profile or client" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <Button type="submit" variant="outline">
            Search
          </Button>
        </form>
      </div>

      <StatusTabs counts={counts.data} value={status} onChange={(v) => { setStatus(v); reset(); }} />

      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.isError && <p role="alert" className="text-late-text">{list.error.message}</p>}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-muted-foreground">
          {filtered
            ? 'No projects match. Clear the filters to see everything you can open.'
            : 'No projects yet. They appear here after the sheet syncs.'}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {rows.map((p) => (
            <ProjectRow key={p.id} project={p} />
          ))}
        </ul>
      )}
      <Pager meta={list.data?.meta} onPage={setPage} />
    </section>
  );
}
