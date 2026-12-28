'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { useTurnDone } from '@/components/work/ops-header';
import { QC_TICKS, QC_TICK_LABEL, type QcAction, type QcTick } from '@/components/work/work-composer';
import { teamGroups, useAssignTeam, useTeamChoices } from '@/lib/flow/api';
import type { OrderPage } from '@/lib/flow/types';
import { postTurn } from '@/lib/work/ops-thread';
import { SentButton } from '@/components/work/sent-button';
import { sayError } from './order-files';

/** Up to this many teams are shown as cards; more go in a select, which a long list does not push off the screen. */
const CARDS_MAX = 8;

/** The Operations Manager gives the order to a team, or to another one. */
export function TeamDialog({ order, onClose, onDone }: { order: OrderPage; onClose: () => void; /** `projectId`: the thread the order is in now (ADR 0106). */ onDone: (text: string, projectId?: string, sees?: boolean) => void }) {
  const teams = useTeamChoices(order.orderId);
  const assign = useAssignTeam();
  const [teamId, setTeamId] = useState(order.team?.id ?? '');
  return (
    <Dialog title={order.team ? 'Change team' : 'Give to a team'} subtitle={order.client} onClose={onClose}>
      {teams.isPending && <p className="text-sm text-ink-2">Loading…</p>}
      {teams.isError && (
        <p role="alert" className="text-sm text-late">
          {sayError(teams.error, 'The teams could not be loaded.')}
        </p>
      )}
      {teams.data && teams.data.length > CARDS_MAX && (
        <Select aria-label="Team" className="w-full" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
          <option value="">Choose a team</option>
          {teamGroups(teams.data).map((g) => {
            const options = g.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {g.title ? t.name : t.line ? `${t.name} (${t.line})` : t.name}
              </option>
            ));
            return g.title ? (
              <optgroup key={g.title} label={g.title}>
                {options}
              </optgroup>
            ) : (
              options
            );
          })}
        </Select>
      )}
      {teams.data && teams.data.length <= CARDS_MAX && (
        <fieldset>
          <legend className="sr-only">Team</legend>
          {teamGroups(teams.data).map((g) => (
            <div key={g.title || 'all'} className="mb-3">
              {g.title && <p className="f-small mb-1 font-semibold text-ink-2">{g.title}</p>}
              <div className="f-picks">
                {g.teams.map((t) => (
                  <label key={t.id} className="f-pick">
                    <input type="radio" name="team" checked={teamId === t.id} onChange={() => setTeamId(t.id)} />
                    <b>{t.name}</b>
                    {!g.title && t.line && <small className="f-small">{t.line}</small>}
                  </label>
                ))}
              </div>
            </div>
          ))}
          {teams.data.length === 0 && <p className="text-sm text-ink-2">This service line has no team yet.</p>}
        </fieldset>
      )}
      {assign.isError && (
        <p role="alert" className="mt-3 text-sm text-late">
          {sayError(assign.error)}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          disabled={!teamId || teamId === order.team?.id || assign.isPending}
          onClick={() => assign.mutate({ orderId: order.orderId, teamId }, { onSuccess: (r) => onDone(`Given to ${teams.data?.find((t) => t.id === teamId)?.name ?? 'the team'}`, r?.projectId, r?.sees) })}
        >
          {assign.isPending ? 'Saving…' : 'Save'}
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
