'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Input } from '@/components/ui/input';
import { usePeopleSearch } from '@/lib/chat/hooks';
import { MIN_QUERY, useChatSearch, useDebounced, type MessageHit, type SearchFilters, type SnippetPart } from '@/lib/chat/search';
import type { PersonHit } from '@/lib/chat/types';
import { formatListTime } from '@/lib/chat/format';

/** A snippet as text with the matched words marked. It is data from the server, never HTML. */
export function Snippet({ parts }: { parts: SnippetPart[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.match ? (
          <mark key={i} className="bg-accent-soft text-foreground">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

const nameOf = (h: MessageHit) => h.conversationName ?? 'Chat';

type Props = { q: string; openId: string | null; onDone: () => void };

/** Results for the search box in the chat sidebar: groups and messages, with filters. People are only picked as a sender filter (ADR 0030). */
export function SearchPanel({ q, openId, onDone }: Props) {
  const router = useRouter();
  const debounced = useDebounced(q);
  const [inChat, setInChat] = useState(false);
  const [hasFile, setHasFile] = useState(false);
  const [mentionsMe, setMentionsMe] = useState(false);
  const [after, setAfter] = useState('');
  const [before, setBefore] = useState('');
  const [from, setFrom] = useState<PersonHit | null>(null);
  const [picking, setPicking] = useState(false);
  const [fromQ, setFromQ] = useState('');
  const [limit, setLimit] = useState(20);

  const filters: SearchFilters = {
    ...(inChat && openId ? { inId: openId } : {}),
    ...(from ? { fromId: from.id } : {}),
    ...(hasFile ? { hasFile: true } : {}),
    ...(mentionsMe ? { mentionsMe: true } : {}),
    ...(after ? { after } : {}),
    ...(before ? { before } : {}),
  };
  const filtered = Object.keys(filters).length > 0;
  const res = useChatSearch(debounced, 'all', filters, limit);
  const fromResults = usePeopleSearch(picking ? fromQ : '');

  const go = (path: string) => {
    onDone();
    router.push(path);
  };

  const waiting = q.trim().length >= MIN_QUERY && debounced.trim() !== q.trim();
  const data = res.data;
  const nothing = data && data.groups.length + data.messages.length === 0;

  return (
    <div className="flex h-full flex-col" aria-label="Search results" role="region">
      <details className="border-b border-line px-3 py-2 text-sm" open={filtered}>
        <summary className="cursor-pointer focus-visible:outline-2 focus-visible:outline-ring">Filters{filtered ? ' (on)' : ''}</summary>
        <div className="mt-2 space-y-2">
          {openId && (
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={inChat} onChange={(e) => setInChat(e.target.checked)} /> Only in the open chat
            </label>
          )}
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={hasFile} onChange={(e) => setHasFile(e.target.checked)} /> Has a file
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={mentionsMe} onChange={(e) => setMentionsMe(e.target.checked)} /> Mentions me
          </label>
          <div className="flex gap-2">
            <label className="flex-1">
              <span className="block text-xs text-muted-foreground">From date</span>
              <Input placeholder="Pick a date" type="date" value={after} onChange={(e) => setAfter(e.target.value)} />
            </label>
            <label className="flex-1">
              <span className="block text-xs text-muted-foreground">To date</span>
              <Input placeholder="Pick a date" type="date" value={before} onChange={(e) => setBefore(e.target.value)} />
            </label>
          </div>
          <div>
            {from ? (
              <p className="flex items-center gap-2">
                Sent by {from.fullName}
                <button type="button" aria-label="Clear sender" className="px-1 text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setFrom(null)}>
                  ×
                </button>
              </p>
            ) : picking ? (
              <div className="space-y-1">
                <Input aria-label="Find the sender" autoFocus value={fromQ} onChange={(e) => setFromQ(e.target.value)} placeholder="Name of the sender" />
                <ul>
                  {(fromResults.data ?? []).map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        className="block w-full px-2 py-1 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring"
                        onClick={() => {
                          setFrom(p);
                          setPicking(false);
                          setFromQ('');
                        }}
                      >
                        {p.fullName}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <button type="button" className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setPicking(true)}>
                Only from one person
              </button>
            )}
          </div>
        </div>
      </details>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {q.trim().length < MIN_QUERY ? (
          <p className="p-4 text-sm text-muted-foreground">Type at least 2 letters to search groups and messages.</p>
        ) : res.isError ? (
          <p role="alert" className="p-4 text-sm text-late-text">
            Search did not work. Try again in a moment.
          </p>
        ) : res.isLoading || waiting ? (
          <p className="p-4 text-sm text-muted-foreground">Searching…</p>
        ) : nothing ? (
          <p className="p-4 text-sm text-muted-foreground">Nothing found for “{debounced.trim()}”. Check the spelling or loosen the filters.</p>
        ) : (
          <div aria-live="polite">
            {data && data.groups.length > 0 && (
              <section aria-label="Groups">
                <h2 className="px-4 pt-3 text-xs font-medium uppercase text-muted-foreground">Groups</h2>
                <ul>
                  {data.groups.map((g) => (
                    <li key={g.id}>
                      <button type="button" className="flex w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => go(`/chat/${g.id}`)}>
                        <span className="truncate">{g.name}</span>
                        {g.isArchived && <span className="text-xs text-muted-foreground">Archived</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {data && data.messages.length > 0 && (
              <section aria-label="Messages">
                <h2 className="px-4 pt-3 text-xs font-medium uppercase text-muted-foreground">Messages</h2>
                <ul>
                  {data.messages.map((m) => (
                    <li key={m.messageId} className="border-b border-line last:border-b-0">
                      <button type="button" className="block w-full px-4 py-2 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => go(`/chat/${m.conversationId}?m=${m.messageId}`)}>
                        <span className="flex items-baseline justify-between gap-2 text-xs text-ink-2">
                          <span className="truncate">
                            {nameOf(m)} · {m.sender.fullName}
                            {m.isArchived ? ' · Archived' : ''}
                          </span>
                          <span className="shrink-0">{formatListTime(m.createdAt)}</span>
                        </span>
                        <span className="block text-sm">
                          <Snippet parts={m.snippet} />
                          {m.hasFile && <span className="ml-1 text-xs text-muted-foreground">(file)</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {data.hasMoreMessages && limit < 50 && (
                  <div className="p-3 text-center">
                    <button type="button" className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setLimit(50)}>
                      Show more messages
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
