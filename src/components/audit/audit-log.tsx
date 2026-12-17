'use client';

import { Fragment, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { ListFilter } from 'lucide-react';
import { EmptyCard } from '@/components/ui/feedback';
import { BACK_TO_MORE, PageHeader } from '@/components/ui/page';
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

// The server's action words that need a better sentence; any other reads as it is written.
const DID: Record<string, string> = { CREATE: 'Created', UPDATE: 'Updated', DELETE: 'Deleted', RESTORE: 'Restored', PURGE: 'Deleted for good', STATUS_CHANGE: 'Changed the status of', STAGE_CHANGE: 'Changed the stage of', RESET_PASSWORD: 'Reset the password of', LEAD_CHANGE: 'Changed the lead of' };
/** "Created designation", "Profile rename, profile". */
export function auditLine(action: string, entity: string): string {
  const did = DID[action.toUpperCase()];
  if (did) return `${did} ${pretty(entity)}`;
  const a = pretty(action);
  return `${a.charAt(0).toUpperCase()}${a.slice(1)}, ${pretty(entity)}`;
}

const isBox = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const asText = (v: unknown): string => (v === null || v === undefined || v === '' ? 'nothing' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const words = (key: string) => key.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

/** The server saves { before: {...}, after: {...} }; read it as one line per field. */
const byField = (c: Record<string, unknown>): Record<string, unknown> => {
  if (!isBox(c.before) && !isBox(c.after)) return c;
  const before = isBox(c.before) ? c.before : {};
  const after = isBox(c.after) ? c.after : {};
  const rest = Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'before' && k !== 'after'));
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  return { ...Object.fromEntries(keys.map((k) => [k, isBox(c.before) && isBox(c.after) ? { from: before[k], to: after[k] } : (before[k] ?? after[k])])), ...rest };
};

/** What changed, one field a line. A field with an old and a new value reads "old to new". */
function Changes({ changes }: { changes: unknown }) {
  if (!isBox(changes)) return <p className="text-sm break-words text-ink">{asText(changes)}</p>;
  return (
    <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[max-content_1fr]">
      {Object.entries(byField(changes)).map(([key, v]) => {
        const pair = isBox(v) ? ('from' in v && 'to' in v ? [v.from, v.to] : 'before' in v && 'after' in v ? [v.before, v.after] : null) : null;
        return (
          <Fragment key={key}>
            <dt className="text-ink-2">{words(key)}</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere] text-ink">{pair ? `${asText(pair[0])} to ${asText(pair[1])}` : asText(v)}</dd>
          </Fragment>
        );
      })}
    </dl>
  );
}

function AuditRowView({ row }: { row: AuditRow }) {
  const [open, setOpen] = useState(false);
  const what = auditLine(row.action, row.entity);
  return (
    <>
      <Tr>
        <Td data-last className="whitespace-nowrap text-ink-2">
          <time dateTime={row.createdAt}>{formatDateTime(row.createdAt)}</time>
        </Td>
        <Td data-full className="font-semibold">{row.actor?.fullName ?? 'The system'}</Td>
        <Td data-full className="max-md:pr-20">
          {what}
        </Td>
        <Td data-last className="tabular-nums text-xs text-ink-2" title={row.entityId}>
          {row.entityId.slice(0, 8)}
        </Td>
        <Td data-end className="text-right">
          <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-label={`Details of ${what}`} onClick={() => setOpen((v) => !v)}>
            {open ? 'Hide' : 'Details'}
          </Button>
        </Td>
      </Tr>
      {open && (
        <tr className="border-b border-line bg-surface last:border-b-0">
          <td colSpan={5} data-full className="space-y-2 px-3 py-3">
            {row.changes != null ? <Changes changes={row.changes} /> : <p className="text-sm text-ink-2">No field changes were saved for this entry.</p>}
            <p className="text-xs break-all text-ink-2">Record {row.entityId}</p>
          </td>
        </tr>
      )}
    </>
  );
}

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
        <p role="alert" className="text-sm text-late-text">
          {found.error.message}
        </p>
      )}
      {found.isSuccess && found.data.length === 0 && <p className="text-sm text-muted-foreground">Nobody matches. Check the spelling.</p>}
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
        <PageHeader back={BACK_TO_MORE} title="Audit log" />
        <p className="text-muted-foreground">The audit log is for Super Admins and Viewers. Ask a Super Admin if you need to see it.</p>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <PageHeader back={BACK_TO_MORE} title="Audit log" subtitle="Who changed what, and when." />
      <div className="relative flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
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
        <EmptyCard text={filtered ? 'No entries match these filters. Clear them to see everything.' : 'Nothing has been logged yet.'} />
      )}
      {rows.length > 0 && (
        <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
          <Table stack>
            <thead>
              <tr>
                <Th>When</Th>
                <Th>Who</Th>
                <Th>What</Th>
                <Th>Record</Th>
                <Th className="w-24">
                  <span className="sr-only">Details</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <AuditRowView key={r.id} row={r} />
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
