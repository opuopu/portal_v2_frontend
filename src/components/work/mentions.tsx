'use client';

import { useState, type KeyboardEvent, type RefObject } from 'react';
import { LinkifiedText } from '@/components/ui/linkified-text';
import { avatarTint, initialsOf } from '@/components/ui/display';
import { useSession } from '@/lib/auth/session';
import { cn } from '@/lib/utils';
import {
  ALL_ID,
  ROLE_LABEL,
  activeQuery,
  filterPeople,
  insertMention,
  namedIn,
  namedInEdit,
  splitMentions,
  toTokens,
  useMentionPeople,
  type ItemMention,
  type MentionPerson,
} from '@/lib/work/mentions';

const PILL = 'inline-block max-w-full break-words rounded-md bg-[var(--mention-pill)] px-1 py-px font-semibold text-[var(--mention-pill-ink)]';

/** A message's text: a mention of someone on the order is a green pill, of someone who left plain "@Name". */
export function MentionText({ text, mentions }: { text: string; mentions?: ItemMention[] }) {
  const parts = splitMentions(text, mentions);
  if (parts.length === 1 && parts[0].kind === 'text') return <LinkifiedText text={text} />;
  return (
    <>
      {parts.map((p, i) =>
        p.kind === 'text' ? (
          <LinkifiedText key={i} text={p.text} />
        ) : p.kind === 'all' ? (
          <span key={i} data-mention="all" className={PILL}>
            @all
          </span>
        ) : p.kind === 'person' && p.onOrder ? (
          <span key={i} data-mention={p.id} className={PILL}>
            @{p.name}
          </span>
        ) : (
          <span key={i}>{p.kind === 'person' ? `@${p.name}` : '@someone'}</span>
        ),
      )}
    </>
  );
}

type Row = MentionPerson | { id: typeof ALL_ID; name: 'all'; role: null };

/**
 * The @ picker of an order's message box: "People on this order", then @all for those allowed. Typing @ or the
 * @ button opens it; arrows and Enter pick, Esc closes. The box keeps "@Name"; `toSend` turns it into tokens.
 */
export function useMentionPicker({
  projectId,
  orderId,
  text,
  setText,
  area,
}: {
  projectId?: string;
  orderId: string;
  text: string;
  setText: (t: string) => void;
  area: RefObject<HTMLTextAreaElement | null>;
}) {
  const user = useSafeUser();
  const [at, setAt] = useState<{ start: number; query: string } | null>(null);
  const [active, setActive] = useState(0);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const load = useMentionPeople(projectId, orderId);
  const people = (load?.people ?? []).filter((p) => p.id !== user?.id);
  const canAll = !!load?.canMentionAll;
  const rows: Row[] = at ? [...filterPeople(people, at.query), ...(canAll && 'all'.startsWith(at.query.toLowerCase()) ? [{ id: ALL_ID, name: 'all', role: null } as const] : [])] : [];
  const open = !!at && at.start !== closedAt && rows.length > 0;

  const track = (value: string, caret: number) => {
    const q = activeQuery(value, caret);
    setAt(q);
    setActive(0);
    if (!q || q.start !== closedAt) setClosedAt(null);
  };

  const pick = (row: Row) => {
    if (!at) return;
    const next = insertMention(text, at, row.name);
    setText(next.text);
    setAt(null);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  /** True when the key was the picker's. */
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!open) return false;
    const n = rows.length;
    if (e.key === 'ArrowDown') setActive((a) => (a + 1) % n);
    else if (e.key === 'ArrowUp') setActive((a) => (a - 1 + n) % n);
    else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') pick(rows[Math.min(active, n - 1)]);
    else if (e.key === 'Escape') setClosedAt(at?.start ?? null);
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };

  /** The @ button: puts an @ at the caret and opens the list. */
  const start = () => {
    const el = area.current;
    const caret = el ? el.selectionStart : text.length;
    const before = text.slice(0, caret);
    const add = before && !/\s$/.test(before) ? ' @' : '@';
    const value = before + add + text.slice(caret);
    const pos = caret + add.length;
    setText(value);
    track(value, pos);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(pos, pos);
    });
  };

  const named = namedIn(text, people, canAll);
  return {
    enabled: !!projectId,
    open,
    rows,
    active,
    pick,
    track,
    onKeyDown,
    start,
    named,
    toSend: (value: string) => (projectId ? toTokens(value, people, canAll) : value),
  };
}

export type MentionPicker = ReturnType<typeof useMentionPicker>;

export function MentionList({ picker }: { picker: MentionPicker }) {
  if (!picker.open) return null;
  return (
    <div
      role="listbox"
      id="mention-list"
      aria-label="People on this order"
      className="absolute bottom-full left-0 z-30 mb-2 max-h-[min(360px,55dvh)] w-[340px] max-w-full overflow-y-auto rounded-xl border border-line bg-card py-2"
    >
      <p className="px-4 pb-1 text-xs font-semibold text-ink-2">People on this order</p>
      {picker.rows.map((r, i) => {
        const all = r.id === ALL_ID;
        return (
          <div
            key={r.id}
            role="option"
            aria-selected={i === picker.active}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => picker.pick(r)}
            className={cn('flex min-h-10 cursor-pointer items-center gap-3 px-4 py-1.5', all && 'mt-1 border-t border-line pt-2', i === picker.active ? 'bg-subtle' : 'hover:bg-subtle')}
          >
            <span
              aria-hidden
              className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold', all ? 'rounded-md bg-amber text-amber-ink' : avatarTint(r.name))}
            >
              {all ? '@' : initialsOf(r.name).slice(0, 1)}
            </span>
            <span className="min-w-0 flex-1 truncate text-[15px] text-ink">{all ? '@all' : r.name}</span>
            <span className="shrink-0 text-[13px] text-ink-2">{all ? 'Everyone on this order' : ROLE_LABEL[(r as MentionPerson).role]}</span>
          </div>
        );
      })}
    </div>
  );
}

export function MentionButton({ picker }: { picker: MentionPicker }) {
  if (!picker.enabled) return null;
  return (
    <button
      type="button"
      aria-label="Mention someone"
      title="Mention someone"
      onClick={picker.start}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-lg font-semibold text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
    >
      @
    </button>
  );
}

/** The people the text names, as pills under the box. */
export function MentionNamed({ picker }: { picker: MentionPicker }) {
  if (!picker.named.length) return null;
  return (
    <p aria-label="Mentioned" className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-2">
      Mentioning
      {picker.named.map((n) => (
        <span key={n.id} className={PILL}>
          @{n.name}
        </span>
      ))}
    </p>
  );
}

/** The mentions an edit box names, as the same green pills as in the message box. */
export function EditMentions({ text, mentions }: { text: string; mentions?: ItemMention[] }) {
  const named = namedInEdit(text, mentions);
  if (!named.length) return null;
  return (
    <p aria-label="Mentioned" className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-2">
      Mentioning
      {named.map((n) => (
        <span key={n.id} data-mention={n.id} className={PILL}>
          @{n.name}
        </span>
      ))}
    </p>
  );
}

/** The signed-in user, or null outside the session provider (tests, previews). */
function useSafeUser() {
  try {
    return useSession().user ?? null;
  } catch {
    return null;
  }
}
