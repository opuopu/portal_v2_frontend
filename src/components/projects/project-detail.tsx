'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, MessagesSquare } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { PageHeader } from '@/components/ui/page';
import { errorText, useOrgTree } from '@/lib/org/org';
import { SelectField } from '@/components/update-sheet/text-area';
import { projectDeadline, formatMoney, isWebUrl, type Project, type SyncStatus } from '@/lib/projects/types';
import { AssigneeList, StaleBanner, StatusChip, SyncNote } from './project-parts';

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs text-ink-2">{label}</dt>
    <dd className="mt-0.5 text-sm break-words text-ink">{children}</dd>
  </div>
);

const Card = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="space-y-3 rounded-xl bg-paper shadow-card p-4">
    <h2 className="text-base text-ink">{title}</h2>
    {children}
  </div>
);

const openTab = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

export function ProjectDetail({ id }: { id: string }) {
  const qc = useQueryClient();
  const router = useRouter();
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

  if (project.isLoading) return <p className="text-sm text-ink-2">Loading…</p>;
  if (project.isError || !project.data) {
    return (
      <p role="alert" className="text-late-text">
        This project was not found, or you cannot open it. <Link href="/projects" className="underline underline-offset-4">Back to projects</Link>
      </p>
    );
  }

  const p = project.data;
  const deadline = projectDeadline(p);
  // The buttons are hidden for people who cannot assign; the server checks every request anyway.
  const team = tree.data?.units.find((u) => u.id === p.team.id);
  const canAssign = !!team?.canManage;
  const assigned = new Set(p.assignees.map((a) => a.id));
  const candidates = (team?.members ?? []).filter((m) => !assigned.has(m.userId));

  const orderUrl = p.orderLink && isWebUrl(p.orderLink) ? p.orderLink : null;
  const instructionUrl = p.instructionUrl && isWebUrl(p.instructionUrl) ? p.instructionUrl : null;
  // An instruction that is not a web address cannot be opened, so it stays in the facts as text.
  const instructionText = p.instructionUrl && !instructionUrl ? p.instructionUrl : null;
  const noInstruction = !p.instructionUrl;
  const menu: MenuItem[] = [
    ...(orderUrl ? [{ label: 'Open order page', onSelect: () => openTab(orderUrl) }] : []),
    ...(instructionUrl ? [{ label: 'Open instruction sheet', onSelect: () => openTab(instructionUrl) }] : []),
    { label: 'Open the Issues page', onSelect: () => router.push(`/issues?projectId=${p.id}`) },
  ];

  return (
    <section className="space-y-4">
      <div className="space-y-2">
        <Link href="/projects" className="inline-flex items-center gap-1 rounded-md text-sm text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-ring">
          <ArrowLeft aria-hidden className="h-4 w-4 text-icon" />
          Projects
        </Link>
        <PageHeader
          title={p.profileName}
          subtitle={`Order ${p.orderNumber} · ${p.clientUserId}`}
          actions={
            <>
              <span className="max-md:basis-full">
                <SyncNote status={sync.data} />
              </span>
              {/* T-323: the project's thread and tickets open in My Work, for Sales and Operation alike. */}
              <Button asChild size="sm">
                <Link href={`/my-work?project=${encodeURIComponent(p.id)}`}>
                  <MessagesSquare aria-hidden className="h-4 w-4" />
                  Open thread
                </Link>
              </Button>
              <RowMenu items={menu} label="More actions" />
            </>
          }
        />
      </div>

      <StaleBanner status={sync.data} />
      {p.notInSheetAt && (
        <p role="status" className="rounded-xl border border-line bg-due-bg px-4 py-3 text-sm text-due-text">
          This order is no longer in the sheet. It is kept here, but it will not change until it returns.
        </p>
      )}

      <div className="rounded-xl bg-paper shadow-card">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 p-4 lg:grid-cols-4">
          <Fact label="Status">
            <StatusChip status={p.status} />
          </Fact>
          <Fact label="Deadline">
            <span className={deadline.late ? 'font-medium text-late-text' : undefined}>{deadline.text}</span>
            {p.deadlineAt && <span className="block text-sm text-ink-2">{new Date(p.deadlineAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span>}
          </Fact>
          <Fact label="Value">
            <span className="tabular-nums">{formatMoney(p.valueCents)}</span>
          </Fact>
          <Fact label="Client">{p.clientUserId}</Fact>
          <Fact label="Team">
            {p.team.name} <span className="text-ink-2">· {p.serviceLine.name}</span>
          </Fact>
          <Fact label="Sales person">{p.salesPerson?.name ?? 'Not in the portal'}</Fact>
          <Fact label="Category">{p.category ?? '—'}</Fact>
          <Fact label="Order date">{new Date(p.orderDate).toLocaleDateString(undefined, { dateStyle: 'medium' })}</Fact>
          {instructionText && <Fact label="Instruction sheet">{instructionText}</Fact>}
          {noInstruction && (
            <Fact label="Instruction sheet">
              <span className="text-ink-2">Not found yet</span>
            </Fact>
          )}
        </dl>
        <p className="border-t border-line px-4 py-2.5 text-xs text-ink-2">The sheet owns these fields. Change them in the sheet, not here.</p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Assigned">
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
            <p role="alert" className="text-sm text-late-text">
              {error}
            </p>
          )}
        </Card>

        <Card title="Issues">
          <p className="text-sm text-ink">
            {p.openIssues === 0 ? 'No open issues.' : `${p.openIssues} open ${p.openIssues === 1 ? 'issue' : 'issues'}.`}{' '}
            <Link href={`/issues?projectId=${p.id}`} className="text-brand underline underline-offset-4">
              Open the Issues page
            </Link>
          </p>
        </Card>
      </div>
    </section>
  );
}
