'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Field } from '@/components/auth/field';
import { api as defaultApi, type ApiClient } from '@/lib/api';
import { TEXT } from '@/lib/shifts';
import {
  BACKUP_TODAY_KEY,
  OPS_TEXT,
  backupsKey,
  formatDay,
  isForbidden,
  offTodayKey,
  opsTeamError,
  type BackupItem,
  type BackupList,
  type BackupToday,
  type OffToday,
} from '@/lib/ops/team';

// T-305 (ADR 0060 §4): the Lead's backup and away dates, Off today, and the banner for the person standing in.
// Text is from docs/03-design/v4-ui-wording.md 3.12 and 3.13.

export type TeamPerson = { userId: string; name: string; position: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What is wrong with the form, or null. Days are YYYY-MM-DD, so plain text order is date order. */
export const backupProblem = (d: { backupUserId: string; awayFrom: string; awayTo: string }): string | null => {
  if (!d.backupUserId) return OPS_TEXT.pickPerson;
  if (!DAY.test(d.awayFrom) || !DAY.test(d.awayTo)) return OPS_TEXT.pickDates;
  if (d.awayTo < d.awayFrom) return OPS_TEXT.badDates;
  return null;
};

/** Backup: pick a team member and the away dates, see what is set, remove one. Hidden when the server refuses the list. */
export function LeadBackup({ teamId, members, client = defaultApi }: { teamId: string; members: TeamPerson[]; client?: ApiClient }) {
  const qc = useQueryClient();
  const key = backupsKey(teamId);
  const list = useQuery({ queryKey: key, queryFn: () => client.request<BackupList>(`/ops-teams/${teamId}/backups`), retry: false });
  const [draft, setDraft] = useState({ backupUserId: '', awayFrom: '', awayTo: '' });
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const done = () => {
    setProblem(null);
    setSaved(true);
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: BACKUP_TODAY_KEY });
  };
  const save = useMutation({
    mutationFn: (body: typeof draft) => client.request(`/ops-teams/${teamId}/backups`, { method: 'POST', body }),
    onSuccess: () => {
      setDraft({ backupUserId: '', awayFrom: '', awayTo: '' });
      done();
    },
    onError: (e) => setProblem(opsTeamError(e)),
  });
  const remove = useMutation({
    mutationFn: (b: BackupItem) => client.request(`/ops-teams/${teamId}/backups/${b.id}`, { method: 'DELETE' }),
    onSuccess: done,
    onError: (e) => setProblem(opsTeamError(e)),
  });

  if (list.isError && isForbidden(list.error)) return null;
  const set = (k: keyof typeof draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setDraft((d) => ({ ...d, [k]: e.target.value }));
    setProblem(null);
    setSaved(false);
  };
  const busy = save.isPending || remove.isPending;
  const items = list.data?.items ?? [];
  const leadId = list.data?.lead?.id;
  // The Lead cannot be their own backup.
  const people = members.filter((m) => m.userId !== leadId && (leadId || m.position !== 'HEAD'));
  const id = `backup-${teamId}`;

  return (
    <section className="space-y-3" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-base font-semibold">
        Backup
      </h3>
      {list.isError ? (
        <p role="alert" className="text-[13px] text-late-text">
          {TEXT.loadFailed}
        </p>
      ) : list.isLoading ? (
        <p className="text-[13px] text-ink-2">Loading…</p>
      ) : (
        <>
          {items.length === 0 ? (
            <p className="text-[13px] text-ink-2">{OPS_TEXT.noDates}</p>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
              {items.map((b) => (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm text-ink">
                      {b.backup.name}
                      {b.coversToday && <span className="text-ink-2"> · covering today</span>}
                    </p>
                    <p className="text-[13px] text-ink-2">
                      {formatDay(b.awayFrom)} to {formatDay(b.awayTo)}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="text-[13px] text-brand underline underline-offset-4 disabled:opacity-60"
                    disabled={busy}
                    aria-label={`Remove backup ${b.backup.name}`}
                    onClick={() => remove.mutate(b)}
                  >
                    Remove backup
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="max-w-md space-y-3"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              const p = backupProblem(draft);
              if (p) return setProblem(p);
              save.mutate(draft);
            }}
          >
            <div className="space-y-1.5">
              <label htmlFor={`${id}-person`} className="text-[13px] font-medium">
                Backup person
              </label>
              <Select id={`${id}-person`} value={draft.backupUserId} onChange={set('backupUserId')}>
                <option value="">Pick a person</option>
                {people.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field id={`${id}-from`} label="Away from" type="date" value={draft.awayFrom} onChange={set('awayFrom')} />
              <Field id={`${id}-to`} label="Away to" type="date" value={draft.awayTo} onChange={set('awayTo')} />
            </div>
            <p className="text-[13px] text-ink-2">{OPS_TEXT.backupLine}</p>
            {problem && (
              <p role="alert" className="text-[13px] text-late-text">
                {problem}
              </p>
            )}
            {saved && (
              <p role="status" className="text-[13px] text-ink-2">
                {OPS_TEXT.saved}
              </p>
            )}
            <Button type="submit" size="sm" disabled={busy}>
              Save
            </Button>
          </form>
        </>
      )}
    </section>
  );
}

/** Off today: one toggle per team member. Hidden when the server refuses the list. */
export function OffTodayList({ teamId, members, client = defaultApi }: { teamId: string; members: TeamPerson[]; client?: ApiClient }) {
  const qc = useQueryClient();
  const key = offTodayKey(teamId);
  const list = useQuery({ queryKey: key, queryFn: () => client.request<OffToday>(`/ops-teams/${teamId}/off-today`), retry: false });
  const [problem, setProblem] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: (v: { userId: string; off: boolean }) => client.request(`/ops-teams/${teamId}/off-today/${v.userId}`, { method: 'PUT', body: { off: v.off } }),
    onSuccess: (_d, v) => {
      setProblem(null);
      qc.setQueryData<OffToday>(key, (old) => (old ? { ...old, userIds: v.off ? [...new Set([...old.userIds, v.userId])] : old.userIds.filter((u) => u !== v.userId) } : old));
      // The assign list shows the same mark.
      void qc.invalidateQueries({ queryKey: ['ops', 'assign-list'] });
    },
    onError: (e) => setProblem(opsTeamError(e)),
  });

  const people = members.filter((m) => m.position !== 'HEAD');
  if (!list.isSuccess || people.length === 0) return null;
  const off = new Set(list.data?.userIds ?? []);
  const id = `off-${teamId}`;

  return (
    <section className="space-y-2" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`} className="text-base font-semibold">
        Off today
      </h3>
      <p className="text-[13px] text-ink-2">{OPS_TEXT.offHint}</p>
      <ul className="divide-y divide-line rounded-xl border border-line bg-paper">
        {people.map((m) => (
          <li key={m.userId} className="flex items-center justify-between gap-4 px-4 py-2.5">
            <span className="min-w-0 truncate text-sm text-ink">{m.name}</span>
            <label className="flex shrink-0 items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                aria-label={`Off today ${m.name}`}
                checked={off.has(m.userId)}
                disabled={toggle.isPending}
                onChange={(e) => toggle.mutate({ userId: m.userId, off: e.target.checked })}
              />
              Off today
            </label>
          </li>
        ))}
      </ul>
      {problem && (
        <p role="alert" className="text-[13px] text-late-text">
          {problem}
        </p>
      )}
    </section>
  );
}

/** A line under the header for the person who is the Lead's backup today. Nothing for everyone else. */
export function BackupBanner({ name, client = defaultApi }: { name?: string | null; client?: ApiClient }) {
  const today = useQuery({
    queryKey: BACKUP_TODAY_KEY,
    queryFn: () => client.request<BackupToday>('/ops-teams/backup/today'),
    retry: false,
    staleTime: 5 * 60_000,
    enabled: !!name,
  });
  const teams = today.data?.isBackup ? (today.data.teams ?? []) : [];
  if (!name || teams.length === 0) return null;
  return (
    <div role="status" className="border-b border-line bg-surface-2 px-5 py-2 text-[13px] text-ink md:px-8">
      {teams.map((t) => (
        <p key={t.teamId}>
          {name} is standing in for {t.leadName} today
        </p>
      ))}
    </div>
  );
}
