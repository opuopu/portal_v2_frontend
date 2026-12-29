'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { SearchInput, Select } from '@/components/ui/controls';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import {
  loadAccessEveryone,
  useAccessFilters,
  useAccessRows,
  useSaveAccess,
  type AccessEveryone,
  type AccessFlags,
  type AccessQuery,
  type AccessRole,
  type AccessTab,
} from '@/lib/direct-clients/admin-api';
import { ConfirmDialog, DcGate, errorText, TablePager } from './shared';

const FLAGS: { key: keyof AccessFlags; label: string }[] = [
  { key: 'useChats', label: 'Use chats' },
  { key: 'manageClients', label: 'Manage clients' },
  { key: 'automation', label: 'Automation' },
];

const LEAVE_TEXT = 'You have unsaved access changes. Leave without saving?';
const ROLES: Record<AccessTab, AccessRole[]> = { sales: ['SALES_LEADER', 'SALES_MEMBER'], operations: ['OPS_MANAGER', 'TEAM_LEADER', 'OPS_MEMBER'] };

type Change = { now: AccessFlags; saved: AccessFlags };
type Changes = Record<string, Change>;
type Bulk = { key: keyof AccessFlags; on: boolean; everyone: AccessEveryone };
const same = (a: AccessFlags, b: AccessFlags) => FLAGS.every((f) => a[f.key] === b[f.key]);
const flagsOf = (r: AccessFlags): AccessFlags => ({ useChats: r.useChats, manageClients: r.manageClients, automation: r.automation });
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Sets one flag for one person, dropping the change when it matches what is saved. */
const withFlag = (all: Changes, userId: string, saved: AccessFlags, key: keyof AccessFlags, on: boolean): Changes => {
  const at = all[userId] ?? { now: saved, saved };
  const now = { ...at.now, [key]: on };
  const next = { ...all };
  if (same(now, at.saved)) delete next[userId];
  else next[userId] = { now, saved: at.saved };
  return next;
};

/** The page state lives in the URL (?side=ops&team=…&role=…&q=…&page=…), so a refresh keeps it. */
const fromUrl = (p: URLSearchParams): AccessQuery => {
  const tab: AccessTab = p.get('side') === 'ops' ? 'operations' : 'sales';
  const role = p.get('role') ?? '';
  const page = Number(p.get('page'));
  const limit = Number(p.get('limit'));
  return {
    tab,
    team: p.get('team') ?? '',
    role: (ROLES[tab] as string[]).includes(role) ? (role as AccessRole) : '',
    search: (p.get('q') ?? '').trim(),
    page: Number.isInteger(page) && page > 1 ? page : 1,
    limit: [25, 50, 100].includes(limit) ? limit : 25,
  };
};
const toUrl = (q: AccessQuery): string => {
  const p = new URLSearchParams();
  if (q.tab === 'operations') p.set('side', 'ops');
  if (q.team) p.set('team', q.team);
  if (q.role) p.set('role', q.role);
  if (q.search) p.set('q', q.search);
  if (q.page > 1) p.set('page', String(q.page));
  if (q.limit !== 25) p.set('limit', String(q.limit));
  return p.toString();
};

function TeamFilter({ query, onChange }: { query: AccessQuery; onChange: (team: string) => void }) {
  const options = useAccessFilters(query.tab);
  const o = options.data;
  return (
    <label className="flex min-w-0 items-center gap-2 text-sm text-ink-2 max-sm:w-full max-sm:justify-between">
      Team
      <Select aria-label="Team" value={query.team} disabled={!o} onChange={(e) => onChange(e.target.value)} className="max-w-64">
        <option value="">All teams</option>
        {query.tab === 'operations' && <option value="managers">Ops Managers only</option>}
        {o?.teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
        {o?.groups.map((g) => (
          <optgroup key={g.label} label={g.label}>
            {g.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </optgroup>
        ))}
        {query.tab === 'operations' && <option value="none">No team</option>}
      </Select>
    </label>
  );
}

function RoleFilter({ query, onChange }: { query: AccessQuery; onChange: (role: AccessRole | '') => void }) {
  const options = useAccessFilters(query.tab);
  return (
    <label className="flex min-w-0 items-center gap-2 text-sm text-ink-2 max-sm:w-full max-sm:justify-between">
      Role
      <Select aria-label="Role" value={query.role} disabled={!options.data} onChange={(e) => onChange(e.target.value as AccessRole | '')}>
        <option value="">All</option>
        {options.data?.roles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </Select>
    </label>
  );
}

function Access() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [query, setQuery] = useState<AccessQuery>(() => fromUrl(new URLSearchParams(params.toString())));
  const [search, setSearch] = useState(query.search);
  // Ticks are kept across pages, filters and tabs until they are saved.
  const [changes, setChanges] = useState<Changes>({});
  const [confirming, setConfirming] = useState(false);
  const [bulk, setBulk] = useState<Bulk | null>(null);
  const [bulkLoading, setBulkLoading] = useState<keyof AccessFlags | null>(null);
  const [bulkError, setBulkError] = useState('');
  const rows = useAccessRows(query);
  const save = useSaveAccess();
  const count = Object.keys(changes).length;
  const dirty = useRef(false);
  useEffect(() => {
    dirty.current = count > 0;
  }, [count]);

  useEffect(() => {
    const t = setTimeout(() => setQuery((q) => (q.search === search.trim() ? q : { ...q, search: search.trim(), page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search]);

  // Keep the URL in step with the filters, without a new history entry each time.
  const url = toUrl(query);
  useEffect(() => {
    if (url !== params.toString()) router.replace(url ? `${pathname}?${url}` : pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the page state drives the URL
  }, [url]);

  // Closing or reloading the tab, or following a link away, with unsaved ticks asks first.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    const leave = (e: MouseEvent) => {
      if (!dirty.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const to = new URL(a.href, window.location.href);
      if (to.origin === window.location.origin && to.pathname === window.location.pathname) return;
      if (window.confirm(LEAVE_TEXT)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('beforeunload', warn);
    document.addEventListener('click', leave, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', leave, true);
    };
  }, []);

  const change = (part: Partial<AccessQuery>) => setQuery((q) => ({ ...q, page: 1, ...part }));

  const toggle = (userId: string, saved: AccessFlags, key: keyof AccessFlags) => {
    save.reset();
    setChanges((all) => withFlag(all, userId, saved, key, !(all[userId]?.now ?? saved)[key]));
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
  const people = list.filter((r) => r.kind === 'person');
  const filtered = !!(query.search || query.team || query.role);

  // A header box shows the people on this page: ticked when all are on, half when some are.
  const headState = (key: keyof AccessFlags) => {
    const on = people.filter((r) => (changes[r.userId]?.now ?? r)[key]).length;
    return { checked: people.length > 0 && on === people.length, mixed: on > 0 && on < people.length };
  };

  const startBulk = async (key: keyof AccessFlags, on: boolean) => {
    setBulkError('');
    setBulkLoading(key);
    try {
      const everyone = await loadAccessEveryone({ tab: query.tab, search: query.search, team: query.team, role: query.role });
      if (everyone.total === 0) return;
      setBulk({ key, on, everyone });
    } catch (e) {
      setBulkError(errorText(e));
    } finally {
      setBulkLoading(null);
    }
  };
  const applyBulk = () => {
    if (!bulk) return;
    save.reset();
    setChanges((all) => bulk.everyone.items.reduce((acc, p) => withFlag(acc, p.userId, all[p.userId]?.saved ?? flagsOf(p), bulk.key, bulk.on), all));
    setBulk(null);
  };
  const bulkLabel = bulk ? FLAGS.find((f) => f.key === bulk.key)!.label : '';
  const bulkCount = bulk ? bulk.everyone.items.length : 0;

  const headBox = (f: (typeof FLAGS)[number], showLabel: boolean) => {
    const s = headState(f.key);
    return (
      <label className="inline-flex h-10 min-w-10 cursor-pointer items-center justify-center gap-2">
        <input
          type="checkbox"
          className="h-4 w-4 accent-brand"
          aria-label={`${f.label} for everyone matching`}
          checked={s.checked}
          ref={(el) => {
            if (el) el.indeterminate = s.mixed;
          }}
          disabled={save.isPending || bulkLoading !== null || people.length === 0}
          onChange={() => void startBulk(f.key, !s.checked)}
        />
        {showLabel && <span className="text-xs text-ink-2">{f.label}</span>}
      </label>
    );
  };

  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        title="Access"
        subtitle="Choose who uses Direct Clients and what they can do. People see only the chats they are put in; managing clients lets them add clients and choose people."
        actions={
          <Button type="button" disabled={!count || save.isPending} onClick={() => (takesChatsAway ? setConfirming(true) : send())}>
            {save.isPending ? 'Saving…' : count ? `Save access (${plural(count, 'change', 'changes')})` : 'Save access'}
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <FilterPills
          label="Side"
          value={query.tab}
          onChange={(tab) => change({ tab, team: '', role: '' })}
          options={[
            { value: 'sales', label: 'Sales' },
            { value: 'operations', label: 'Operations' },
          ]}
        />
        <div className="w-full sm:w-72">
          <SearchInput aria-label="Search people" placeholder="Search people" value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} />
        </div>
        <TeamFilter query={query} onChange={(team) => change({ team })} />
        <RoleFilter query={query} onChange={(role) => change({ role })} />
      </div>
      {(save.isError || bulkError) && (
        <p role="alert" className="text-sm text-chip-danger-ink">
          {save.isError ? errorText(save.error) : bulkError}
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
            <EmptyState
              text={filtered ? 'Nobody matches.' : 'No people here yet.'}
              action={
                filtered
                  ? {
                      label: 'Clear filters',
                      onClick: () => {
                        setSearch('');
                        change({ search: '', team: '', role: '' });
                      },
                    }
                  : undefined
              }
            />
          ) : (
            <>
              {/* On a phone the table header is hidden, so the header ticks sit here. */}
              <div className="flex flex-wrap items-center gap-x-4 border-b border-line px-4 py-1 md:hidden">
                <span className="text-xs text-ink-2">Everyone matching:</span>
                {FLAGS.map((f) => (
                  <span key={f.key}>{headBox(f, true)}</span>
                ))}
              </div>
              <div className="overflow-x-auto">
                <Table stack aria-label="Access">
                  <thead>
                    <tr>
                      <Th scope="col">Person</Th>
                      <Th scope="col">Role</Th>
                      {FLAGS.map((f) => (
                        <Th key={f.key} scope="col" className="text-center">
                          <span className="inline-flex items-center gap-1">
                            {headBox(f, false)}
                            {f.label}
                          </span>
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
                                  onChange={() => toggle(r.userId, flagsOf(r), f.key)}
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
            </>
          )}
          {meta && meta.total > 0 && (
            <TablePager meta={meta} limit={query.limit} onPage={(page) => setQuery((q) => ({ ...q, page }))} onLimit={(limit) => setQuery((q) => ({ ...q, limit, page: 1 }))} />
          )}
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
      {bulk && (
        <ConfirmDialog
          title={`${bulk.on ? 'Turn on' : 'Turn off'} ${bulkLabel.toLowerCase()}?`}
          text={`This ${bulk.on ? 'ticks' : 'unticks'} ${bulkLabel} for ${plural(bulkCount, 'person', 'people')} matching the current filter${
            bulk.everyone.truncated ? ` (the first ${bulkCount} of ${bulk.everyone.total}; narrow the filter for the rest)` : ''
          }. Nothing is saved until you press Save access.`}
          confirm={bulk.on ? 'Tick all' : 'Untick all'}
          onClose={() => setBulk(null)}
          onConfirm={applyBulk}
        />
      )}
      {confirming && (
        <ConfirmDialog
          title="Turn off chats?"
          text="People without Use chats leave every client chat they are in."
          confirm="Save access"
          onClose={() => setConfirming(false)}
          onConfirm={send}
        />
      )}
    </section>
  );
}

export function AccessPage() {
  return <DcGate allow={(me) => me.nav.access}>{() => <Access />}</DcGate>;
}
