'use client';

import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Table, Th } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/controls';
import { FilterPills } from '@/components/ui/page';
import { api } from '@/lib/api';
import { errorText, type OrgMe, type OrgUnitNode } from '@/lib/org/org';
import { UserRow, type ListedUser, type UserView } from './user-row';

const LIMIT = 20;

export function UsersList({ me, units, initialQuery = '' }: { me: OrgMe; units: OrgUnitNode[]; initialQuery?: string }) {
  const [q, setQ] = useState(initialQuery);
  const [view, setView] = useState<UserView>('ACTIVE');
  const [unit, setUnit] = useState('');
  const search = q.trim();

  const list = useInfiniteQuery({
    queryKey: ['users', view, search],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => {
      const p = new URLSearchParams({ page: String(pageParam), limit: String(LIMIT) });
      if (search) p.set('q', search);
      if (view === 'DELETED') p.set('deleted', 'true');
      else p.set('status', view);
      return api.request<ListedUser[]>(`/users?${p.toString()}`);
    },
    // The envelope meta is not passed through, so a full page means there may be another.
    getNextPageParam: (last, all) => (last.length === LIMIT ? all.length + 1 : undefined),
  });

  const unitName = units.find((u) => u.id === unit)?.name;
  const rows = (list.data?.pages.flat() ?? []).filter(
    (u) => !unitName || u.teamName === unitName || u.departmentName === unitName,
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search aria-hidden strokeWidth={1.75} className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-icon" />
          <Input aria-label="Name or employee ID" placeholder="Search by name or ID" id="user-search" type="search" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        </div>
        <div className="w-full sm:w-52">
          <Select id="user-unit" aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">All units</option>
            {units
              .filter((u) => u.isActive)
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
          </Select>
        </div>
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
        <p className="rounded-xl bg-paper shadow-card px-4 py-6 text-center text-sm text-ink-2">
          No one matches. {search || unit ? 'Clear the search or the unit filter.' : 'Nobody has this status yet.'}
        </p>
      )}
      {rows.length > 0 && (
        <div className="max-h-[70vh] overflow-auto rounded-xl bg-paper shadow-card">
          <Table>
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
      {list.hasNextPage && (
        <Button variant="outline" className="self-start" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
          {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      )}
    </div>
  );
}
