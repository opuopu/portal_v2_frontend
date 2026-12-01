'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { errorText, useOrgTree, type OrgUnitNode } from '@/lib/org/org';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { Pager } from '@/components/pager';
import { SelectField } from '@/components/update-sheet/text-area';
import { REASONS, type Alias, type PageMeta, type SheetSource, type SyncIssue, type SyncStatus, type Unmapped } from '@/lib/sync/types';
import { statusDoneText, type SyncStatusNowResult } from '@/lib/work/kam-import';
import { AliasList, IssueRows, SourceList, StatusPanel, UnmappedList } from './sync-parts';

/** "FSD Team 4" with its service line, so two teams with the same name can be told apart. */
const teamOptions = (units: OrgUnitNode[]) =>
  units
    .filter((u) => u.type === 'TEAM' && u.isActive)
    .map((u) => ({ id: u.id, label: `${u.name} (${units.find((p) => p.id === u.parentId)?.name ?? ''})` }))
    .sort((a, b) => a.label.localeCompare(b.label));

function RegisterForm({ onDone, hasSheet }: { onDone: () => void; hasSheet: boolean }) {
  const [month, setMonth] = useState('');
  const [sheetLink, setSheetLink] = useState('');
  const [tabName, setTabName] = useState('');
  const [error, setError] = useState('');
  const register = useMutation({
    mutationFn: () => api.request('/sheet-sources', { method: 'POST', body: { month, tabName, ...(sheetLink.trim() ? { sheetLink: sheetLink.trim() } : {}) } }),
    onSuccess: () => {
      setMonth('');
      setSheetLink('');
      setTabName('');
      setError('');
      onDone();
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <form
      className="space-y-4 rounded-xl border border-line p-4"
      aria-label="Register a month"
      onSubmit={(e) => {
        e.preventDefault();
        register.mutate();
      }}
    >
      <p className="text-[13px] text-ink-2">
        Every month uses the same Google Sheet and only the tab changes. Registering a month makes its tab the one the portal reads, and the previous
        month stops being read.{' '}
        {hasSheet
          ? 'Leave the link empty to keep using the same sheet.'
          : "Paste the sheet link this first time, and share the sheet with the portal's Google service account as Viewer."}
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="src-month" type="month" label="Month" value={month} onChange={(e) => setMonth(e.target.value)} required />
        <Field
          id="src-link"
          label={hasSheet ? 'Google Sheet link (optional)' : 'Google Sheet link'}
          value={sheetLink}
          onChange={(e) => setSheetLink(e.target.value)}
          required={!hasSheet}
        />
        <Field id="src-tab" label="Tab name" value={tabName} onChange={(e) => setTabName(e.target.value)} required />
      </div>
      {error && (
        <p role="alert" className="text-late-text">
          {error}
        </p>
      )}
      <Button type="submit" disabled={register.isPending}>
        Register month
      </Button>
    </form>
  );
}

function MapAction({ text, teams }: { text: string; teams: { id: string; label: string }[] }) {
  const qc = useQueryClient();
  const [teamId, setTeamId] = useState('');
  const [error, setError] = useState('');
  const map = useMutation({
    mutationFn: () => api.request('/team-aliases', { method: 'POST', body: { text, teamId } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sync'] });
    },
    onError: (e) => setError(errorText(e)),
  });
  return (
    <div className="flex flex-wrap items-end gap-2">
      <SelectField id={`map-${text}`} label={`Team for ${text}`} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
        <option value="">Choose a team</option>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </SelectField>
      <Button size="sm" disabled={!teamId || map.isPending} onClick={() => map.mutate()}>
        Map
      </Button>
      {error && (
        <span role="alert" className="text-[13px] text-late-text">
          {error}
        </span>
      )}
    </div>
  );
}

export function SyncPage() {
  const qc = useQueryClient();
  const access = useAccess();
  const caps = access.data?.capabilities;
  const canRegister = !!caps?.canRegisterSheet;
  // ADR 0058: canSyncNow no longer drives anything; the status button comes from canSyncStatus.
  const canSyncStatus = !!caps?.canSyncStatus;
  const canMap = !!caps?.canMapTeamNames;
  const [reason, setReason] = useState('');
  const [page, setPage] = useState(1);
  const [aliasPage, setAliasPage] = useState(1);
  const [message, setMessage] = useState('');

  const allowed = canRegister || canSyncStatus || canMap;
  const refresh = () => void qc.invalidateQueries({ queryKey: ['sync'] });

  const status = useQuery({ queryKey: ['sync', 'status'], queryFn: () => api.request<SyncStatus>('/sync/status'), enabled: allowed });
  const sources = useQuery({
    queryKey: ['sync', 'sources'],
    queryFn: () => api.request<SheetSource[]>('/sheet-sources?limit=12'),
    enabled: canRegister,
  });
  const seesIssues = canRegister || canMap;
  const unmapped = useQuery({
    queryKey: ['sync', 'unmapped'],
    queryFn: () => api.request<Unmapped[]>('/sync-issues/unmapped-teams'),
    enabled: seesIssues,
  });
  const issues = useQuery({
    queryKey: ['sync', 'issues', reason, page],
    queryFn: () => api.requestFull<SyncIssue[], PageMeta>(`/sync-issues?page=${page}&limit=20${reason ? `&reason=${reason}` : ''}`),
    enabled: seesIssues,
  });
  const aliases = useQuery({
    queryKey: ['sync', 'aliases', aliasPage],
    queryFn: () => api.requestFull<Alias[], PageMeta>(`/team-aliases?page=${aliasPage}&limit=20`),
    enabled: canMap,
  });
  const tree = useOrgTree();
  const teams = teamOptions(tree.data?.units ?? []);

  // ADR 0058: the status-only sync, under the shared 5-minute limit. A 429 says when it can run again.
  const syncNow = useMutation({
    mutationFn: () => api.request<SyncStatusNowResult>('/sync/status-now', { method: 'POST', body: {} }),
    onSuccess: (d) => {
      setMessage(statusDoneText(d.changed));
      refresh();
    },
    onError: (e) => setMessage(errorText(e)),
  });
  const removeAlias = useMutation({
    mutationFn: (id: string) => api.request(`/team-aliases/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });

  if (access.isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!allowed) {
    return <p className="text-muted-foreground">You cannot open the sheet sync. Ask Super Admin or your Head if you need it.</p>;
  }

  return (
    <section className="space-y-8">
      <h1>Sheet sync</h1>

      <div className="space-y-3">
        <h2>Status</h2>
        <StatusPanel status={status.data} onSyncStatus={() => syncNow.mutate()} busy={syncNow.isPending} message={message} />
      </div>

      {canRegister && (
        <div className="space-y-3">
          <h2>Month</h2>
          <RegisterForm onDone={refresh} hasSheet={(sources.data ?? []).length > 0} />
          <SourceList sources={sources.data ?? []} />
        </div>
      )}

      {seesIssues && (
        <div className="space-y-3">
          <h2>Team names waiting</h2>
          <UnmappedList items={unmapped.data ?? []} renderAction={(text) => (canMap ? <MapAction text={text} teams={teams} /> : null)} />
        </div>
      )}

      {seesIssues && (
        <div className="space-y-3">
          <h2>Rows not imported</h2>
          <SelectField id="issue-reason" label="Reason" value={reason} onChange={(e) => { setReason(e.target.value); setPage(1); }}>
            <option value="">All reasons</option>
            {REASONS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </SelectField>
          <IssueRows issues={issues.data?.data ?? []} />
          <Pager meta={issues.data?.meta} onPage={setPage} />
        </div>
      )}

      {canMap && (
        <div className="space-y-3">
          <h2>Mapped team names</h2>
          <AliasList aliases={aliases.data?.data ?? []} onRemove={(id) => removeAlias.mutate(id)} busy={removeAlias.isPending} />
          <Pager meta={aliases.data?.meta} onPage={setAliasPage} />
        </div>
      )}
    </section>
  );
}
