'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { conversationTitle } from '@/lib/chat/format';
import { useConversations } from '@/lib/chat/hooks';
import { MIN_QUERY, useChatSearch, useDebounced } from '@/lib/chat/search';

type Item = { key: string; label: string; hint: string; open: () => void };

/** Ctrl+K: jump to a group by typing a few letters. Up and down choose, Enter opens. Groups only (ADR 0030). */
export function QuickSwitcher({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const debounced = useDebounced(q, 150);
  const recent = useConversations(false);
  const groups = useChatSearch(debounced, 'groups');
  const go = (path: string) => {
    onClose();
    router.push(path);
  };

  const searching = q.trim().length >= MIN_QUERY;
  const items: Item[] = useMemo(() => {
    if (!searching) {
      return (recent.data ?? []).slice(0, 8).map((c) => ({
        key: c.id,
        label: conversationTitle(c),
        hint: c.type === 'PROJECT' ? 'Project group' : 'Group',
        open: () => go(`/chat/${c.id}`),
      }));
    }
    return (groups.data?.groups ?? []).map((x) => ({ key: x.id, label: x.name, hint: x.isArchived ? 'Archived group' : 'Group', open: () => go(`/chat/${x.id}`) }));
    // go is stable enough for a short-lived dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searching, recent.data, groups.data]);

  const move = (d: number) => setActive((a) => (items.length === 0 ? 0 : (a + d + items.length) % items.length));
  const waiting = searching && (debounced.trim() !== q.trim() || groups.isLoading);

  return (
    <Dialog title="Go to a group" onClose={onClose}>
      <Input
        aria-label="Search groups"
        placeholder="Type a name"
        value={q}
        autoComplete="off"
        role="combobox"
        aria-expanded
        aria-controls="switcher-list"
        aria-activedescendant={items[active] ? `switch-${items[active].key}` : undefined}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            move(1);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            move(-1);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            items[active]?.open();
          }
        }}
      />
      <ul id="switcher-list" role="listbox" aria-label="Results" className="mt-3 max-h-72 overflow-y-auto">
        {items.map((it, i) => (
          <li key={it.key} id={`switch-${it.key}`} role="option" aria-selected={i === active}>
            <button
              type="button"
              tabIndex={-1}
              className={`flex w-full items-center justify-between rounded px-3 py-2 text-left hover:bg-surface-2 ${i === active ? 'bg-accent-soft' : ''}`}
              onMouseEnter={() => setActive(i)}
              onClick={it.open}
            >
              <span className="truncate">{it.label}</span>
              <span className="text-xs text-muted-foreground">{it.hint}</span>
            </button>
          </li>
        ))}
      </ul>
      {items.length === 0 && (
        <p className="mt-3 text-sm text-muted-foreground">{!searching ? 'No groups yet.' : waiting ? 'Searching…' : 'No group found.'}</p>
      )}
    </Dialog>
  );
}
