'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { SearchInput } from '@/components/ui/controls';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { useAccessRows, useSaveAccess, type AccessFlags } from '@/lib/direct-clients/admin-api';
import { ConfirmDialog, DcGate, errorText, TablePager } from './shared';

const FLAGS: { key: keyof AccessFlags; label: string }[] = [
  { key: 'useChats', label: 'Use chats' },
  { key: 'manageClients', label: 'Manage clients' },
  { key: 'automation', label: 'Automation' },
];

type Change = { now: AccessFlags; saved: AccessFlags };
const same = (a: AccessFlags, b: AccessFlags) => FLAGS.every((f) => a[f.key] === b[f.key]);

function Access() {
  const [query, setQuery] = useState({ tab: 'sales' as 'sales' | 'operations', page: 1, limit: 25, search: '' });
  const [search, setSearch] = useState('');
  // Ticks are kept across pages and tabs until they are saved.
  const [changes, setChanges] = useState<Record<string, Change>>({});
  const [confirming, setConfirming] = useState(false);
  const rows = useAccessRows(query);
  const save = useSaveAccess();
  const count = Object.keys(changes).length;

  useEffect(() => {
    const t = setTimeout(() => setQuery((q) => (q.search === search.trim() ? q : { ...q, search: search.trim(), page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    if (!count) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [count]);

  const toggle = (userId: string, saved: AccessFlags, key: keyof AccessFlags) => {
    save.reset();
    setChanges((all) => {
      const at = all[userId] ?? { now: saved, saved };
      const now = { ...at.now, [key]: !at.now[key] };
      const next = { ...all };
      if (same(now, at.saved)) delete next[userId];
      else next[userId] = { now, saved: at.saved };
      return next;
    });
  };

  const send = () => {
    setConfirming(false);
    save.mutate(
      Object.entries(changes).map(([userId, c]) => ({ userId, ...c.now })),
      { onSuccess: () => setChanges({}) },
    );
  };
  const takesChatsAway = Object.values(changes).some((c) => c.saved.useChats && !c.now.useChats);

  const list = rows.data?.data ?? [];
  const meta = rows.data?.meta;

  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title="Access"
        subtitle="Choose who uses Direct Clients and what they can do. People see only the chats they are put in; managing clients lets them add clients and choose people."
        actions={
          <Button type="button" disabled={!count || save.isPending} onClick={() => (takesChatsAway ? setConfirming(true) : send())}>
            {save.isPending ? 'Saving…' : 'Save access'}
          </Button>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterPills
          label="Side"
          value={query.tab}
          onChange={(tab) => setQuery((q) => ({ ...q, tab, page: 1 }))}
          options={[
            { value: 'sales', label: 'Sales' },
            { value: 'operations', label: 'Operations' },
          ]}
        />
        <div className="w-full sm:w-72">
          <SearchInput aria-label="Search people" placeholder="Search people" value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
        </div>
      </div>
      {save.isError && (
        <p role="alert" className="text-sm text-chip-danger-ink">
          {errorText(save.error)}
        </p>
      )}
      {save.isSuccess && !count && (
        <p role="status" className="text-sm text-chip-done-ink">
          Access saved.
        </p>
      )}

      {rows.isError ? (
        <ErrorState text="Could not load the people." onRetry={() => void rows.refetch()} />
      ) : rows.isPending ? (
        <div role="status" aria-label="Loading" className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[52px] w-full" />
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl bg-paper shadow-card">
          {list.length === 0 ? (
            <EmptyState text={query.search ? 'Nobody matches.' : 'No people here yet.'} action={query.search ? { label: 'Clear search', onClick: () => setSearch('') } : undefined} />
          ) : (
            <div className="overflow-x-auto">
              <Table stack aria-label="Access">
                <thead>
                  <tr>
                    <Th scope="col">Person</Th>
                    <Th scope="col">Role</Th>
                    {FLAGS.map((f) => (
                      <Th key={f.key} scope="col" className="text-center">
                        {f.label}
                      </Th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) =>
                    r.kind === 'group' ? (
                      <tr key={`g-${r.teamId}`} className="h-11 border-b border-line bg-surface">
                        <Td data-full colSpan={5} className="font-semibold text-brand-2">
                          {r.teamName}
                        </Td>
                      </tr>
                    ) : (
                      <Tr key={r.userId}>
                        <Td data-full>{r.name}</Td>
                        <Td data-full className="text-ink-2">
                          {r.role}
                        </Td>
                        {FLAGS.map((f) => (
                          <Td key={f.key} className="text-center">
                            {/* On a phone the column name sits beside its box. */}
                            <label className="inline-flex h-10 min-w-10 cursor-pointer items-center justify-center gap-2">
                              <input
                                type="checkbox"
                                className="h-4 w-4 accent-brand"
                                aria-label={`${f.label} for ${r.name}`}
                                checked={(changes[r.userId]?.now ?? r)[f.key]}
                                disabled={save.isPending}
                                onChange={() => toggle(r.userId, { useChats: r.useChats, manageClients: r.manageClients, automation: r.automation }, f.key)}
                              />
                              <span aria-hidden className="text-xs text-ink-2 md:hidden">
                                {f.label}
                              </span>
                            </label>
                          </Td>
                        ))}
                      </Tr>
                    ),
                  )}
                </tbody>
              </Table>
            </div>
          )}
          {meta && meta.total > 0 && <TablePager meta={meta} limit={query.limit} onPage={(page) => setQuery((q) => ({ ...q, page }))} onLimit={(limit) => setQuery((q) => ({ ...q, limit, page: 1 }))} />}
        </div>
      )}
      <p className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-2">
        <span>
          <b className="text-ink">Use chats:</b> the Direct Clients tab shows, and they can be put in client chats.
        </span>
        <span>
          <b className="text-ink">Manage clients:</b> add clients and choose people for their side.
        </span>
        <span>
          <b className="text-ink">Automation:</b> edit reminders and auto replies.
        </span>
      </p>
      {confirming && <ConfirmDialog title="Turn off chats?" text="People without Use chats leave every client chat they are in." confirm="Save access" onClose={() => setConfirming(false)} onConfirm={send} />}
    </section>
  );
}

export function AccessPage() {
  return <DcGate allow={(me) => me.nav.access}>{() => <Access />}</DcGate>;
}
