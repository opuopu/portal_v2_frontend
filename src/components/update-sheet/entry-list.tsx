'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ListFilter, Plus, Send } from 'lucide-react';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/auth/field';
import { Pager } from '@/components/pager';
import { SearchInput } from '@/components/ui/controls';
import { Chip, type ChipTone } from '@/components/ui/display';
import { EmptyCard } from '@/components/ui/feedback';
import { BACK_TO_MORE, PageHeader } from '@/components/ui/page';
import { FilterPick } from '@/components/ui/pick-pill';
import { Table, Td, Th, Tr } from '@/components/ui/table';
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

const STATUS_TONE: Record<ReturnType<typeof entryStatus>, ChipTone> = { Sent: 'done', Concern: 'warn', 'Not sent': 'neutral' };
const StatusChip = ({ e }: { e: Entry }) => <Chip tone={STATUS_TONE[entryStatus(e)]}>{entryStatus(e)}</Chip>;
const CheckChip = ({ e }: { e: Entry }) => <Chip tone={e.tlCheckedAt ? 'done' : 'neutral'}>{e.tlCheckedAt ? 'TL checked' : 'Not checked'}</Chip>;

export function EntryList() {
  const access = useAccess();
  // What is typed; it applies itself a moment after the last key. The lists and dates apply at once.
  const [text, setText] = useState({ clientName: '', orderNumber: '' });
  const [applied, setApplied] = useState<Filters>(EMPTY);
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);

  useEffect(() => {
    const clientName = text.clientName.trim();
    const orderNumber = text.orderNumber.trim();
    if (clientName === applied.clientName && orderNumber === applied.orderNumber) return;
    const t = setTimeout(() => {
      setApplied((f) => ({ ...f, clientName, orderNumber }));
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text, applied]);

  const profiles = useQuery({ queryKey: ['profiles'], queryFn: () => api.request<Profile[]>('/profiles') });
  const list = useQuery({
    queryKey: ['update-sheet', 'list', applied, page],
    queryFn: () => api.requestFull<Entry[], PageMeta>(`/update-sheet?${toQuery(applied, page)}`),
  });

  const pick = (k: keyof Filters) => (v: string) => {
    setApplied((f) => ({ ...f, [k]: v }));
    setPage(1);
  };
  const rows = list.data?.data ?? [];
  const filtered = JSON.stringify(applied) !== JSON.stringify(EMPTY);
  const dates = [applied.createdFrom, applied.createdTo, applied.sentFrom, applied.sentTo].filter(Boolean).length;

  return (
    <section className="space-y-5">
      <PageHeader
        back={BACK_TO_MORE}
        title="Update Sheet"
        subtitle="Daily updates to clients and sellers."
        actions={
          can(access.data).create && (
            <Button asChild>
              <Link href="/more/update-sheet/new">
                <Plus aria-hidden className="h-4 w-4" />
                Add entry
              </Link>
            </Button>
          )
        }
      />

      <div role="group" aria-label="Filters" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-48">
            <SearchInput aria-label="Client name" placeholder="Client name" value={text.clientName} onChange={(e) => setText((t) => ({ ...t, clientName: e.target.value }))} onClear={() => setText((t) => ({ ...t, clientName: '' }))} />
          </div>
          <div className="w-full sm:w-44">
            <SearchInput aria-label="Order number" placeholder="Order number" value={text.orderNumber} onChange={(e) => setText((t) => ({ ...t, orderNumber: e.target.value }))} onClear={() => setText((t) => ({ ...t, orderNumber: '' }))} />
          </div>
          <FilterPick label="Profile" allLabel="All profiles" value={applied.profileId} onChange={pick('profileId')} options={(profiles.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          <FilterPick label="Update to" value={applied.updateTo} onChange={pick('updateTo')} options={UPDATE_TO.map(([value, label]) => ({ value, label }))} />
          <FilterPick
            label="TL check"
            value={applied.tl}
            onChange={pick('tl')}
            options={[
              { value: 'tlChecked', label: 'Checked' },
              { value: 'notTlCheck', label: 'Not checked' },
            ]}
          />
          <FilterPick
            label="Status"
            value={applied.done}
            onChange={pick('done')}
            options={[
              { value: 'done', label: 'Sent' },
              { value: 'notDone', label: 'Not sent' },
              { value: 'concern', label: 'Concern' },
            ]}
          />
          <Button type="button" variant={dates ? 'soft' : 'outline'} className="h-11" aria-expanded={more} onClick={() => setMore((v) => !v)}>
            <ListFilter aria-hidden className="h-4 w-4" />
            Dates{dates ? ` (${dates})` : ''}
          </Button>
          {filtered && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setText({ clientName: '', orderNumber: '' });
                setApplied(EMPTY);
                setPage(1);
              }}
            >
              Clear
            </Button>
          )}
        </div>
        {more && (
          <div className="grid gap-4 rounded-xl bg-paper p-4 shadow-card sm:grid-cols-2 lg:grid-cols-4">
            <Field id="f-cf" type="date" label="Created from" value={applied.createdFrom} onChange={(e) => pick('createdFrom')(e.target.value)} />
            <Field id="f-ct" type="date" label="Created to" value={applied.createdTo} onChange={(e) => pick('createdTo')(e.target.value)} />
            <Field id="f-sf" type="date" label="Sent from" value={applied.sentFrom} onChange={(e) => pick('sentFrom')(e.target.value)} />
            <Field id="f-st" type="date" label="Sent to" value={applied.sentTo} onChange={(e) => pick('sentTo')(e.target.value)} />
          </div>
        )}
      </div>

      {list.isLoading && <p className="text-sm text-ink-2">Loading…</p>}
      {list.isError && (
        <p role="alert" className="text-sm text-late-text">
          {list.error.message}
        </p>
      )}
      {list.isSuccess && rows.length === 0 && (
        <EmptyCard icon={Send} text={filtered ? 'No entries match these filters. Clear them to see everything.' : 'No entries yet. Add the first one to start the sheet.'} />
      )}
      {rows.length > 0 && (
        <>
          <ul className="divide-y divide-line rounded-xl bg-paper shadow-card md:hidden" aria-label="Entries">
            {rows.map((e) => (
              <li key={e.id}>
                <Link href={`/more/update-sheet/${e.id}`} className="block space-y-2 px-4 py-3 focus-visible:outline-2 focus-visible:outline-ring">
                  <span className="block">
                    <span className="block text-sm font-semibold text-ink">{e.clientName}</span>
                    <span className="block text-xs text-ink-2">
                      #{e.orderNumber}, <time dateTime={e.createdAt}>{formatDateTime(e.createdAt)}</time>
                    </span>
                  </span>
                  <span className="block text-sm text-ink-2">
                    {e.profile.name}, {updateToLabel(e.updateTo).toLowerCase()}, by {e.createdBy?.fullName ?? 'Unknown'}
                  </span>
                  <span className="flex gap-2">
                    <StatusChip e={e} />
                    <CheckChip e={e} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="relative hidden overflow-x-auto rounded-xl bg-paper shadow-card md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Client and order</Th>
                  <Th>Profile</Th>
                  <Th>Update to</Th>
                  <Th>Status</Th>
                  <Th>TL check</Th>
                  <Th>By</Th>
                  <Th className="w-20">
                    <span className="sr-only">Open</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <Tr key={e.id}>
                    <Td className="py-2.5">
                      <span className="block font-semibold text-ink">{e.clientName}</span>
                      <span className="block text-xs text-ink-2">
                        #{e.orderNumber}, <time dateTime={e.createdAt}>{formatDateTime(e.createdAt)}</time>
                      </span>
                    </Td>
                    <Td>{e.profile.name}</Td>
                    <Td>{updateToLabel(e.updateTo)}</Td>
                    <Td>
                      <StatusChip e={e} />
                    </Td>
                    <Td>
                      <CheckChip e={e} />
                    </Td>
                    <Td className="text-ink-2">{e.createdBy?.fullName ?? 'Unknown'}</Td>
                    <Td className="text-right">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/more/update-sheet/${e.id}`} aria-label={`Open ${e.clientName} #${e.orderNumber}`}>
                          Open
                        </Link>
                      </Button>
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </div>
        </>
      )}
      <Pager meta={list.data?.meta} onPage={setPage} />
    </section>
  );
}
