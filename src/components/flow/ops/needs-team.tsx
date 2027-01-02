'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { AlertTriangle, Check, Star, UserPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { SearchInput, Select } from '@/components/ui/controls';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useAssignTeam, useSheetTeam, useTeamChoices } from '@/lib/flow/api';
import type { AssignTeamCard, ProjectType, SheetTeam, TeamChoice } from '@/lib/flow/types';
import { formatDay } from '@/lib/ops/team';
import { isKept, KEPT_NOTE, saveTeamsLabel } from '../order/dialogs';
import { DueCell, EmptyState, orderHref } from '../parts';
import { errText } from './shared';

// "Needs a team" on the Operations Manager's Assign page: one row per order, Choose team opens the modal.

/** Under 640 px each order is a stacked card instead of a table row (no matchMedia, as in tests: the table). */
export const useNarrow = () => {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return narrow;
};

/** How long the reminder after a save stays. */
export const REMINDER_MS = 6000;
/** How long a saved row shows its teams before it leaves the table. */
export const DONE_MS = 1500;

/** The Why text with the quoted sheet text, or the team after "last order by", in a grey chip. */
export function WhyText({ text }: { text: string }) {
  const parts = text.split(/("[^"]*")/);
  return (
    <>
      {parts.map((p, i) => {
        if (/^"[^"]*"$/.test(p))
          return (
            <span key={i} className="f-chip mx-0.5">
              {p}
            </span>
          );
        const m = p.match(/^(.*last order by )(.+)$/);
        return m ? (
          <span key={i}>
            {m[1]}
            <span className="f-chip">{m[2]}</span>
          </span>
        ) : (
          <span key={i}>{p}</span>
        );
      })}
    </>
  );
}

/** What the table shows when an order came without `why` (older server). */
function whyOf(c: AssignTeamCard): string {
  if (c.why) return c.why;
  const base = c.deliveredBy ? `Sheet says "${c.deliveredBy}", not a portal team` : 'Delivered By is empty';
  return c.earlierTeam ? `${base} · repeat client, last order by ${c.earlierTeam.name}` : base;
}

/** What a saved team means for the KAM sheet, for the reminder. */
export type Saved = { main: string; matchesSheet: boolean; sheetRow: number | null; /** Every saved team, the main one first. */ names: string[] };

export function reminderText(s: Saved): { lead: string; rest: ReactNode } {
  if (s.matchesSheet) return { lead: 'Team assigned.', rest: 'Matches the KAM sheet.' };
  return {
    lead: 'Team assigned.',
    rest: (
      <>
        Don&apos;t leave the KAM sheet blank: update <b>{s.main}</b> in Delivered By{s.sheetRow != null ? ` (row ${s.sheetRow})` : ''}.
      </>
    ),
  };
}

/** The table of open orders with no team, and the modal and reminder that go with it. */
export function NeedsTeam({
  cards,
  total,
  action,
  types,
  onChanged,
}: {
  cards: AssignTeamCard[];
  /** Every open order with no team, also those not in `cards`. */
  total: number;
  /** The link on the right of the heading. */
  action?: ReactNode;
  types: ProjectType[];
  /** Reload the overview. */
  onChanged: () => void;
}) {
  const [open, setOpen] = useState<AssignTeamCard | null>(null);
  const [gone, setGone] = useState<string[]>([]);
  const [done, setDone] = useState<Record<string, string[]>>({});
  const [saved, setSaved] = useState<Saved | null>(null);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), REMINDER_MS);
    return () => clearTimeout(t);
  }, [saved]);
  const rows = cards.filter((c) => !gone.includes(c.orderId));
  // A row that left here may still be in the overview until it reloads.
  const count = Math.max(0, total - cards.filter((c) => gone.includes(c.orderId) || done[c.orderId]).length);
  const drop = (orderId: string) => {
    setGone((g) => (g.includes(orderId) ? g : [...g, orderId]));
    onChanged();
  };
  const saveDone = (orderId: string, names: string[]) => {
    setDone((d) => ({ ...d, [orderId]: names }));
    setTimeout(() => drop(orderId), DONE_MS);
  };
  const narrow = useNarrow();
  // The right-hand cell of a row, and the bottom of a card: the saved teams, or Choose team.
  const pick = (c: AssignTeamCard) =>
    done[c.orderId] ? (
      <span role="status" className="f-chip G gap-1 whitespace-normal rounded-full px-3 py-1 text-right">
        <Check aria-hidden className="h-3.5 w-3.5 shrink-0" />
        {done[c.orderId].join(', ')}
      </span>
    ) : (
      <Button type="button" size="sm" onClick={() => setOpen(c)}>
        <UserPlus aria-hidden className="h-4 w-4" />
        Choose team
      </Button>
    );

  return (
    <section aria-label="Needs a team" className="f-box">
      <header>
        <h2>
          Needs a team
          <span className="f-chip Y ml-2.5 rounded-full">{count}</span>
        </h2>
        {action}
      </header>
      <p className="mb-3 text-sm text-ink-2">Orders from the KAM sheet that have no team yet.</p>
      {rows.length === 0 ? (
        <EmptyState title="Every order has a team" />
      ) : narrow ? (
        <ul aria-label="Needs a team" className="divide-y divide-line border-t border-line">
          {rows.map((c) => (
            <li key={c.orderId} className={cn('flex flex-col gap-1 py-3 text-sm', done[c.orderId] && 'bg-wash')}>
              <p className="min-w-0 break-words">
                <Link href={orderHref(c)} className="f-name">
                  {c.client}
                </Link>{' '}
                <span className="text-ink-2">{c.orderNumber ?? 'No order number'}</span>
              </p>
              <p className="break-words">{[c.service, c.profile].filter(Boolean).join(' · ')}</p>
              <p className="flex flex-wrap items-center gap-x-1 text-ink-2">
                {c.orderDate ? formatDay(c.orderDate) : 'No date'} ·
                <DueCell dueAt={c.dueAt} overdue={c.overdue} />
              </p>
              <p className="text-xs text-ink-2">
                <WhyText text={whyOf(c)} />
              </p>
              <div className="mt-2 [&>button]:w-full">{pick(c)}</div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="f-scroll relative">
          <table aria-label="Needs a team" className="f-table min-w-[880px]">
            <thead>
              <tr>
                {['Client', 'Service', 'Profile', 'Order date', 'Due', 'Why'].map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
                <th scope="col">
                  <span className="sr-only">Choose team</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.orderId} className={done[c.orderId] ? 'bg-wash' : undefined}>
                  <td>
                    <Link href={orderHref(c)} className="f-name">
                      {c.client}
                    </Link>
                    <small className="f-small block">{[c.orderNumber ?? 'No order number', c.phase].filter(Boolean).join(' · ')}</small>
                  </td>
                  <td>{c.service}</td>
                  <td>{c.profile}</td>
                  <td className="whitespace-nowrap">{c.orderDate ? formatDay(c.orderDate) : <span className="text-ink-3">No date</span>}</td>
                  <td>
                    <DueCell dueAt={c.dueAt} overdue={c.overdue} />
                  </td>
                  <td className="text-sm text-ink-2">
                    <WhyText text={whyOf(c)} />
                  </td>
                  <td className="text-right">{pick(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && (
        <ChooseTeamModal
          key={open.orderId}
          card={open}
          types={types}
          onClose={() => setOpen(null)}
          onSaved={(s) => {
            setOpen(null);
            setSaved(s);
            saveDone(open.orderId, s.names);
          }}
          onGone={() => drop(open.orderId)}
        />
      )}
      {saved && <Reminder saved={saved} onClose={() => setSaved(null)} />}
    </section>
  );
}

function Reminder({ saved, onClose }: { saved: Saved; onClose: () => void }) {
  const t = reminderText(saved);
  return (
    <div className="fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
      <div role="status" className="flex max-w-[560px] items-start gap-3 rounded-xl border border-chip-warn-ink/20 bg-chip-warn-bg px-4 py-3 text-sm text-chip-warn-ink shadow-md">
        <p className="min-w-0">
          <b>{t.lead}</b> {t.rest}
        </p>
        <button type="button" aria-label="Close" onClick={onClose} className="-my-1 -mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-chip-warn-ink/10">
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/** A box under the list: red (bold, with ⚠), green (with ✓) or a grey note. */
function Line({ tone, children }: { tone: 'red' | 'green'; children: ReactNode }) {
  if (tone === 'red')
    return (
      <p role="alert" className="mt-3 flex gap-2 rounded-lg border border-late/30 bg-late-tint px-3.5 py-2.5 text-sm font-semibold text-late-text">
        <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{children}</span>
      </p>
    );
  return (
    <p className="mt-3 flex gap-2 rounded-lg bg-brand-soft px-3.5 py-2.5 text-sm text-done-text">
      <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** The ids ticked when the modal opens, from what the sheet says. */
function firstTicks(sheet: SheetTeam, teams: TeamChoice[]): string[] {
  const has = (id?: string) => !!id && teams.some((t) => t.id === id);
  // 'other' is another Manager's team: it is picked like any team (ADR 0157).
  if ((sheet.match === 'own' || sheet.match === 'other') && has(sheet.team?.id)) return [sheet.team!.id];
  if (sheet.match === 'unknown' && has(sheet.closest?.id)) return [sheet.closest!.id];
  return [];
}

/** Choose team: any Operation team, the first ticked is Main; Delivered By is read again from the sheet. */
export function ChooseTeamModal({ card, types, onClose, onSaved, onGone }: { card: AssignTeamCard; types: ProjectType[]; onClose: () => void; onSaved: (s: Saved) => void; /** The order got a team meanwhile. */ onGone: () => void }) {
  const teams = useTeamChoices(card.orderId);
  const sheetQ = useSheetTeam(card.orderId);
  const assign = useAssignTeam();
  const [typeId, setTypeId] = useState(card.projectTypeId ?? '');
  const [find, setFind] = useState('');
  const [changed, setTicked] = useState<string[] | null>(null);
  const [taken, setTaken] = useState<string | null>(null);

  // The sheet could not be read: the last sync's value, never a blocked modal.
  const sheet: SheetTeam | undefined = sheetQ.data
    ? sheetQ.data
    : sheetQ.isError
      ? { source: 'lastSync', text: card.deliveredBy, sheetRow: card.sheetRow ?? null, match: card.deliveredBy ? 'unknown' : 'empty', team: null, manager: null, closest: null }
      : undefined;
  const list = teams.data ?? [];
  const ids = new Set(list.map((t) => t.id));
  // Teams already on the project that the caller may not remove are always sent, after the caller's own picks.
  const kept = list.filter(isKept).map((t) => t.id);
  const chosen = (changed ?? (sheet ? firstTicks(sheet, list) : [])).filter((id) => ids.has(id));
  const ticked = [...chosen.filter((id) => !kept.includes(id)), ...kept];
  const mainId = ticked[0];
  const main = list.find((t) => t.id === mainId);

  const sheetTeamId = sheet?.match === 'own' || sheet?.match === 'other' ? sheet.team?.id : undefined;
  const suggestedId = [sheetTeamId, sheet?.match === 'unknown' ? sheet.closest?.id : undefined, card.earlierTeam?.id].find(
    (id) => !!id && ids.has(id),
  );
  const suggested = list.find((t) => t.id === suggestedId);
  const shown = [...(suggested ? [suggested] : []), ...list.filter((t) => t.id !== suggestedId)].filter((t) => t.name.toLowerCase().includes(find.trim().toLowerCase()));

  const canSave = !!sheet && ticked.length > 0 && !taken && !assign.isPending;

  const toggle = (id: string, on: boolean) => setTicked(on ? [...chosen, id] : chosen.filter((x) => x !== id));

  const submit = () => {
    if (!main) return;
    assign.mutate(
      { orderId: card.orderId, teamIds: ticked, ...(typeId ? { projectTypeId: typeId } : {}), expectNoTeam: true },
      {
        onSuccess: () =>
          onSaved({
            main: main.name,
            matchesSheet: !!sheetTeamId && sheetTeamId === main.id,
            sheetRow: sheet?.sheetRow ?? card.sheetRow ?? null,
            names: ticked.map((id) => list.find((t) => t.id === id)?.name ?? '').filter(Boolean),
          }),
        onError: (e) => {
          if (e instanceof ApiError && e.status === 409) {
            setTaken(errText(e));
            onGone();
          }
        },
      },
    );
  };

  return (
    <Dialog title="Choose team" subtitle={[card.client, card.orderNumber, card.service].filter(Boolean).join(' · ')} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="choose-type" className="f-small">
            Project type
          </label>
          <Select id="choose-type" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <option value="">Not set</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="choose-find" className="f-small">
            Find a team
          </label>
          <SearchInput id="choose-find" placeholder="Type a team name" value={find} onChange={(e) => setFind(e.target.value)} onClear={() => setFind('')} />
        </div>
      </div>

      {suggested && (
        <p className="mt-3 flex gap-2 rounded-lg bg-brand-soft px-3.5 py-2.5 text-sm text-done-text">
          <Star aria-hidden className="mt-0.5 h-4 w-4 shrink-0 fill-current" />
          <span>
            Suggested: <b>{suggested.name}</b> <span className="text-ink-2">({sheetTeamId && !card.deliveredBy ? 'Delivered By was empty at the last sync' : whyOf(card)})</span>
          </span>
        </p>
      )}

      <div className="mt-3">
        {teams.isPending && <p className="text-sm text-ink-2">Loading…</p>}
        {teams.isError && (
          <p role="alert" className="text-sm text-late">
            {errText(teams.error)}
          </p>
        )}
        {teams.data && list.length === 0 && <p className="text-sm text-ink-2">This service line has no team yet.</p>}
        {list.length > 0 && (
          <fieldset>
            <legend className="sr-only">Teams</legend>
            <div className="max-h-[min(320px,38dvh)] divide-y divide-line overflow-y-auto rounded-lg border border-line">
              {shown.length === 0 && <p className="px-3.5 py-3 text-sm text-ink-2">No team matches “{find.trim()}”.</p>}
              {shown.map((t) => {
                const on = ticked.includes(t.id);
                return (
                  <label key={t.id} className={`flex min-h-[52px] cursor-pointer items-center gap-3 px-3.5 py-2.5 ${on ? 'bg-mint' : 'hover:bg-wash'}`}>
                    <input type="checkbox" aria-label={t.name} className="h-4 w-4 shrink-0 accent-[var(--brand)]" checked={on} disabled={isKept(t)} onChange={(e) => toggle(t.id, e.target.checked)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        {t.name}
                        {t.id === mainId && <span className="rounded-full bg-brand px-2 py-px text-[12px] font-medium text-primary-foreground">Main</span>}
                      </span>
                      <small className="f-small block">{t.leader ? `Leader: ${t.leader}` : on ? 'No leader yet: the Operations Manager adds the members.' : 'No leader yet'}</small>
                      {isKept(t) && <small className="f-small block">{KEPT_NOTE}</small>}
                    </span>
                    {t.id === suggestedId && <span className="shrink-0 text-[13px] font-medium text-done-text">Suggested</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
      </div>

      {!sheet && <p className="mt-3 text-sm text-ink-2">Reading the KAM sheet…</p>}
      {sheet && <SheetLine sheet={sheet} main={main} />}
      {sheet?.source === 'lastSync' && <p className="f-small mt-2 text-ink-3">Couldn&apos;t read the KAM sheet just now; showing the last sync.</p>}
      {taken && <Line tone="red">{taken}</Line>}
      {assign.isError && !taken && (
        <p role="alert" className="mt-3 text-sm text-late">
          {errText(assign.error)}
        </p>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <p className="f-small min-w-0 flex-1 text-ink-2">Each chosen team&apos;s leader gets the project and adds their own members.</p>
        <Button type="button" disabled={!canSave} onClick={submit}>
          {assign.isPending ? 'Saving…' : ticked.length ? saveTeamsLabel(ticked.length) : 'Save'}
        </Button>
      </div>
    </Dialog>
  );
}

/** The red or green line that says what the KAM sheet's Delivered By means for this choice. */
function SheetLine({ sheet, main }: { sheet: SheetTeam; main?: TeamChoice }) {
  if (sheet.match === 'empty')
    return <Line tone="red">Delivered By is empty in the KAM sheet. The first team you tick is the main team. Update it in the KAM sheet&apos;s Delivered By column.</Line>;
  if (sheet.match === 'other' && !main)
    return (
      <Line tone="red">
        The KAM sheet says {sheet.team?.name ?? sheet.text}, which belongs to {sheet.manager ?? 'another manager'}. The first team you tick is the main team.
      </Line>
    );
  if (sheet.match === 'unknown')
    return (
      <Line tone="red">
        The KAM sheet says &quot;{sheet.text}&quot;, which is not a portal team. Update Delivered By to the exact name{sheet.closest ? `: ${sheet.closest.name}` : ''}.
      </Line>
    );
  const name = sheet.team?.name ?? sheet.text ?? '';
  if (!main) return null;
  if (main.id === sheet.team?.id)
    return (
      <Line tone="green">
        The KAM sheet already says <b>{name}</b>. It is ticked as the main team.
      </Line>
    );
  return (
    <Line tone="red">
      Main differs from the KAM sheet ({name}). Update Delivered By to {main.name}.
    </Line>
  );
}
