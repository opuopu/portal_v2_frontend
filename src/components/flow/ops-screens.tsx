'use client';

import Link from 'next/link';
import { Inbox } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Paged } from '@/components/pager';
import { ErrorState } from '@/components/ui/feedback';
import { useGreeting } from '@/components/dashboard/greeting';
import { useOverview, useProjectTypes } from '@/lib/flow/api';
import { invalidateFlow } from '@/lib/flow/keys';
import { withoutBlankAmount } from '@/lib/notifications/activity';
import type { GroupRow, IssueLine, MemberRow, Overview } from '@/lib/flow/types';
import { AssignMemberJob } from './ops/assign-cards';
import { NeedsTeam } from './ops/needs-team';
import { AwayBox } from './ops/backup-select';
import { COUNT_HEADS, CountCells, PageLoading, errText, useToast } from './ops/shared';
import { Box, EmptyState, FlowCard, OrdersTable, PageHead } from './parts';

/** The overview of the caller, or the loading and error screens. */
function useOpsOverview() {
  const q = useOverview();
  const hello = useGreeting();
  const gate = q.isError ? (
    <ErrorState text={errText(q.error)} onRetry={() => void q.refetch()} />
  ) : !q.data ? (
    <PageLoading />
  ) : null;
  return { data: q.data as Overview | undefined, gate, hello };
}

const list = (names: string[]): string => (names.length ? names.join(', ') : 'your service lines');

/** How many orders to hand out show at once; the rest are one click away. */
const SHOWN = 5;
function SeeAll({ total, shown, status }: { total: number; shown: number; status: 'needsTeam' | 'needsMember' }) {
  if (total <= shown) return null;
  return (
    <Link href={`/orders?status=${status}`} className="f-link">
      See all {total}
    </Link>
  );
}

// ───────────── Operations Manager ─────────────

export function OpsManagerDashboard() {
  const { data, gate, hello } = useOpsOverview();
  const qc = useQueryClient();
  const types = useProjectTypes();
  if (gate || !data) return gate;
  return (
    <>
      <PageHead title={hello} sub={`You manage ${list(data.scope)}.`} />
      <FlowCard counts={data.counts} overdue={data.overdue} dueSoon={data.dueSoon} openIssues={data.openIssues} />
      <NeedsTeam
        cards={data.assignTeam}
        total={data.counts.needsTeam}
        action={<SeeAll total={data.counts.needsTeam} shown={data.assignTeam.length} status="needsTeam" />}
        types={types.data ?? []}
        onChanged={() => invalidateFlow(qc)}
      />
      {data.lead && data.lead.teams.length > 0 && <LeadParts data={data} lead={data.lead} />}
      <Box title="Teams" count={data.teams.length}>
        <PeopleTable kind="Team" rows={data.teams} filterKey="teamId" />
      </Box>
    </>
  );
}

/** The Lead parts for a Manager who also heads a team: the same boxes as the Leader's dashboard, for those teams only. */
function LeadParts({ data, lead }: { data: Overview; lead: NonNullable<Overview['lead']> }) {
  const toast = useToast();
  const qc = useQueryClient();
  const one = lead.teams.length === 1 ? lead.teams[0] : null;
  const names = lead.teams.map((t) => t.name).join(', ');
  const listOf = (teamId: string) => `/orders?status=needsMember&teamId=${encodeURIComponent(teamId)}`;
  // With several teams there is no one list of only these, so each team has its own link.
  const seeAll =
    lead.needsMember > Math.min(data.assignMember.length, SHOWN) ? (
      one ? (
        <Link href={listOf(one.id)} className="f-link">
          See all {lead.needsMember}
        </Link>
      ) : (
        <span className="flex flex-wrap justify-end gap-x-3 gap-y-1">
          {lead.teams.map((t) => (
            <Link key={t.id} href={listOf(t.id)} className="f-link">
              See all in {t.name}
            </Link>
          ))}
        </span>
      )
    ) : null;
  return (
    <>
      <IssueBox title={`Issues to resolve · ${names}`} issues={data.issuesToResolve} />
      <Box title={`Assign a member · ${names}`} count={lead.needsMember} action={seeAll}>
        {data.assignMember.length === 0 ? (
          <EmptyState title="Every order has a member" />
        ) : (
          data.assignMember.slice(0, SHOWN).map((c) => (
            <AssignMemberJob
              key={c.orderId}
              card={c}
              onDone={(t) => {
                toast.show(t);
                invalidateFlow(qc);
              }}
            />
          ))
        )}
      </Box>
      <Box title={`Members · ${names}`} count={data.members.length}>
        <PeopleTable kind="Member" rows={data.members} filterKey="assigneeId" />
      </Box>
      {/* The member list covers every team they head, so the backup form shows only for one team. */}
      {one && <AwayBox teamId={one.id} members={data.members} />}
      {toast.node}
    </>
  );
}

/** The Teams table (Manager) and the Members table (Leader): one row each, every number opens its orders. */
function PeopleTable({ kind, rows, filterKey }: { kind: 'Team' | 'Member'; rows: (GroupRow | MemberRow)[]; filterKey: 'teamId' | 'assigneeId' }) {
  if (rows.length === 0) return <EmptyState title={kind === 'Team' ? 'No teams yet' : 'No members yet'} />;
  const middle = kind === 'Team' ? 'Leader' : 'Sign-in';
  return (
    <Paged rows={rows} label={`Pages of ${kind.toLowerCase()}s`}>
      {(shown) => (
    <div className="f-scroll">
      <table aria-label={`${kind}s`} className="f-table">
        <thead>
          <tr>
            {[kind, middle, ...COUNT_HEADS].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td>
                <span className="f-name">{r.name}</span>
              </td>
              <td>{'lead' in r ? (r.lead?.name ?? <span className="text-ink-3">No leader</span>) : SIGN_IN[r.signIn]}</td>
              <CountCells row={r} filter={`${filterKey}=${encodeURIComponent(r.id)}`} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
      )}
    </Paged>
  );
}
const SIGN_IN = { ACTIVE: 'Active', INVITED: 'Invited', BLOCKED: 'Blocked' } as const;

// ───────────── Operations Leader ─────────────

/** Open issues, oldest first. The Leader starts and resolves them; a member only reads them (ADR 0102 §16). */
function IssueBox({ title, issues }: { title: string; issues: IssueLine[] }) {
  if (issues.length === 0) return null;
  return (
    <Box title={title} count={issues.length}>
      <Paged rows={issues} size={5} label={`Pages of ${title.toLowerCase()}`}>
        {(shown) => (
      <ul className="divide-y divide-line">
        {shown.map((i) => (
          <li key={i.issueId} className="py-2.5">
            <Link href={`/orders/${encodeURIComponent(i.projectId)}`} className="f-name">
              {i.title}
            </Link>
            <small className="f-small">{/* An old project without an order number has its name there. */}
              {i.orderNumber?.includes(' | ') ? withoutBlankAmount(i.orderNumber) : [i.client, i.orderNumber].filter(Boolean).join(' · ')}</small>
          </li>
        ))}
      </ul>
        )}
      </Paged>
    </Box>
  );
}

export function OpsLeaderDashboard() {
  const { data, gate } = useOpsOverview();
  const toast = useToast();
  const qc = useQueryClient();
  if (gate || !data) return gate;
  const team = data.teams[0];
  return (
    <>
      <PageHead title={team?.name ?? data.scope[0] ?? 'My team'} sub="My team" />
      <FlowCard counts={data.counts} overdue={data.overdue} dueSoon={data.dueSoon} openIssues={data.openIssues} />
      <IssueBox title="Issues to resolve" issues={data.issuesToResolve} />
      <Box title="Assign a member" count={data.counts.needsMember} action={<SeeAll total={data.counts.needsMember} shown={Math.min(data.assignMember.length, SHOWN)} status="needsMember" />}>
        {data.assignMember.length === 0 ? (
          <EmptyState title="Every order has a member" />
        ) : (
          data.assignMember.slice(0, SHOWN).map((c) => (
            <AssignMemberJob
              key={c.orderId}
              card={c}
              onDone={(t) => {
                toast.show(t);
                invalidateFlow(qc);
              }}
            />
          ))
        )}
      </Box>
      <Box title="Members" count={data.members.length}>
        <PeopleTable kind="Member" rows={data.members} filterKey="assigneeId" />
      </Box>
      {team && <AwayBox teamId={team.id} members={data.members} />}
      {toast.node}
    </>
  );
}

// ───────────── Operations Member ─────────────

export function OpsMemberDashboard() {
  const { data, gate, hello } = useOpsOverview();
  if (gate || !data) return gate;
  return (
    <>
      <PageHead title={hello} sub="My work" />
      <IssueBox title="Open issues" issues={data.issuesToResolve} />
      <Box title="Your next steps" count={data.nextSteps.length}>
        {data.nextSteps.length === 0 ? (
          <EmptyState icon={Inbox} title="Nothing waiting for you" />
        ) : (
          <Paged rows={data.nextSteps} label="Pages of your next steps">
            {(shown) => (
          <ul className="divide-y divide-line">
            {shown.map((s) => (
              <li key={s.orderId} className="py-2.5">
                <Link href={`/orders/${encodeURIComponent(s.projectId)}`} className={s.urgent ? 'f-name text-late' : 'f-name'}>
                  {s.text}
                </Link>
                <small className="f-small">{[s.client, s.orderNumber].filter(Boolean).join(' · ')}</small>
              </li>
            ))}
          </ul>
            )}
          </Paged>
        )}
      </Box>
      <Box title="My orders" count={data.myOrders.length}>
        {data.myOrders.length === 0 ? <EmptyState title="No orders yet" text="Orders given to you show here." /> : <Paged rows={data.myOrders} label="Pages of my orders">{(shown) => <OrdersTable rows={shown} label="My orders" />}</Paged>}
      </Box>
    </>
  );
}
