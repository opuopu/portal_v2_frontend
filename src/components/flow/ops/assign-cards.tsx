'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { teamGroups, useAssignMember, useAssignTeam, useTeamChoices } from '@/lib/flow/api';
import type { AssignMemberCard, AssignTeamCard, ProjectType } from '@/lib/flow/types';
import { DueCell, orderHref } from '../parts';
import { KamFacts, errText } from './shared';
import { formatDay } from '@/lib/ops/team';

function JobHead({ o }: { o: AssignTeamCard | AssignMemberCard }) {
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

/** One order that needs a team: the sheet facts, a project type (filled in when the order's words match one) and a team. */
export function AssignTeamJob({ card, types, onDone }: { card: AssignTeamCard; types: ProjectType[]; onDone: (text: string) => void }) {
  const teams = useTeamChoices(card.orderId);
  const assign = useAssignTeam();
  const [typeId, setTypeId] = useState(card.projectTypeId ?? '');
  const [chosen, setTeamId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = `team-${card.orderId}`;
  const suggested = teams.data?.find((t) => t.id === card.earlierTeam?.id)?.id;
  const teamId = chosen ?? suggested ?? '';
  const facts = [card.profile && `Profile: ${card.profile}`, card.orderDate && `Order date: ${formatDay(card.orderDate)}`].filter(Boolean).join(' · ');

  const submit = () => {
    setError(null);
    assign.mutate(
      { orderId: card.orderId, teamId, ...(typeId ? { projectTypeId: typeId } : {}) },
      { onSuccess: () => onDone('Team assigned'), onError: (e) => setError(errText(e)) },
    );
  };

  return (
    <div className="f-job">
      <JobHead o={card} />
      <div className="mb-2 text-sm text-ink-2">
        <p>
          {card.deliveredBy
            ? `Delivered By in the sheet says "${card.deliveredBy}", which is not a portal team. Choose the team.`
            : 'New order from the KAM sheet with no team in Delivered By. Choose the team.'}
        </p>
        {facts && <p>{facts}</p>}
        {card.earlierTeam && <p>Repeat client: the last order was done by {card.earlierTeam.name}</p>}
      </div>
      <KamFacts
        items={[
          ['Service', card.service],
          ['Sales member', card.salesPerson],
          ['Status in sheet', card.sheetStatus],
          ['Remarks', card.remarks],
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-type`} className="f-small">
            Project type
          </label>
          <Select id={`${id}-type`} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <option value="">Not set</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor={`${id}-team`} className="f-small">
            Team
          </label>
          <Select id={`${id}-team`} value={teamId} onChange={(e) => setTeamId(e.target.value)} disabled={teams.isPending}>
            <option value="">{teams.isError ? 'Could not load teams' : 'Choose a team'}</option>
            {teamGroups(teams.data ?? []).map((g) => {
              const options = g.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {g.title ? t.name : t.line ? `${t.name} (${t.line})` : t.name}
                  {t.id === suggested ? ' (suggested)' : ''}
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
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-late">
          {error}
        </p>
      )}
      <div className="mt-3">
        <Button type="button" disabled={!teamId || assign.isPending} onClick={submit}>
          Assign team
        </Button>
      </div>
    </div>
  );
}

/** One order that needs a member: radio cards with each member's load. */
export function AssignMemberJob({ card, onDone }: { card: AssignMemberCard; onDone: (text: string) => void }) {
  const assign = useAssignMember();
  const [pick, setPick] = useState('');
  const [error, setError] = useState<string | null>(null);
  const chosen = card.members.find((m) => m.id === pick);

  const submit = () => {
    setError(null);
    assign.mutate(
      { orderId: card.orderId, assigneeId: pick },
      { onSuccess: () => onDone(`Assigned to ${chosen?.name ?? 'the member'}`), onError: (e) => setError(errText(e)) },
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
        <legend className="sr-only">Choose a member for {card.client}</legend>
        <div className="f-picks">
          {card.members.map((m) => (
            <label key={m.id} className="f-pick">
              <input type="radio" name={`member-${card.orderId}`} value={m.id} checked={pick === m.id} onChange={() => setPick(m.id)} />
              <span>
                <b>{m.name}</b>
                <small className="f-small">{m.inProgress === 1 ? '1 in progress' : `${m.inProgress} in progress`}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-2 text-sm text-late">
          {error}
        </p>
      )}
      <div className="mt-3">
        <Button type="button" disabled={!pick || assign.isPending} onClick={submit}>
          {chosen ? `Assign to ${chosen.name}` : 'Assign'}
        </Button>
      </div>
    </div>
  );
}
