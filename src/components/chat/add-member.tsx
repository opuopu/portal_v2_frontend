'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Search, X } from 'lucide-react';
import { api } from '@/lib/api';
import type { Conversation } from '@/lib/chat/types';
import { cn } from '@/lib/utils';
import { Avatar } from './avatar';

export const GROUP_CAP = 30;

/** What GET /conversations/:id/addable returns per person: designation name and whether they share a team with the caller. */
type Person = { id: string; fullName: string; employeeId: string; avatarKey?: string | null; designation?: string | null; sharesTeam?: boolean };

function Row({ p, checked, disabled, already, onToggle }: { p: Pick<Person, 'fullName' | 'employeeId' | 'designation' | 'avatarKey'>; checked: boolean; disabled: boolean; already: boolean; onToggle: () => void }) {
  return (
    <li>
      <label className={cn('flex cursor-pointer items-center gap-4 px-6 py-2 hover:bg-surface', (disabled || already) && 'cursor-default hover:bg-transparent')}>
        <input type="checkbox" className="h-[18px] w-[18px] shrink-0 accent-brand" checked={checked || already} disabled={disabled || already} onChange={onToggle} aria-label={p.fullName} />
        <Avatar name={p.fullName} photoKey={p.avatarKey} className="h-[49px] w-[49px] bg-accent-soft text-base" />
        <span className={cn('min-w-0 flex-1', already && 'opacity-50')}>
          <span className="block truncate text-base">{p.fullName}</span>
          <span className="block truncate text-[14px] text-muted-foreground">{already ? 'Already added' : (p.designation ?? p.employeeId)}</span>
        </span>
      </label>
    </li>
  );
}

/** WhatsApp's "Add member" screen: search, picked chips, "Your team" and "Everyone" lists, a round green tick to add. */
export function AddMemberPanel({ c, onClose, onAdded }: { c: Conversation; onClose: () => void; onAdded: () => void }) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Person[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);
  const found = useQuery({
    queryKey: ['chat', 'addable', c.id, q.trim(), c.members.length],
    queryFn: () => api.request<Person[]>(`/conversations/${c.id}/addable?q=${encodeURIComponent(q.trim())}`),
  });
  // The existing add call takes several people at once, so one tick adds everyone picked.
  const add = useMutation({
    mutationFn: () => api.request(`/conversations/${c.id}/members`, { method: 'POST', body: { userIds: picked.map((p) => p.id) } }),
    onSuccess: () => {
      onAdded();
      onClose();
    },
    onError: (e: Error) => setError(e.message),
  });

  const room = GROUP_CAP - c.members.length;
  const full = picked.length >= room;
  const term = q.trim().toLowerCase();
  const people = found.data ?? [];
  const isPicked = (id: string) => picked.some((x) => x.id === id);
  const toggle = (p: Person) => setPicked((l) => (isPicked(p.id) ? l.filter((x) => x.id !== p.id) : l.length >= room ? l : [...l, p]));
  const team = people.filter((p) => p.sharesTeam);
  const already = c.members.filter((m) => !term || m.fullName.toLowerCase().includes(term) || m.employeeId.toLowerCase().includes(term));

  return (
    <div className="animate-in fade-in fixed inset-0 z-40 flex items-center justify-center bg-ink/40 p-0 duration-150 md:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Add member" className="relative flex h-full w-full flex-col overflow-hidden bg-background md:h-[min(90vh,720px)] md:max-w-[480px] md:rounded-2xl">
        <div className="flex h-[59px] shrink-0 items-center gap-6 px-5">
          <button type="button" aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={onClose}>
            <X aria-hidden className="h-5 w-5" />
          </button>
          <h2 className="text-base font-medium">Add member</h2>
        </div>
        <div className="shrink-0 px-6 pb-3">
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-ink-2" />
            <input type="search" autoFocus aria-label="Search name or employee ID" placeholder="Search name or employee ID" value={q} onChange={(e) => setQ(e.target.value)} className="h-10 w-full rounded-full bg-surface pr-4 pl-11 text-sm focus-visible:outline-2 focus-visible:outline-ring" />
          </div>
          {picked.length > 0 && (
            <ul aria-label="Picked people" className="mt-3 flex flex-wrap gap-2">
              {picked.map((p) => (
                <li key={p.id} className="flex items-center gap-1 rounded-full bg-surface py-1 pr-1 pl-3 text-sm">
                  {p.fullName}
                  <button type="button" aria-label={`Remove ${p.fullName}`} className="flex h-5 w-5 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => toggle(p)}>
                    <X aria-hidden className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {full && <p role="status" className="mt-2 text-sm text-muted-foreground">{`A group holds up to ${GROUP_CAP} people.`}</p>}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto border-t border-line pb-24">
          {found.isLoading && <p className="px-6 py-4 text-sm text-muted-foreground">Loading…</p>}
          {team.length > 0 && (
            <section aria-label="Your team">
              <h3 className="px-6 pt-4 pb-2 text-[14px] text-muted-foreground">Your team</h3>
              <ul>
                {team.map((p) => (
                  <Row key={p.id} p={p} checked={isPicked(p.id)} already={false} disabled={full && !isPicked(p.id)} onToggle={() => toggle(p)} />
                ))}
              </ul>
            </section>
          )}
          <section aria-label="Everyone">
            <h3 className="px-6 pt-4 pb-2 text-[14px] text-muted-foreground">Everyone</h3>
            <ul>
              {people.map((p) => (
                <Row key={p.id} p={p} checked={isPicked(p.id)} already={false} disabled={full && !isPicked(p.id)} onToggle={() => toggle(p)} />
              ))}
              {already.map((m) => (
                <Row key={m.userId} p={m} checked already disabled onToggle={() => undefined} />
              ))}
            </ul>
            {found.data && people.length === 0 && <p className="px-6 py-2 text-sm text-ink-2">No one to add</p>}
          </section>
        </div>
        {error && <p role="alert" className="absolute right-24 bottom-7 left-6 text-sm text-destructive">{error}</p>}
        {picked.length > 0 && (
          <button type="button" aria-label={`Add ${picked.length} ${picked.length === 1 ? 'person' : 'people'}`} disabled={add.isPending} className="absolute right-6 bottom-6 flex h-14 w-14 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60" onClick={() => (setError(null), add.mutate())}>
            <Check aria-hidden className="h-6 w-6" />
          </button>
        )}
      </div>
    </div>
  );
}
