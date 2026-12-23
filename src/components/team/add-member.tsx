'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { errorText, useDesignations, refreshPeople } from '@/lib/org/org';
import { SelectField } from './select-field';

type Candidate = { id: string; employeeId: string; fullName: string };

/** Add member, pick a person, Add: three clicks. Position is Member unless the caller may appoint the Leader or Manager. */
export function AddMember({
  unitId,
  unitName,
  headLabel,
  defaultPosition = 'MEMBER',
  startOpen,
  onClose,
}: {
  /** ADR 0116: the role was already chosen in the Add member popup. */
  defaultPosition?: 'MEMBER' | 'HEAD';
  unitId: string;
  unitName: string;
  headLabel?: string;
  /** Opened from a button or menu elsewhere: show the form straight away and tell the opener when it closes. */
  startOpen?: boolean;
  onClose?: () => void;
}) {
  const [open, setOpenState] = useState(!!startOpen);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    if (!v) onClose?.();
  };
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Candidate | null>(null);
  const [designationId, setDesignationId] = useState('');
  const [position, setPosition] = useState<'MEMBER' | 'HEAD'>(defaultPosition);
  const queryClient = useQueryClient();
  const designations = useDesignations();
  const search = q.trim();

  const candidates = useQuery({
    queryKey: ['candidates', search],
    queryFn: () => api.request<Candidate[]>(`/memberships/candidates?q=${encodeURIComponent(search)}`),
    enabled: open && search.length >= 2 && !picked,
  });

  const add = useMutation({
    mutationFn: () =>
      api.request('/memberships', {
        method: 'POST',
        body: {
          userId: picked!.id,
          unitId,
          position,
          designationId: designationId || designations.data?.[0]?.id,
        },
      }),
    onSuccess: async () => {
      await refreshPeople(queryClient);
      setOpen(false);
      setPicked(null);
      setQ('');
      setPosition(defaultPosition);
    },
  });

  if (!open) {
    return (
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Add member
      </Button>
    );
  }

  return (
    <form
      className="space-y-3 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (picked) add.mutate();
      }}
    >
      <p className="text-sm font-medium">Add to {unitName}</p>
      {picked ? (
        <p className="text-sm">
          {picked.fullName} <span className="tabular-nums text-xs text-muted-foreground">{picked.employeeId}</span>{' '}
          <button type="button" className="text-sm underline" onClick={() => setPicked(null)}>
            Change
          </button>
        </p>
      ) : (
        <div className="space-y-1.5">
          <label htmlFor={`find-${unitId}`} className="text-sm font-medium">
            Name or employee ID
          </label>
          <Input placeholder="Search by name or ID" id={`find-${unitId}`} value={q} onChange={(e) => setQ(e.target.value)} autoFocus autoComplete="off" />
          {search.length >= 2 && candidates.isError && (
            <p role="alert" className="text-sm text-late-text">
              {errorText(candidates.error)}
            </p>
          )}
          {candidates.data && candidates.data.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No active person matches. Someone new to the portal is added as a new person.
            </p>
          )}
          <ul>
            {(candidates.data ?? []).map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="flex min-h-10 w-full items-center justify-between rounded-md px-2 text-left text-sm hover:bg-surface-2"
                  onClick={() => setPicked(c)}
                >
                  <span>{c.fullName}</span>
                  <span className="tabular-nums text-xs text-muted-foreground">{c.employeeId}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {picked && (
        <SelectField
          id={`designation-${unitId}`}
          label="Designation"
          value={designationId || designations.data?.[0]?.id || ''}
          onChange={(e) => setDesignationId(e.target.value)}
          options={(designations.data ?? []).map((d) => ({ value: d.id, label: d.name }))}
        />
      )}
      {picked && headLabel && (
        <SelectField
          id={`position-${unitId}`}
          label="Role"
          value={position}
          onChange={(e) => setPosition(e.target.value as 'MEMBER' | 'HEAD')}
          options={[
            { value: 'MEMBER', label: 'Member' },
            { value: 'HEAD', label: headLabel },
          ]}
        />
      )}
      {add.isError && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(add.error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="outline" disabled={!picked || add.isPending}>
          {add.isPending ? 'Adding…' : 'Add'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
