'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { useAssignMember } from '@/lib/flow/api';
import { LockedTeamCard } from '@/components/ops/locked-team-card';
import { assigneesOf } from '@/lib/assignees';
import type { AssignMemberCard } from '@/lib/flow/types';
import { DueCell, orderHref } from '../parts';
import { KamFacts, errText } from './shared';

function JobHead({ o }: { o: AssignMemberCard }) {
  return (
    <div className="f-job-head">
      <div className="min-w-0">
        <Link href={orderHref(o)} className="f-name">
          {o.client}
        </Link>
        <small className="f-small">{[o.orderNumber ?? 'No order number', o.phase].filter(Boolean).join(' · ')}</small>
      </div>
      <DueCell dueAt={o.dueAt} overdue={o.overdue} />
    </div>
  );
}

/** One order that needs members: checkbox cards with each member's load; any number can be ticked (ADR 0155). */
export function AssignMemberJob({ card, onDone }: { card: AssignMemberCard; onDone: (text: string) => void }) {
  const assign = useAssignMember();
  // The current members from this list start ticked, so a save never drops them.
  const [picks, setPicks] = useState<string[]>(() => assigneesOf(card).map((p) => p.id).filter((id) => card.members.some((m) => m.id === id)));
  const [error, setError] = useState<string | null>(null);
  const chosen = card.members.filter((m) => picks.includes(m.id));
  const toggle = (id: string) => setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const label = chosen.length > 1 ? `Assign ${chosen.length} members` : chosen.length === 1 ? `Assign to ${chosen[0].name}` : 'Assign';

  const submit = () => {
    setError(null);
    assign.mutate(
      { orderId: card.orderId, assigneeIds: picks },
      {
        onSuccess: () => onDone(chosen.length > 1 ? `Assigned to ${chosen.length} members` : `Assigned to ${chosen[0]?.name ?? 'the member'}`),
        onError: (e) => setError(errText(e)),
      },
    );
  };

  return (
    <div className="f-job">
      <JobHead o={card} />
      <KamFacts
        items={[
          ['Service', card.service],
          ['Sales member', card.salesPerson],
          ['Status in sheet', card.sheetStatus],
          ['Remarks', card.remarks],
        ]}
      />
      <fieldset>
        <legend className="sr-only">Choose members for {card.client}</legend>
        <div className="f-picks">
          {card.members.map((m) => (
            <label key={m.id} className="f-pick">
              <input type="checkbox" name={`member-${card.orderId}`} value={m.id} checked={picks.includes(m.id)} onChange={() => toggle(m.id)} />
              <span>
                <b>{m.name}</b>
                <small className="f-small">{m.inProgress === 1 ? '1 in progress' : `${m.inProgress} in progress`}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {(card.otherTeams ?? []).map((t) => (
        <div key={t.teamId} className="mt-3">
          <LockedTeamCard name={t.teamName} />
        </div>
      ))}
      {error && (
        <p role="alert" className="mt-2 text-sm text-late">
          {error}
        </p>
      )}
      <div className="mt-3">
        <Button type="button" disabled={picks.length === 0 || assign.isPending} onClick={submit}>
          {label}
        </Button>
      </div>
    </div>
  );
}
