'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/work/history';
import { type RecentProject } from '@/lib/work/recent';
import { projectName, type ProjectHead } from '@/lib/work/v2';
import { SEARCH_TEXT } from '@/lib/work/search-groups';

export type SearchSuggest = {
  /** Last searched or opened projects, newest first. */
  recent: RecentProject[];
  onPick: (p: RecentProject) => void;
  /** T-285: the results show in groups in the list below; the box only suggests recent projects while it is empty. */
  grouped?: boolean;
};

const MAX_SHOWN = 8;
/** ADR 0041: the server searches after the last key, and a newer term cancels the older request. */
export const SEARCH_PAUSE_MS = 300;

/** ADR 0039: the search box with a suggestion list (cmdk for the list and keys, match-sorter for the order). */
export function WorkSearch({ search, onSearch, suggest }: { search: string; onSearch: (s: string) => void; suggest?: SearchSuggest }) {
  const [open, setOpen] = useState(false);
  const typed = search.trim();
  const term = useDebounced(typed, SEARCH_PAUSE_MS);
  const found = useQuery({
    queryKey: ['work', 'search', term],
    queryFn: ({ signal }) => api.request<ProjectHead[]>(`/work/search?q=${encodeURIComponent(term)}&limit=${MAX_SHOWN}`, { signal }),
    enabled: !!suggest && !suggest.grouped && term.length > 0,
    staleTime: 30_000,
  });
  const waiting = typed.length > 0 && (term !== typed || found.isFetching);
  const items = useMemo<RecentProject[]>(() => {
    if (!suggest) return [];
    if (!typed) return suggest.recent;
    if (term !== typed) return [];
    return (found.data ?? []).slice(0, MAX_SHOWN).map((p) => ({ id: p.id, name: projectName(p) }));
  }, [suggest, typed, term, found.data]);
  const show = open && !!suggest && (suggest.grouped ? !typed && items.length > 0 : items.length > 0 || !!typed);

  return (
    <Command
      shouldFilter={false}
      label="Search projects"
      className="relative"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setOpen(false);
          (e.target as HTMLElement).blur?.();
        }
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <div className="flex h-10 items-center gap-2 rounded-lg bg-subtle px-3 text-ink-2">
        <Search aria-hidden className="h-4 w-4" />
        <Command.Input
          value={search}
          onValueChange={(v) => {
            onSearch(v);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder={suggest?.grouped ? SEARCH_TEXT.placeholder : 'Search projects'}
          aria-label="Search projects"
          className="w-full bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
        />
      </div>
      {show && (
        <Command.List
          // Keep focus in the box while a suggestion is pressed.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-11 z-20 max-h-[320px] overflow-y-auto rounded-lg border border-line bg-white py-1"
        >
          {!search.trim() && items.length > 0 && <p className="px-3 py-1 text-[12px] text-ink-3">Recent</p>}
          {waiting && items.length === 0 ? (
            <p className="px-3 py-2 text-[13px] text-ink-2">Searching…</p>
          ) : (
            <Command.Empty className="px-3 py-2 text-[13px] text-ink-2">No matching projects.</Command.Empty>
          )}
          {items.map((p) => (
            <Command.Item
              key={p.id}
              value={p.id}
              onSelect={() => {
                setOpen(false);
                suggest?.onPick(p);
              }}
              className="cursor-pointer truncate px-3 py-2 text-[14px] text-ink data-[selected=true]:bg-subtle"
            >
              {p.name}
            </Command.Item>
          ))}
        </Command.List>
      )}
    </Command>
  );
}
