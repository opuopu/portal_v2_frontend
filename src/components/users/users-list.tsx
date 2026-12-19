'use client';

import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search, Users } from 'lucide-react';
import { Table, Th } from '@/components/ui/table';
import { Pager } from '@/components/pager';
import { Input } from '@/components/ui/input';
import { FilterPick } from '@/components/ui/pick-pill';
import { EmptyCard } from '@/components/ui/feedback';
import { FilterPills } from '@/components/ui/page';
import { api } from '@/lib/api';
import type { PageMeta } from '@/lib/ops/types';
import { errorText, type OrgMe, type OrgUnitNode } from '@/lib/org/org';
import { UserRow, type ListedUser, type UserView } from './user-row';

const LIMIT = 20;

export function UsersList({ me, units, initialQuery = '' }: { me: OrgMe; units: OrgUnitNode[]; initialQuery?: string }) {
  const [q, setQ] = useState(initialQuery);
  const [view, setView] = useState<UserView>('ACTIVE');
  const [unit, setUnit] = useState('');
  const search = q.trim();

  // Another filter starts again on page 1.
  const filter = [view, search, unit].join('|');
  const [at, setAt] = useState({ filter, page: 1 });
  const page = at.filter === filter ? at.page : 1;

  const list = useQuery({
    queryKey: ['users', view, search, unit, page],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const p = new URLSearchParams({ page: String(page), limit: String(LIMIT) });
      if (search) p.set('q', search);
      if (unit) p.set('unitId', unit);
      if (view === 'DELETED') p.set('deleted', 'true');
      else p.set('status', view);
      return api.requestFull<ListedUser[], PageMeta>(`/users?${p.toString()}`);
    },
  });

  const rows = list.data?.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search aria-hidden strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-icon" />
          <Input aria-label="Name or employee ID" placeholder="Search by name or ID" id="user-search" type="search" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        </div>
        <FilterPick label="Unit" allLabel="All units" value={unit} onChange={setUnit} options={units.filter((u) => u.isActive).map((u) => ({ value: u.id, label: u.name }))} />
      </div>
      <FilterPills<UserView>
        label="Status"
        value={view}
        onChange={setView}
        options={[
          { value: 'ACTIVE', label: 'Active' },
          { value: 'BLOCKED', label: 'Blocked' },
          ...(me.canRestore ? [{ value: 'DELETED' as const, label: 'Deleted' }] : []),
        ]}
      />
      {list.isLoading && <p className="text-sm text-ink-2">Loading…</p>}
      {list.isError && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(list.error)}
        </p>
      )}
      {list.isSuccess && rows.length === 0 && (
        <EmptyCard icon={Users} text={`No one matches. ${search || unit ? 'Clear the search or the unit filter.' : 'Nobody has this status yet.'}`} />
      )}
      {rows.length > 0 && (
        <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
          <Table stack>
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>Employee ID</Th>
                <Th>Role and team</Th>
                <Th className="w-12">
                  <span className="sr-only">Actions</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <UserRow key={u.id} user={u} view={view} me={me} />
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <Pager label="Pages of people" meta={list.data?.meta} onPage={(n) => setAt({ filter, page: n })} />
    </div>
  );
}
