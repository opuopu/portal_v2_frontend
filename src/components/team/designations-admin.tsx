'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Chip } from '@/components/ui/display';
import { EmptyCard } from '@/components/ui/feedback';
import { Field } from '@/components/auth/field';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { errorText, useDesignations, type Designation } from '@/lib/org/org';

function Row({ d, index, all, onError }: { d: Designation; index: number; all: Designation[]; onError: (m: string) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(d.name);
  const done = () => queryClient.invalidateQueries({ queryKey: ['designations'] });
  const patch = useMutation({
    mutationFn: (body: { name?: string; isActive?: boolean }) =>
      api.request(`/designations/${d.id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      onError('');
      return done();
    },
    onError: (e) => onError(errorText(e)),
  });
  const move = useMutation({
    mutationFn: (to: number) => {
      const ids = all.map((x) => x.id);
      ids.splice(index, 1);
      ids.splice(to, 0, d.id);
      return api.request('/designations/order', { method: 'PUT', body: { ids } });
    },
    onSuccess: () => {
      onError('');
      return done();
    },
    onError: (e) => onError(errorText(e)),
  });

  return (
    <li className="flex flex-wrap items-center gap-2 py-2.5">
      <label className="sr-only" htmlFor={`name-${d.id}`}>
        Name of {d.name}
      </label>
      <input placeholder="e.g. Team Lead"
        id={`name-${d.id}`}
        className="h-10 min-w-0 flex-1 rounded-md border border-transparent bg-background px-3 text-sm font-medium text-ink hover:border-input focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 max-sm:basis-full"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name.trim() && name.trim() !== d.name && patch.mutate({ name: name.trim() })}
      />
      <Chip tone={d.isActive ? 'done' : 'neutral'} className="max-sm:ml-3">{d.isActive ? 'Active' : 'Hidden'}</Chip>
      <Button size="sm" variant="outline" className="ml-auto w-16" aria-label={`${d.isActive ? 'Hide' : 'Show'} ${d.name}`} onClick={() => patch.mutate({ isActive: !d.isActive })}>
        {d.isActive ? 'Hide' : 'Show'}
      </Button>
      <Button size="sm" variant="ghost" className="w-9 px-0" aria-label={`Move ${d.name} up`} disabled={index === 0} onClick={() => move.mutate(index - 1)}>
        <ArrowUp aria-hidden className="h-4 w-4" />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="w-9 px-0"
        aria-label={`Move ${d.name} down`}
        disabled={index === all.length - 1}
        onClick={() => move.mutate(index + 1)}
      >
        <ArrowDown aria-hidden className="h-4 w-4" />
      </Button>
    </li>
  );
}

/** Super Admin only. Hiding a designation keeps it on the people who already have it. */
export function DesignationsAdmin() {
  const { data, isLoading, isError } = useDesignations(true);
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');
  const create = useMutation({
    mutationFn: () => api.request('/designations', { method: 'POST', body: { name: newName.trim() } }),
    onSuccess: () => {
      setNewName('');
      setError('');
      return queryClient.invalidateQueries({ queryKey: ['designations'] });
    },
    onError: (e) => setError(errorText(e)),
  });

  return (
    <div className="space-y-6">
      <form
        className="flex max-w-md items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (newName.trim()) create.mutate();
        }}
      >
        <div className="flex-1">
          <Field id="new-designation" label="New designation" value={newName} onChange={(e) => setNewName(e.target.value)} />
        </div>
        <Button type="submit" className="h-11" disabled={create.isPending || !newName.trim()}>
          Add
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-late-text">
          {error}
        </p>
      )}
      {isLoading && <p className="text-muted-foreground">Loading…</p>}
      {isError && <p className="text-late-text">Could not load designations. Reload the page to try again.</p>}
      {data && data.length === 0 && <EmptyCard text="No designations yet. Add the first one above." />}
      {data && data.length > 0 && (
        <>
        <p className="text-sm text-ink-2">Click a name to change it. A hidden designation stays on the people who already have it.</p>
        <ul className="max-w-3xl divide-y divide-line rounded-xl bg-paper px-2 shadow-card">
          {data.map((d, i) => (
            <Row key={d.id} d={d} index={i} all={data} onError={setError} />
          ))}
        </ul>
        </>
      )}
    </div>
  );
}
