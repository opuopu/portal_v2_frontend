'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { errorText, useOrgTree } from '@/lib/org/org';
import { SelectField } from '@/components/update-sheet/text-area';
import { deadlineLabel, formatMoney, isWebUrl, statusLabel, type Project, type SyncStatus } from '@/lib/projects/types';
import { AssigneeList, StaleBanner } from './project-parts';

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div>
    <dt className="text-[13px] text-muted-foreground">{label}</dt>
    <dd className="text-sm">{children}</dd>
  </div>
);

export function ProjectDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const [pick, setPick] = useState('');
  const [error, setError] = useState('');

  const project = useQuery({ queryKey: ['project', id], queryFn: () => api.request<Project>(`/projects/${id}`) });
  const sync = useQuery({ queryKey: ['sync-status'], queryFn: () => api.request<SyncStatus>('/sync/status') });
  const tree = useOrgTree();

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['project', id] });
    void qc.invalidateQueries({ queryKey: ['projects'] });
  };
  const assign = useMutation({
    mutationFn: (userId: string) => api.request(`/projects/${id}/assignees/${userId}`, { method: 'PUT' }),
    onSuccess: () => {
      setPick('');
      setError('');
      refresh();
    },
    onError: (e) => setError(errorText(e)),
  });
  const unassign = useMutation({
    mutationFn: (userId: string) => api.request(`/projects/${id}/assignees/${userId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setError('');
      refresh();
    },
    onError: (e) => setError(errorText(e)),
  });

  if (project.isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (project.isError || !project.data) {
    return (
      <p role="alert" className="text-late-text">
        This project was not found, or you cannot open it. <Link href="/projects" className="underline underline-offset-4">Back to projects</Link>
      </p>
    );
  }

  const p = project.data;
  const deadline = deadlineLabel(p.deadlineAt);
  // The buttons are hidden for people who cannot assign; the server checks every request anyway.
  const team = tree.data?.units.find((u) => u.id === p.team.id);
  const canAssign = !!team?.canManage;
  const assigned = new Set(p.assignees.map((a) => a.id));
  const candidates = (team?.members ?? []).filter((m) => !assigned.has(m.userId));

  return (
    <section className="space-y-6">
      <div>
        <Link href="/projects" className="text-[13px] underline underline-offset-4">
          Projects
        </Link>
        <h1 className="mt-2">
          {p.profileName}
        </h1>
      </div>

      <StaleBanner status={sync.data} />
      {p.notInSheetAt && (
        <p role="status" className="rounded-xl border border-line bg-due-bg px-4 py-3 text-[13px] text-due-text">
          This order is no longer in the sheet. It is kept here, but it will not change until it returns.
        </p>
      )}

      <dl className="grid gap-4 rounded-xl border border-line p-4 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label="Status">{statusLabel(p.status)}</Fact>
        <Fact label="Deadline">
          <span className={deadline.late ? 'text-late-text' : undefined}>{deadline.text}</span>
          {p.deadlineAt && <span className="block text-[13px] text-muted-foreground">{new Date(p.deadlineAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>}
        </Fact>
        <Fact label="Value">{formatMoney(p.valueCents)}</Fact>
        <Fact label="Client">{p.clientUserId}</Fact>
        <Fact label="Team">
          {p.team.name} <span className="text-muted-foreground">· {p.serviceLine.name}</span>
        </Fact>
        <Fact label="Sales person">{p.salesPerson?.name ?? 'Not in the portal'}</Fact>
        <Fact label="Category">{p.category ?? '—'}</Fact>
        <Fact label="Order date">{new Date(p.orderDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}</Fact>
        <Fact label="Links">
          <span className="flex flex-wrap gap-3">
            {p.orderLink && isWebUrl(p.orderLink) ? (
              <a href={p.orderLink} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                Order page
              </a>
            ) : null}
            {p.instructionUrl && isWebUrl(p.instructionUrl) ? (
              <a href={p.instructionUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                Instruction sheet
              </a>
            ) : p.instructionUrl ? (
              <span>{p.instructionUrl}</span>
            ) : null}
            {!p.orderLink && !p.instructionUrl && '—'}
          </span>
        </Fact>
      </dl>
      <p className="text-[13px] text-muted-foreground">The sheet owns these fields. Change them in the sheet, not here.</p>

      <div className="space-y-3">
        <h2>Issues</h2>
        <p className="text-sm">
          {p.openIssues === 0 ? 'No open issues.' : `${p.openIssues} open ${p.openIssues === 1 ? 'issue' : 'issues'}.`}{' '}
          <Link href={`/issues?projectId=${p.id}`} className="underline underline-offset-4">
            Open the Issues page
          </Link>
        </p>
      </div>

      <div className="space-y-3">
        <h2>Assigned</h2>
        <AssigneeList assignees={p.assignees} canAssign={canAssign} onRemove={(u) => unassign.mutate(u)} busy={unassign.isPending} />
        {canAssign && (
          <form
            className="flex flex-wrap items-end gap-2"
            aria-label="Assign a member"
            onSubmit={(e) => {
              e.preventDefault();
              if (pick) assign.mutate(pick);
            }}
          >
            <SelectField id="assign-pick" label="Assign a team member" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">{candidates.length === 0 ? 'Everyone in the team is assigned' : 'Choose a member'}</option>
              {candidates.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name} ({m.employeeId})
                </option>
              ))}
            </SelectField>
            <Button type="submit" disabled={!pick || assign.isPending}>
              Assign
            </Button>
          </form>
        )}
        {error && (
          <p role="alert" className="text-late-text">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
