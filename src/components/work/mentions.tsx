'use client';

import { useCallback, useEffect, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { LinkifiedText } from '@/components/ui/linkified-text';
import { avatarTint, initialsOf } from '@/components/ui/display';
import { useSession } from '@/lib/auth/session';
import { cn } from '@/lib/utils';
import {
  ALL_ID,
  ROLE_LABEL,
  activeQuery,
  backspaceMention,
  mentionRanges,
  filterPeople,
  insertMention,
  namedIn,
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
  const names = [...people.map((p) => p.name), ...(canAll ? ['all'] : [])];
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    // Also while the list is open: "@Name" typed or backed into is still a query, and must go in one step.
    if (onMentionBackspace(e, names, setText)) {
      setAt(null);
      return true;
    }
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
    names,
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

/**
 * Drawn over a message box: every "@Name" as the bold chip, everything else see-through, so the textarea and all it
 * does stay as they are. The chip's background also hides the spell-check line under a name. `pad` must match the
 * textarea's padding and font classes. A text stroke makes it bold without changing the width, so the caret stays put.
 */
export function MentionOverlay({ text, names, area, pad }: { text: string; names: string[]; area: RefObject<HTMLTextAreaElement | null>; pad: string }) {
  const [top, setTop] = useState(0);
  // The textarea's scrollbar narrows its lines; the overlay must wrap at the same width.
  const [bar, setBar] = useState(0);
  const sync = useCallback(() => {
    const el = area.current;
    if (!el) return;
    const s = getComputedStyle(el);
    setTop(el.scrollTop);
    setBar(Math.max(0, el.offsetWidth - el.clientWidth - (parseFloat(s.borderLeftWidth) || 0) - (parseFloat(s.borderRightWidth) || 0)));
  }, [area]);
  useEffect(sync, [sync, text]);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.addEventListener('scroll', sync);
    window.addEventListener('resize', sync);
    return () => {
      el.removeEventListener('scroll', sync);
      window.removeEventListener('resize', sync);
    };
  }, [area, sync]);
  const ranges = mentionRanges(text, names);
  if (!ranges.length) return null;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const [a, b] of ranges) {
    if (a > from) parts.push(text.slice(from, a));
    parts.push(
      <span key={a} data-mention-chip className={BOX_CHIP}>
        {text.slice(a, b)}
      </span>,
    );
    from = b;
  }
  parts.push(`${text.slice(from)}\u200b`);
  return (
    <div aria-hidden data-mention-overlay className={cn('pointer-events-none absolute inset-0 overflow-hidden rounded-lg border border-transparent whitespace-pre-wrap text-transparent [overflow-wrap:break-word]', pad, PHONE_TEXT)} style={{ right: bar }}>
      <div style={{ transform: `translateY(${-top}px)` }}>{parts}</div>
    </div>
  );
}

// globals.css makes phone textareas 16px, so the overlay must be too.
const PHONE_TEXT = 'max-[861px]:text-[16px]';
const BOX_CHIP = 'rounded-[4px] bg-[var(--mention-pill)] text-[var(--mention-pill-ink)] shadow-[0_0_0_2px_var(--mention-pill)] [-webkit-text-stroke:0.4px_currentColor]';

/** Backspace at the end of or inside a mention takes the whole "@Name". True when it did. */
export function onMentionBackspace(e: KeyboardEvent<HTMLTextAreaElement>, names: string[], setText: (t: string) => void): boolean {
  if (e.key !== 'Backspace' || e.altKey || e.ctrlKey || e.metaKey) return false;
  const el = e.currentTarget;
  if (el.selectionStart !== el.selectionEnd) return false;
  const next = backspaceMention(el.value, el.selectionStart, names);
  if (!next) return false;
  e.preventDefault();
  setText(next.text);
  requestAnimationFrame(() => el.setSelectionRange(next.caret, next.caret));
  return true;
}

/** The signed-in user, or null outside the session provider (tests, previews). */
function useSafeUser() {
  try {
    return useSession().user ?? null;
  } catch {
    return null;
  }
}
