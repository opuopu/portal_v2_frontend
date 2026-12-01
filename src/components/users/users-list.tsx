'use client';

import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Table, Th } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SelectField } from '@/components/team/select-field';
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
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="user-search" className="text-[13px] font-medium">
            Name or employee ID
          </label>
          <Input placeholder="Search by name or ID" id="user-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        </div>
        <SelectField
          id="user-status"
          label="Status"
          value={view}
          onChange={(e) => setView(e.target.value as UserView)}
          options={[
            { value: 'ACTIVE', label: 'Active' },
            { value: 'BLOCKED', label: 'Blocked' },
            ...(me.canRestore ? [{ value: 'DELETED', label: 'Deleted' }] : []),
          ]}
        />
        <SelectField
          id="user-unit"
          label="Unit"
          placeholder="All units"
          value={unit}
          onChange={(e) => setUnit(e.target.value)}
          options={units.filter((u) => u.isActive).map((u) => ({ value: u.id, label: u.name }))}
        />
      </div>
      {list.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {list.isError && (
        <p role="alert" className="text-late-text">
          {errorText(list.error)}
        </p>
      )}
      {list.isSuccess && rows.length === 0 && (
        <p className="text-muted-foreground">
          No one matches. {search || unit ? 'Clear the search or the unit filter.' : 'Nobody has this status yet.'}
        </p>
      )}
      {rows.length > 0 && (
        <div className="max-h-[70vh] overflow-auto rounded-xl border border-line bg-paper">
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
        <Button variant="outline" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage}>
          {list.isFetchingNextPage ? 'Loading…' : 'Show more'}
        </Button>
      )}
    </div>
  );
}
