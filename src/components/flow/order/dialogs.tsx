'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Chip } from '@/components/ui/display';
import { useTurnDone } from '@/components/work/ops-header';
import { QC_TICKS, QC_TICK_LABEL, type QcAction, type QcTick } from '@/components/work/work-composer';
import { teamGroups, useAssignTeam, useTeamChoices } from '@/lib/flow/api';
import type { OrderPage, TeamChoice } from '@/lib/flow/types';
import { postTurn } from '@/lib/work/ops-thread';
import { SentButton } from '@/components/work/sent-button';
import { sayError } from './order-files';

/** The ticked teams in the order the server takes them: the main team first, then the others as listed. */
export function pickedTeams(teams: TeamChoice[], ticked: string[], mainId?: string): TeamChoice[] {
  const listed = teamGroups(teams)
    .flatMap((g) => g.teams)
    .filter((t) => ticked.includes(t.id));
  return [...listed.filter((t) => t.id === mainId), ...listed.filter((t) => t.id !== mainId)];
}

export const MAIN_LOCKED_TIP = 'This is the main team. Use Make main on another team to change it.';

/** A team already on the order that only its own Manager or the Super Admin may take off (ADR 0157). */
export const isKept = (t: TeamChoice) => t.selected && t.removable === false;

export const KEPT_NOTE = "Only this team's manager can remove it";

export const saveTeamsLabel = (n: number) => `Save · ${n} ${n === 1 ? 'team' : 'teams'}`;

/** A checkbox card for every team, under its group, and what choosing several means. */
export function TeamPicks({
  teams,
  ticked,
  onChange,
  suggestedId,
  main,
}: {
  teams: TeamChoice[];
  ticked: string[];
  onChange: (ids: string[]) => void;
  suggestedId?: string;
  /** The main team: labelled "Main", locked when saved, and "Make main" on every other ticked team. */
  main?: { id?: string; locked: boolean; onMake: (id: string) => void };
}) {
  if (teams.length === 0) return <p className="text-sm text-ink-2">This service line has no team yet.</p>;
  return (
    <fieldset>
      <legend className="sr-only">Teams</legend>
      {teamGroups(teams).map((g) => {
        const manager = g.title && g.teams[0]?.line ? g.teams[0].manager : undefined;
        return (
          <div key={g.title || 'all'} className="mb-3">
            {g.title ? (
              <p className="f-small mb-1 font-semibold text-ink-2">{manager ? `${manager.split(' ')[0]}'s teams · choose one or more` : g.title}</p>
            ) : (
              <p className="f-small mb-1 font-semibold text-ink-2">My teams · choose one or more</p>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {g.teams.map((t) => {
                const on = ticked.includes(t.id);
                const isMain = !!main && on && t.id === main.id;
                const kept = isKept(t);
                const locked = isMain && main.locked;
                return (
                  <label key={t.id} className="f-pick" title={locked ? MAIN_LOCKED_TIP : undefined}>
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-[var(--brand)]"
                      checked={on}
                      disabled={locked || kept}
                      onChange={(e) => onChange(e.target.checked ? [...ticked, t.id] : ticked.filter((id) => id !== t.id))}
                    />
                    <span className="min-w-0 flex-1">
                      <b>
                        {t.name}
                        {t.id === suggestedId ? ' (suggested)' : ''}
                      </b>
                      {!g.title && t.line && <small className="f-small block">{t.line}</small>}
                      {t.leader && <small className="f-small block">Leader: {t.leader}</small>}
                      {kept && <small className="f-small block">{KEPT_NOTE}</small>}
                    </span>
                    {isMain && <Chip tone="done">Main</Chip>}
                    {main && on && !isMain && (
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto shrink-0 p-0 text-xs"
                        onClick={(e) => {
                          // Inside the label: do not toggle the checkbox.
                          e.preventDefault();
                          main.onMake(t.id);
                        }}
                      >
                        Make main
                      </Button>
                    )}
                  </label>
                );
              })}
            </div>
          </div>
        );
      })}
      <p className="f-small text-ink-2">Each chosen team&apos;s leader gets this project and adds their own members. Everyone works in the same thread.</p>
    </fieldset>
  );
}

/** The Operations Manager gives the order to one or more teams. The main team is locked once saved: changing it and
 * removing a saved team each ask first. */
export function TeamDialog({ order, onClose, onDone }: { order: OrderPage; onClose: () => void; /** `projectId`: the thread the order is in now (ADR 0106). */ onDone: (text: string, projectId?: string, sees?: boolean) => void }) {
  const teams = useTeamChoices(order.orderId);
  const assign = useAssignTeam();
  const [changed, setTicked] = useState<string[] | null>(null);
  const [mainChoice, setMain] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ kind: 'main' | 'remove'; id: string } | null>(null);
  const all = teams.data ?? [];
  const savedIds = all.filter((t) => t.selected).map((t) => t.id);
  const savedMain = order.team?.id && savedIds.includes(order.team.id) ? order.team.id : undefined;
  // A kept team stays ticked, whatever was chosen before the list was read again.
  const ticked = [...new Set([...(changed ?? savedIds), ...all.filter(isKept).map((t) => t.id)])];
  const mainId = [mainChoice, savedMain].find((id) => id && ticked.includes(id)) ?? undefined;
  const picked = pickedTeams(all, ticked, mainId);
  const main = picked[0];
  const nameOf = (id?: string) => all.find((t) => t.id === id)?.name ?? order.team?.name ?? '';

  const tick = (ids: string[]) => {
    const gone = ticked.find((id) => !ids.includes(id));
    // A team already saved on the project: its members lose access, so ask first.
    if (gone && savedIds.includes(gone) && gone !== main?.id) return setAsk({ kind: 'remove', id: gone });
    setTicked(ids);
  };
  const makeMain = (id: string) => {
    // Moving the order out of the saved main team's thread asks first; anything else is only a choice in this dialog.
    if (savedMain && id !== savedMain) return setAsk({ kind: 'main', id });
    setMain(id);
  };

  if (ask) {
    const name = nameOf(ask.id);
    const isMain = ask.kind === 'main';
    return (
      <Dialog title={isMain ? `Change the main team to ${name}?` : `Remove ${name}?`} onClose={() => setAsk(null)}>
        <p className="text-sm text-ink-2">
          {isMain
            ? `This order moves to ${name}'s thread. ${nameOf(savedMain)}'s members no longer see this order, and its members are removed unless they are also in the new team.`
            : 'Its members lose access to this project, and their orders here become unassigned.'}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setAsk(null)}>
            Keep
          </Button>
          <Button
            type="button"
            variant={isMain ? 'default' : 'destructive'}
            onClick={() => {
              if (isMain) setMain(ask.id);
              else setTicked(ticked.filter((id) => id !== ask.id));
              setAsk(null);
            }}
          >
            {isMain ? 'Change' : 'Remove'}
          </Button>
        </div>
      </Dialog>
    );
  }

  const save = () => {
    const teamIds = picked.map((t) => t.id);
    const confirmMainChange = !!savedMain && teamIds[0] !== savedMain;
    // Only the leader of a team added here gets the project; the leader adds the members.
    const added = savedIds.length ? picked.filter((t) => !savedIds.includes(t.id)) : [];
    const given = `Given to ${picked.map((t) => t.name).join(' + ')}`;
    const text = added.length ? `${given}. ${added.map((t) => `${t.name}'s leader was added. Members are added by the leader.`).join(' ')}` : given;
    assign.mutate({ orderId: order.orderId, teamIds, ...(confirmMainChange ? { confirmMainChange: true } : {}) }, { onSuccess: (r) => onDone(text, r?.projectId, r?.sees) });
  };

  return (
    <Dialog title="Give to teams" subtitle={[order.client, order.orderNumber].filter(Boolean).join(' · ')} onClose={onClose}>
      {teams.isPending && <p className="text-sm text-ink-2">Loading…</p>}
      {teams.isError && (
        <p role="alert" className="text-sm text-late">
          {sayError(teams.error, 'The teams could not be loaded.')}
        </p>
      )}
      {teams.data && <TeamPicks teams={teams.data} ticked={ticked} onChange={tick} main={{ id: main?.id, locked: !!savedMain && main?.id !== undefined, onMake: makeMain }} />}
      {teams.data && teams.data.length > 0 && !picked.length && <p className="mt-2 text-sm text-late">At least one team is needed.</p>}
      {assign.isError && (
        <p role="alert" className="mt-3 text-sm text-late">
          {sayError(assign.error)}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={!picked.length || assign.isPending} onClick={save}>
          {assign.isPending ? 'Saving…' : saveTeamsLabel(picked.length)}
        </Button>
      </div>
    </Dialog>
  );
}

/** The Lead checks a Delivery that waits for QC: all four ticks pass it, a reason sends it back. */
export function QcDialog({ client, message, onAction, onClose }: { client: string; message: string | null; onAction: (a: QcAction) => Promise<void>; onClose: () => void }) {
  const [ticks, setTicks] = useState<Record<QcTick, boolean>>({ matchesRequest: false, linksWork: false, checkedDevices: false, messageClear: false });
  const [back, setBack] = useState(false);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const n = QC_TICKS.filter((k) => ticks[k]).length;
  const act = async (a: QcAction) => {
    setBusy(true);
    setError(null);
    try {
      await onAction(a);
      onClose();
    } catch (e) {
      setError(sayError(e));
      setBusy(false);
    }
  };
  return (
    <Dialog title="Check this delivery" subtitle={client} onClose={onClose}>
      {message && <p className="mb-4 max-h-48 overflow-y-auto rounded-lg bg-wash px-3.5 py-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{message}</p>}
      {back ? (
        <>
          <label htmlFor="qc-why" className="text-sm font-medium">
            What needs fixing?
          </label>
          <textarea
            id="qc-why"
            autoFocus
            rows={4}
            maxLength={2000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="mt-1.5 w-full resize-none rounded-lg border border-[var(--field-line)] bg-paper px-3 py-2 text-sm focus-visible:border-leaf focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
          />
        </>
      ) : (
        <fieldset className="grid gap-2">
          <legend className="sr-only">Checks</legend>
          {QC_TICKS.map((k) => (
            <label key={k} className="f-pick text-sm">
              <input type="checkbox" checked={ticks[k]} onChange={(e) => setTicks((t) => ({ ...t, [k]: e.target.checked }))} />
              {QC_TICK_LABEL[k]}
            </label>
          ))}
        </fieldset>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-late">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={() => setBack(!back)}>
          {back ? 'Back to the checks' : 'Send back…'}
        </Button>
        {back ? (
          <Button type="button" disabled={busy || !notes.trim()} onClick={() => void act({ type: 'QC_FAIL', notes: notes.trim() })}>
            Send back
          </Button>
        ) : (
          <Button type="button" disabled={busy || n < QC_TICKS.length} onClick={() => void act({ type: 'QC_PASS', checklist: ticks })}>
            {`Approve (${n} of ${QC_TICKS.length})`}
          </Button>
        )}
      </div>
    </Dialog>
  );
}

/** Under a Delivery that is ready: Sent, which asks for the proof (ADR 0103). Once sent, the log line on the message says so. */
export function DeliveryBox({ order, onDone }: { order: OrderPage; onDone: () => void }) {
  const turnDone = useTurnDone(order.projectId);
  return (
    <div role="group" aria-label="Send this delivery" className="flex flex-wrap items-center gap-1.5">
      <SentButton
        onSend={async (proof) => {
          const r = await postTurn(order.projectId, 'SENT_TO_CLIENT', proof);
          turnDone(r?.turn);
          onDone();
        }}
      />
    </div>
  );
}
