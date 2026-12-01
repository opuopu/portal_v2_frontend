'use client';

import { useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { ListFilter } from 'lucide-react';
import { Chip } from '@/components/ui/display';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { SelectField } from '@/components/update-sheet/text-area';
import { AUDIT_ENTITIES, formatDateTime, type AuditRow } from '@/lib/ops/types';

type Found = { id: string; name: string; employeeId: string };
type Filters = { entity: string; actorId: string; actorLabel: string };
const NONE: Filters = { entity: '', actorId: '', actorLabel: '' };
const LIMIT = 50;

const pretty = (v: string) => v.replace(/_/g, ' ').toLowerCase();

function ActorPicker({ actorId, onPick }: { actorId: string; onPick: (id: string, label: string) => void }) {
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const found = useQuery({
    queryKey: ['audit', 'actor-search', term],
    enabled: term.length > 0,
    queryFn: () => api.request<Found[]>(`/users?q=${encodeURIComponent(term)}&limit=10`),
  });
  return (
    <div className="space-y-1.5">
      <div className="flex items-end gap-2">
        <Field id="audit-actor" label="Done by (name or employee ID)" value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="button" variant="outline" onClick={() => setTerm(text.trim())}>
          Find
        </Button>
      </div>
      {found.isError && (
        <p role="alert" className="text-[13px] text-late-text">
          {found.error.message}
        </p>
      )}
      {found.isSuccess && found.data.length === 0 && <p className="text-[13px] text-muted-foreground">Nobody matches. Check the spelling.</p>}
      {found.isSuccess && found.data.length > 0 && (
        <SelectField id="audit-actor-pick" label="Choose the person" value={actorId} onChange={(e) => onPick(e.target.value, found.data.find((u) => u.id === e.target.value)?.name ?? '')}>
          <option value="">Anyone</option>
          {found.data.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} ({u.employeeId})
            </option>
          ))}
        </SelectField>
      )}
    </div>
  );
}

export function AuditLog() {
  const access = useAccess();
  const [draft, setDraft] = useState<Filters>(NONE);
  const [applied, setApplied] = useState<Filters>(NONE);
  const allowed = access.data?.capabilities?.canReadAuditLog;

  const list = useInfiniteQuery({
    queryKey: ['audit', applied],
    enabled: !!allowed,
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: String(LIMIT) });
      if (applied.entity) q.set('entity', applied.entity);
      if (applied.actorId) q.set('actorId', applied.actorId);
      if (pageParam) q.set('cursor', pageParam);
      return api.requestFull<AuditRow[], { nextCursor: string | null }>(`/audit-logs?${q}`);
    },
    getNextPageParam: (last) => last.meta?.nextCursor ?? undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.data) ?? [];
  const [open, setOpen] = useState(false);
  const filtered = applied.entity !== '' || applied.actorId !== '';

  if (access.isSuccess && !allowed) {
    return (
      <section className="space-y-4">
        <h1>Audit log</h1>
        <p className="text-muted-foreground">The audit log is for Super Admins and Viewers. Ask a Super Admin if you need to see it.</p>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <h1>Audit log</h1>
      <div className="relative flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <ListFilter aria-hidden className="h-4 w-4" /> Filter
        </Button>
        {applied.entity && (
          <Chip
            onRemove={() => {
              setApplied((a) => ({ ...a, entity: '' }));
              setDraft((d) => ({ ...d, entity: '' }));
            }}
          >
            What: {pretty(applied.entity)}
          </Chip>
        )}
        {applied.actorId && (
          <Chip
            onRemove={() => {
              setApplied((a) => ({ ...a, actorId: '', actorLabel: '' }));
              setDraft((d) => ({ ...d, actorId: '', actorLabel: '' }));
            }}
          >
            By: {applied.actorLabel || 'one person'}
          </Chip>
        )}
      {open && (
      <form
        className="absolute top-full left-0 z-20 mt-2 w-full max-w-xl space-y-4 rounded-xl border border-line bg-paper p-4 shadow-md"
        aria-label="Filters"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(draft);
          setOpen(false);
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField id="audit-entity" label="What changed" value={draft.entity} onChange={(e) => setDraft((d) => ({ ...d, entity: e.target.value }))}>
            <option value="">Everything</option>
            {AUDIT_ENTITIES.map((k) => (
              <option key={k} value={k}>
                {pretty(k)}
              </option>
            ))}
          </SelectField>
          <ActorPicker actorId={draft.actorId} onPick={(id, label) => setDraft((d) => ({ ...d, actorId: id, actorLabel: label }))} />
        </div>
        <div className="flex gap-2">
          <Button type="submit" variant="outline">
            Apply filters
          </Button>
          {filtered && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setDraft(NONE);
                setApplied(NONE);
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </form>
      )}
      </div>

      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.isError && (
        <p role="alert" className="text-late-text">
          {list.error.message}
        </p>
      )}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-muted-foreground">{filtered ? 'No entries match these filters. Clear them to see everything.' : 'Nothing has been logged yet.'}</p>
      )}
      {rows.length > 0 && (
        <div className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-paper">
          <Table>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>Who</Th>
                <Th>What</Th>
                <Th>Record</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.id} className="h-auto min-h-11 align-top">
                  <Td className="py-2.5 whitespace-nowrap">
                    <time className="tabular-nums text-xs text-ink-2" dateTime={r.createdAt}>
                      {formatDateTime(r.createdAt)}
                    </time>
                  </Td>
                  <Td className="py-2.5 font-medium">{r.actor?.fullName ?? 'The system'}</Td>
                  <Td className="py-2.5">
                    {pretty(r.action)} · {pretty(r.entity)}
                    {r.changes != null && (
                      <details className="text-[13px]">
                        <summary className="cursor-pointer text-ink-2">Details</summary>
                        <pre className="mt-1 overflow-x-auto whitespace-pre-wrap tabular-nums text-xs">{JSON.stringify(r.changes, null, 2)}</pre>
                      </details>
                    )}
                  </Td>
                  <Td className="py-2.5 tabular-nums text-xs break-all text-ink-3">{r.entityId}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      {list.hasNextPage && (
        <Button type="button" variant="outline" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
          {list.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </Button>
      )}
    </section>
  );
}
