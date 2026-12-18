'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { api } from '@/lib/api';
import { BACKUP_TODAY_KEY, backupsKey, formatDay, type BackupList } from '@/lib/ops/team';
import type { MemberRow } from '@/lib/flow/types';
import { Box } from '../parts';
import { errText } from './shared';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** "When I am away": the backup rows now and planned, Remove on each, and one small form. A row is only ever removed by Remove. */
export function AwayBox({ teamId, members }: { teamId: string; members: MemberRow[] }) {
  const qc = useQueryClient();
  const key = backupsKey(teamId);
  const list = useQuery({ queryKey: key, queryFn: () => api.request<BackupList>(`/ops-teams/${teamId}/backups`), retry: false });
  const [draft, setDraft] = useState({ backupUserId: '', awayFrom: '', awayTo: '' });
  const [error, setError] = useState<string | null>(null);
  const reload = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: BACKUP_TODAY_KEY });
  };
  const save = useMutation({
    mutationFn: (body: typeof draft) => api.request(`/ops-teams/${teamId}/backups`, { method: 'POST', body }),
    onSuccess: () => {
      setDraft({ backupUserId: '', awayFrom: '', awayTo: '' });
      reload();
    },
    onError: (e) => setError(errText(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.request(`/ops-teams/${teamId}/backups/${id}`, { method: 'DELETE' }),
    onSuccess: reload,
    onError: (e) => setError(errText(e)),
  });
  const people = members.filter((m) => !m.isLead);
  const set = (k: keyof typeof draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setError(null);
    setDraft((d) => ({ ...d, [k]: e.target.value }));
  };
  const submit = () => {
    if (!draft.backupUserId) return setError('Pick a person first.');
    if (!DAY.test(draft.awayFrom) || !DAY.test(draft.awayTo)) return setError('Pick the From and To dates.');
    if (draft.awayTo < draft.awayFrom) return setError('"To" must be on or after "From".');
    setError(null);
    save.mutate(draft);
  };
  const id = `away-${teamId}`;
  const items = list.data?.items ?? [];
  return (
    <Box title="When I am away">
      {list.isError ? (
        <p role="alert" className="text-sm text-late">
          Could not load this. Reload the page to try again.
        </p>
      ) : list.isPending ? (
        <p className="text-sm text-ink-2">Loading…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-2">No dates set.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                {b.backup.name}
                {b.coversToday && <span className="text-ink-2"> · covering today</span>}
                <small className="f-small">
                  {formatDay(b.awayFrom)} to {formatDay(b.awayTo)}
                </small>
              </span>
              <button type="button" className="f-link" disabled={remove.isPending} aria-label={`Remove ${b.backup.name}`} onClick={() => remove.mutate(b.id)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3 grid gap-3 sm:grid-cols-4 sm:items-end">
        <div>
          <label htmlFor={`${id}-who`} className="f-small">
            Who
          </label>
          <Select id={`${id}-who`} value={draft.backupUserId} onChange={set('backupUserId')}>
            <option value="">Pick a person</option>
            {people.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor={`${id}-from`} className="f-small">
            From
          </label>
          <input id={`${id}-from`} type="date" value={draft.awayFrom} onChange={set('awayFrom')} className="h-10 w-full rounded-lg border border-line bg-card px-3" />
        </div>
        <div>
          <label htmlFor={`${id}-to`} className="f-small">
            To
          </label>
          <input id={`${id}-to`} type="date" value={draft.awayTo} onChange={set('awayTo')} className="h-10 w-full rounded-lg border border-line bg-card px-3" />
        </div>
        <Button type="button" disabled={save.isPending} onClick={submit}>
          Save
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-late">
          {error}
        </p>
      )}
    </Box>
  );
}
