'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { errorText, sideOfUnit, useOrgTree, type OrgUnitNode } from '@/lib/org/org';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { Pager } from '@/components/pager';
import { Select } from '@/components/ui/controls';
import { type Alias, type PageMeta, type SheetSource, type SyncStatus, type Unmapped } from '@/lib/sync/types';
import { KAM_TEXT, statusDoneText, type SyncStatusNowResult } from '@/lib/work/kam-import';
import { AliasList, SourceList, StatusPanel, UnmappedList } from './sync-parts';
import { FillDeliveredBy } from './fill-delivered-by';
import { BACK_TO_MORE, PageHeader } from '@/components/ui/page';

/** The Operation teams, the only ones Delivered By can name: "FSD Team 4" with its service line, so two teams with the same name can be told apart. */
export const teamOptions = (units: OrgUnitNode[]) =>
  units
    .filter((u) => u.type === 'TEAM' && u.isActive && sideOfUnit(units, u.id) === 'OPERATION')
    .map((u) => ({ id: u.id, label: `${u.name} (${units.find((p) => p.id === u.parentId)?.name ?? ''})` }))
    .sort((a, b) => a.label.localeCompare(b.label));

/** From two months back to a year ahead, as 2026-12. */
const monthChoices = (now = new Date()) =>
  Array.from({ length: 15 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 2 + i, 1);
    return { value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) };
  });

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
      className="space-y-4 rounded-xl bg-paper p-5 shadow-card"
      aria-label="Register a month"
      onSubmit={(e) => {
        e.preventDefault();
        register.mutate();
      }}
    >
      <p className="text-sm text-ink-2">
        Every month uses the same Google Sheet and only the tab changes. Registering a month makes its tab the one the portal reads, and the previous
        month stops being read.{' '}
        {hasSheet
          ? 'Leave the link empty to keep using the same sheet.'
          : "Paste the sheet link this first time, and share the sheet with the portal's Google service account as Viewer."}
      </p>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="src-month" className="text-sm font-medium">
            Month
          </label>
          <Select id="src-month" className="w-full" value={month} onChange={(e) => setMonth(e.target.value)} required>
            <option value="">Choose a month</option>
            {monthChoices().map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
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
      <Button type="submit" variant="outline" disabled={register.isPending}>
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
    <div className="flex items-center gap-2 py-2">
      <Select id={`map-${text}`} aria-label={`Team for ${text}`} className="w-56" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
        <option value="">Choose a team</option>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </Select>
      <Button variant="outline" disabled={!teamId || map.isPending} onClick={() => map.mutate()}>
        Map
      </Button>
      {error && (
        <span role="alert" className="text-sm text-late-text">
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
      {access.data?.systemRole !== 'SUPER_ADMIN' && <PageHeader back={BACK_TO_MORE} title="Sheet sync" subtitle="The KAM sheet of this month and its team names." />}

      <div className="space-y-3">
        <h2>Status</h2>
        <StatusPanel status={status.data} onSyncStatus={() => syncNow.mutate()} busy={syncNow.isPending} message={message} />
      </div>

      {canRegister && (
        <div className="space-y-3">
          <h2>Month</h2>
          <RegisterForm onDone={refresh} hasSheet={(sources.data ?? []).length > 0} />
          <SourceList sources={sources.data ?? []} />
          <FillDeliveredBy status={status.data} />
        </div>
      )}

      {seesIssues && (
        <div className="space-y-3">
          <h2>Team names not in the portal</h2>
          {unmapped.isError ? (
            <p role="alert" className="text-sm text-late-text">
              {errorText(unmapped.error)}
            </p>
          ) : unmapped.isPending || status.isPending ? (
            <p className="text-sm text-ink-2">Loading…</p>
          ) : !status.data?.lastSyncAt ? (
            <p className="text-sm text-ink-2">The sheet of this month has not been read yet. Choose {KAM_TEXT.statusButton} first.</p>
          ) : (
            <>
              {unmapped.data.length > 0 && (
                <p className="text-sm text-ink-2">
                  Orders of these teams come in without an Operation team. Add the team under Teams with the same name, or choose the team it belongs to here.
                </p>
              )}
              <UnmappedList items={unmapped.data} renderAction={(text) => (canMap ? <MapAction text={text} teams={teams} /> : null)} />
            </>
          )}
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
