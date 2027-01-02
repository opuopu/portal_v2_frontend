'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

// Order-thread @mentions. The text keeps a mention as `<@USER_ID>` or `<@all>`; the box shows "@Name" while writing.

export type MentionRole = 'MEMBER' | 'LEAD' | 'MANAGER' | 'SALES' | 'SALES_LEAD' | 'SUPER_ADMIN';
export type MentionPerson = { id: string; name: string; role: MentionRole };
export type ItemMention = { id: string; name: string; onOrder: boolean };
export type MentionPeople = { people: MentionPerson[]; canMentionAll: boolean };

export const ROLE_LABEL: Record<MentionRole, string> = {
  MEMBER: 'Member',
  LEAD: 'Lead',
  MANAGER: 'Manager',
  SALES: 'Sales',
  SALES_LEAD: 'Sales Lead',
  SUPER_ADMIN: 'Super Admin',
};

export const ALL_ID = 'all';
const TOKEN_RE = /<@([A-Za-z0-9_-]+)>/g;

export type MentionPart =
  | { kind: 'text'; text: string }
  | { kind: 'all' }
  | { kind: 'person'; id: string; name: string; onOrder: boolean }
  /** An id the message does not name: shown as plain text, never an error. */
  | { kind: 'unknown'; id: string };

export function splitMentions(text: string, mentions: ItemMention[] = []): MentionPart[] {
  const byId = new Map(mentions.map((m) => [m.id, m]));
  const out: MentionPart[] = [];
  let from = 0;
  for (const m of text.matchAll(TOKEN_RE)) {
    if (m.index > from) out.push({ kind: 'text', text: text.slice(from, m.index) });
    const id = m[1];
    const who = byId.get(id);
    out.push(id === ALL_ID ? { kind: 'all' } : who ? { kind: 'person', id, name: who.name, onOrder: who.onOrder } : { kind: 'unknown', id });
    from = m.index + m[0].length;
  }
  if (from < text.length) out.push({ kind: 'text', text: text.slice(from) });
  return out;
}

export const hasTokens = (text: string) => /<@[A-Za-z0-9_-]+>/.test(text);

/** The text with every mention as "@Name": for quotes, previews, copy and the Messages list. */
export function plainMentions(text: string, mentions: ItemMention[] = []): string {
  if (!hasTokens(text)) return text;
  return splitMentions(text, mentions)
    .map((p) => (p.kind === 'text' ? p.text : p.kind === 'all' ? '@all' : p.kind === 'person' ? `@${p.name}` : '@someone'))
    .join('');
}

/** "@Name" in the box becomes `<@id>` on send. Longer names first, so "@Md. Adil khan" wins over "@Md.". */
export function toTokens(text: string, people: { id: string; name: string }[], allowAll: boolean): string {
  const list = [...people].filter((p) => p.name.trim()).sort((a, b) => b.name.length - a.name.length);
  let out = text;
  for (const p of list) {
    const esc = p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`(^|[^\\w<])@${esc}(?![\\w])`, 'g'), (_, pre: string) => `${pre}<@${p.id}>`);
  }
  if (allowAll) out = out.replace(/(^|[^\w<])@all(?![\w])/g, (_, pre: string) => `${pre}<@${ALL_ID}>`);
  return out;
}

/** The people the box currently names, in the order of the list. */
export function namedIn(text: string, people: MentionPerson[], allowAll: boolean): { id: string; name: string }[] {
  const tokens = toTokens(text, people, allowAll);
  const ids = new Set([...tokens.matchAll(TOKEN_RE)].map((m) => m[1]));
  const out = people.filter((p) => ids.has(p.id)).map((p) => ({ id: p.id, name: p.name }));
  if (ids.has(ALL_ID)) out.push({ id: ALL_ID, name: 'all' });
  return out;
}

/** The "@..." being typed just before the caret, or null. Up to three words, so "Md. Tau" still filters. */
export function activeQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|\s)@([^\s@<>]{0,30}(?: [^\s@<>]{1,30}){0,2})$/.exec(before);
  if (!m) return null;
  return { start: caret - m[2].length - 1, query: m[2] };
}

export function filterPeople(people: MentionPerson[], query: string): MentionPerson[] {
  const q = query.trim().toLowerCase();
  if (!q) return people;
  return people.filter((p) => p.name.toLowerCase().includes(q));
}

/** Puts "@Name " in place of the "@query" that was being typed; returns the new text and caret. */
export function insertMention(text: string, at: { start: number; query: string }, name: string): { text: string; caret: number } {
  const end = at.start + 1 + at.query.length;
  const add = `@${name} `;
  const rest = text.slice(end).replace(/^ /, '');
  return { text: text.slice(0, at.start) + add + rest, caret: at.start + add.length };
}

/** Loaded once per order and kept for a minute; no query client needed, so the box also works on its own. */
const cache = new Map<string, { at: number; data: MentionPeople }>();
const CACHE_MS = 60_000;

export function useMentionPeople(projectId: string | undefined, orderId: string): MentionPeople | null {
  const key = projectId ? `${projectId}:${orderId}` : '';
  const [state, setState] = useState<{ key: string; data: MentionPeople } | null>(() => {
    const hit = key ? cache.get(key) : undefined;
    return hit && Date.now() - hit.at < CACHE_MS ? { key, data: hit.data } : null;
  });
  useEffect(() => {
    if (!key || !projectId) return;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return;
    let live = true;
    api.request<MentionPeople>(`/work/projects/${encodeURIComponent(projectId)}/mention-people?orderId=${encodeURIComponent(orderId)}`).then(
      (data) => {
        const clean: MentionPeople = { people: Array.isArray(data?.people) ? data.people : [], canMentionAll: !!data?.canMentionAll };
        cache.set(key, { at: Date.now(), data: clean });
        if (live) setState({ key, data: clean });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [key, projectId, orderId]);
  if (state && state.key === key) return state.data;
  const hit = key ? cache.get(key) : undefined;
  return hit ? hit.data : null;
}

/** For tests. */
export const clearMentionCache = () => cache.clear();

/** Edit box text: each mention as "@Name" (an id the message does not name stays as its token, so it is kept). */
export function toEditText(body: string, mentions: ItemMention[] = []): string {
  if (!hasTokens(body)) return body;
  return splitMentions(body, mentions)
    .map((p) => (p.kind === 'text' ? p.text : p.kind === 'all' ? '@all' : p.kind === 'person' ? `@${p.name}` : `<@${p.id}>`))
    .join('');
}

/** Back to tokens on save: the same ids, also for people no longer on the order. */
export function fromEditText(text: string, mentions: ItemMention[] = [], hadAll = false): string {
  return toTokens(text, mentions, hadAll || /<@all>/.test(text));
}

/** Where the names (and "all") appear as "@Name" in a box's text, as [start, end) ranges. Longer names first. */
export function mentionRanges(text: string, names: string[]): [number, number][] {
  const list = [...new Set(names.filter((n) => n.trim()))].sort((a, b) => b.length - a.length);
  const out: [number, number][] = [];
  for (const name of list) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const m of text.matchAll(new RegExp(`(^|[^\\w<])@${esc}(?![\\w])`, 'g'))) {
      const start = m.index + m[1].length;
      const end = start + name.length + 1;
      if (!out.some(([a, b]) => start < b && end > a)) out.push([start, end]);
    }
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Backspace at the end of (or inside) a mention: the text without the whole "@Name", and the caret. */
export function backspaceMention(text: string, caret: number, names: string[]): { text: string; caret: number } | null {
  const hit = mentionRanges(text, names).find(([a, b]) => caret > a && caret <= b);
  return hit ? { text: text.slice(0, hit[0]) + text.slice(hit[1]), caret: hit[0] } : null;
}
