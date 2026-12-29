'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SearchInput, Select } from '@/components/ui/controls';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { clientHref, useClientFilters, useClients, useSalesTeams, type ClientsQuery, type DcMe } from '@/lib/direct-clients/admin-api';
import type { DcClientRow, Ref } from '@/lib/direct-clients/types';
import { niceDay } from '@/lib/when';
import { AddClientModal } from './add-client-modal';
import { DcGate, StatusBadge, TablePager } from './shared';

export function lastMessageText(at: string | null, now = Date.now()): string {
  if (!at) return '—';
  const minutes = Math.floor((now - Date.parse(at)) / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return minutes < 48 * 60 ? 'Yesterday' : niceDay(at);
}

function Filter({ label, value, options, onChange }: { label: string; value: string; options: Ref[] | undefined; onChange: (v: string) => void }) {
  return (
    <label className="flex min-w-0 items-center gap-2 text-sm text-ink-2 max-sm:w-full max-sm:justify-between">
      {label}
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options?.map(
          (o) =>
            o && (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ),
        )}
      </Select>
    </label>
  );
}

const START: ClientsQuery = { page: 1, limit: 25, search: '', opsManagerId: '', teamId: '', salesTeamId: '', tab: 'all' };

function Clients({ me }: { me: DcMe }) {
  const router = useRouter();
  const admin = me.roles.includes('SUPER_ADMIN');
  const salesLeader = !admin && me.roles.includes('SALES_LEADER');
  const opsManager = !admin && me.roles.includes('OPS_MANAGER');
  const canAdd = admin || me.access.manageClients;
  const [query, setQuery] = useState(START);
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const clients = useClients(query);
  const filters = useClientFilters(admin || salesLeader || opsManager);
  const salesTeams = useSalesTeams();

  // Search waits for a pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setQuery((q) => (q.search === search.trim() ? q : { ...q, search: search.trim(), page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search]);
  const change = (part: Partial<ClientsQuery>) => setQuery((q) => ({ ...q, page: 1, ...part }));

  const rows = clients.data?.data ?? [];
  const meta = clients.data?.meta;
  const needsTeam = opsManager ? (meta?.needsTeam ?? []) : [];
  const filtered = !!(query.search || query.opsManagerId || query.teamId || query.salesTeamId || query.tab !== 'all');
  // Rows removed from the last page: step back to the one that exists.
  if (meta && !clients.isPlaceholderData && meta.totalPage > 0 && query.page > meta.totalPage) setQuery({ ...query, page: meta.totalPage });

  const subtitle = admin
    ? 'Direct clients who talk to us on the official WhatsApp number. One client, one chat.'
    : salesLeader
      ? `Clients of ${salesTeams.data?.map((t) => t.name).join(' and ') || 'your team'}. Add a client, choose the Ops Manager, and choose who from your team is in each chat.`
      : opsManager
        ? 'Clients routed to you. Choose the team for each one; the Team Leader then chooses members. You can also add people yourself.'
        : 'Direct clients on the official WhatsApp number.';
  const noTeam = opsManager ? 'Choose a team' : '—';
  const heads = ['Client', 'Project', 'Ops Manager', 'Team', ...(admin ? ['Sales team'] : []), 'Last message', 'Status'];
  const cells = (c: DcClientRow) => [
    ['Project', c.projectName ?? '—'],
    ['Ops Manager', c.opsManager?.name ?? (salesLeader ? 'Not chosen yet' : 'Not chosen')],
    ['Team', c.team?.name ?? (c.opsManager ? noTeam : '—')],
    ...(admin ? [['Sales team', c.salesTeam?.name ?? '—']] : []),
    ['Last message', lastMessageText(c.lastMessageAt)],
  ];

  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title="Clients"
        subtitle={subtitle}
        actions={
          canAdd && (
            <Button type="button" onClick={() => setAdding(true)}>
              <Plus aria-hidden className="h-4 w-4" />
              Add client
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="w-full sm:w-80">
          <SearchInput aria-label="Search client or project" placeholder="Search client or project" value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
        </div>
        {admin && <Filter label="Ops Manager" value={query.opsManagerId} options={filters.data?.opsManagers} onChange={(opsManagerId) => change({ opsManagerId })} />}
        {(admin || salesLeader || opsManager) && <Filter label="Ops team" value={query.teamId} options={filters.data?.teams} onChange={(teamId) => change({ teamId })} />}
        {(admin || salesLeader) && <Filter label="Sales team" value={query.salesTeamId} options={filters.data?.salesTeams} onChange={(salesTeamId) => change({ salesTeamId })} />}
        {(admin || salesLeader) && (
          <FilterPills
            label="Which clients"
            value={query.tab}
            onChange={(tab) => change({ tab })}
            options={[
              { value: 'all', label: 'All' },
              { value: 'unassigned', label: 'Unassigned', count: meta?.unassignedCount || undefined, tone: 'warn' },
              { value: 'archived', label: 'Archived' },
            ]}
          />
        )}
      </div>

      {needsTeam.length > 0 && (
        <p className="rounded-xl bg-chip-warn-bg px-4 py-3 text-sm text-chip-warn-ink [overflow-wrap:anywhere]">
          {needsTeam.length === 1 ? '1 client needs a team' : `${needsTeam.length} clients need a team`}: {needsTeam.map((c) => c.label).join(', ')}.{' '}
          <Link href={clientHref(needsTeam[0].id)} className="inline-flex min-h-10 items-center font-bold underline">
            Choose team
          </Link>
        </p>
      )}

      {clients.isError ? (
        <ErrorState text="Could not load the clients." onRetry={() => void clients.refetch()} />
      ) : clients.isPending ? (
        <div role="status" aria-label="Loading" className="space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-[52px] w-full" />
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl bg-paper shadow-card">
          {rows.length === 0 ? (
            filtered ? (
              <EmptyState
                text="No clients match."
                action={{
                  label: 'Clear filters',
                  onClick: () => {
                    setSearch('');
                    setQuery({ ...START, limit: query.limit });
                  },
                }}
              />
            ) : (
              <EmptyState text="No clients yet." action={canAdd ? { label: 'Add client', onClick: () => setAdding(true) } : undefined} />
            )
          ) : (
            <div className="overflow-x-auto">
              <Table stack aria-label="Clients">
                <thead>
                  <tr>
                    {heads.map((h) => (
                      <Th key={h} scope="col">
                        {h}
                      </Th>
                    ))}
                    <Th scope="col">
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <Tr key={c.id}>
                      <Td data-full className="py-2">
                        <span className="block font-semibold text-ink [overflow-wrap:anywhere]">{c.clientLabel}</span>
                        {c.maskedNumber && <span className="block text-xs whitespace-nowrap text-ink-2">{c.maskedNumber}</span>}
                      </Td>
                      {cells(c).map(([label, text]) => (
                        <Td key={label} data-label={label} data-full className={label === 'Last message' ? 'whitespace-nowrap text-ink-2' : '[overflow-wrap:anywhere]'}>
                          {text}
                        </Td>
                      ))}
                      <Td>
                        <StatusBadge badge={c.badge} />
                      </Td>
                      <Td data-end>
                        <Link href={clientHref(c.id)} aria-label={`Manage ${c.clientLabel}`} className="inline-flex h-10 items-center rounded-md px-1 font-semibold text-link hover:underline">
                          Manage
                        </Link>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </div>
          )}
          {meta && meta.total > 0 && <TablePager meta={meta} limit={query.limit} onPage={(page) => setQuery((q) => ({ ...q, page }))} onLimit={(limit) => change({ limit })} />}
        </div>
      )}

      {admin && (
        <p className="text-xs text-ink-2">
          Client names and numbers are seen only by Super Admin, Ops Managers and Sales Leaders. Team Leaders and members see the project name. A message from an unknown number creates an Unassigned client
          here.
        </p>
      )}
      {adding && <AddClientModal me={me} onClose={() => setAdding(false)} onAdded={(c) => router.push(clientHref(c.id))} />}
    </section>
  );
}

export function ClientsPage() {
  return <DcGate allow={(me) => me.nav.clients}>{(me) => <Clients me={me} />}</DcGate>;
}
