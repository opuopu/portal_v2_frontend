'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/controls';
import { EmptyCard } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { api } from '@/lib/api';
import { errorText } from '@/lib/org/org';

// ADR 0122: the Super Admin chooses which BDT members manage profiles. One switch each; it saves at once.

type Person = { id: string; name: string; employeeId: string; role: string; profileAccess: boolean };

export function ProfileAccessView({ onBack }: { onBack: () => void }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['profile-access'], queryFn: () => api.request<Person[]>('/profiles/access') });
  const save = useMutation({
    mutationFn: (v: { id: string; on: boolean }) => api.request(`/profiles/access/${v.id}`, { method: 'PUT', body: { on: v.on } }),
    onSuccess: (_d, v) => qc.setQueryData<Person[]>(['profile-access'], (old) => old?.map((p) => (p.id === v.id ? { ...p, profileAccess: v.on } : p))),
  });
  const people = list.data ?? [];

  return (
    <section className="space-y-5">
      <PageHeader
        title="Profile access"
        subtitle="BDT people who may add, edit and delete profiles and upload the CSV."
        actions={
          <Button type="button" variant="outline" onClick={onBack}>
            <ArrowLeft aria-hidden className="h-4 w-4" />
            Back to profiles
          </Button>
        }
      />
      {save.isError && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(save.error)}
        </p>
      )}
      {list.isPending && <p className="text-sm text-ink-2">Loading…</p>}
      {list.isError && <p className="text-late-text">{errorText(list.error)}</p>}
      {list.isSuccess && people.length === 0 && <EmptyCard icon={KeyRound} text="Nobody is in the BDT department yet." />}
      {people.length > 0 && (
        <ul aria-label="BDT people" className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper">
          {people.map((p) => {
            const busy = save.isPending && save.variables?.id === p.id;
            return (
              <li key={p.id} className="flex items-center justify-between gap-4 px-4 py-3">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink">{p.name}</span>
                  <span className="block text-xs text-ink-2">
                    {p.employeeId} · {p.role}
                  </span>
                </span>
                <label className="flex shrink-0 items-center gap-2 text-sm text-ink-2">
                  <span className={p.profileAccess ? 'text-done-text' : undefined}>{p.profileAccess ? 'Has access' : 'No access'}</span>
                  <Switch aria-label={`Profile access for ${p.name}`} checked={p.profileAccess} disabled={busy} onChange={(e) => save.mutate({ id: p.id, on: e.target.checked })} />
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
