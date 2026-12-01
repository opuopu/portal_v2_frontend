'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { SelectField } from './text-area';
import { can } from './entry-actions';
import type { Profile } from './entry-form';
import { UPDATE_TO, entryStatus, formatDateTime, updateToLabel, type Entry, type PageMeta } from '@/lib/update-sheet/types';

const EMPTY = {
  profileId: '', updateTo: '', clientName: '', orderNumber: '', tl: '', done: '',
  createdFrom: '', createdTo: '', sentFrom: '', sentTo: '',
};
type Filters = typeof EMPTY;
const LIMIT = 20;

const toQuery = (f: Filters, page: number) => {
  const q = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
  for (const [k, v] of Object.entries(f)) if (v.trim()) q.set(k, v.trim());
  return q.toString();
};

export function EntryList() {
  const access = useAccess();
  const [draft, setDraft] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);

  const profiles = useQuery({ queryKey: ['profiles'], queryFn: () => api.request<Profile[]>('/profiles') });
  const list = useQuery({
    queryKey: ['update-sheet', 'list', applied, page],
    queryFn: () => api.requestFull<Entry[], PageMeta>(`/update-sheet?${toQuery(applied, page)}`),
  });

  const set = (k: keyof Filters) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const filtered = JSON.stringify(applied) !== JSON.stringify(EMPTY);

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Update Sheet</h1>
        {can(access.data).create && (
          <Button asChild>
            <Link href="/more/update-sheet/new">Add entry</Link>
          </Button>
        )}
      </div>

      <form
        className="space-y-4 rounded-xl border border-line p-4"
        aria-label="Filters"
        onSubmit={(e) => {
          e.preventDefault();
          setApplied(draft);
          setPage(1);
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <SelectField id="f-profile" label="Profile" value={draft.profileId} onChange={set('profileId')}>
            <option value="">All profiles</option>
            {(profiles.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectField>
          <SelectField id="f-update" label="Update to" value={draft.updateTo} onChange={set('updateTo')}>
            <option value="">All</option>
            {UPDATE_TO.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </SelectField>
          <Field id="f-client" label="Client name" value={draft.clientName} onChange={set('clientName')} />
          <Field id="f-order" label="Order number" value={draft.orderNumber} onChange={set('orderNumber')} />
          <SelectField id="f-tl" label="TL check" value={draft.tl} onChange={set('tl')}>
            <option value="">All</option>
            <option value="tlChecked">Checked</option>
            <option value="notTlCheck">Not checked</option>
          </SelectField>
          <SelectField id="f-done" label="Status" value={draft.done} onChange={set('done')}>
            <option value="">All</option>
            <option value="done">Sent</option>
            <option value="notDone">Not sent</option>
            <option value="concern">Concern</option>
          </SelectField>
          <Field id="f-cf" type="date" label="Created from" value={draft.createdFrom} onChange={set('createdFrom')} />
          <Field id="f-ct" type="date" label="Created to" value={draft.createdTo} onChange={set('createdTo')} />
          <Field id="f-sf" type="date" label="Sent from" value={draft.sentFrom} onChange={set('sentFrom')} />
          <Field id="f-st" type="date" label="Sent to" value={draft.sentTo} onChange={set('sentTo')} />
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
                setDraft(EMPTY);
                setApplied(EMPTY);
                setPage(1);
              }}
            >
              Clear
            </Button>
          )}
        </div>
      </form>

      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.isError && <p role="alert" className="text-late-text">{list.error.message}</p>}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-muted-foreground">
          {filtered
            ? 'No entries match these filters. Clear them to see everything.'
            : 'No entries yet. Add the first one to start the sheet.'}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {rows.map((e) => (
            <li key={e.id}>
              <Link href={`/more/update-sheet/${e.id}`} className="block space-y-1 px-4 py-3 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="text-sm font-medium">
                    {e.clientName} <span className="tabular-nums text-[13px] font-normal text-muted-foreground">#{e.orderNumber}</span>
                  </span>
                  <time className="tabular-nums text-xs text-muted-foreground" dateTime={e.createdAt}>
                    {formatDateTime(e.createdAt)}
                  </time>
                </div>
                <p className="text-[13px] text-ink-2">
                  {e.profile.name} · {updateToLabel(e.updateTo)} · {e.createdBy?.fullName ?? 'Unknown'}
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {entryStatus(e)}
                  {e.tlCheckedAt ? ' · TL checked' : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {meta && meta.totalPage > 1 && (
        <nav aria-label="Pages" className="flex items-center justify-between">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Previous
          </Button>
          <span className="text-[13px] text-muted-foreground">
            Page {meta.page} of {meta.totalPage}
          </span>
          <Button variant="outline" size="sm" disabled={page >= meta.totalPage} onClick={() => setPage(page + 1)}>
            Next
          </Button>
        </nav>
      )}
    </section>
  );
}
