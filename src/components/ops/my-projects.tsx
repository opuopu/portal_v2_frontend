'use client';

import Link from 'next/link';
import { useThreadHref } from '@/lib/work/thread-link';
import { useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, UserRound } from 'lucide-react';
import { PickPill } from '@/components/ui/pick-pill';
import { Button } from '@/components/ui/button';
import { Chip, type ChipTone } from '@/components/ui/display';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { FilterPills } from '@/components/ui/page';
import { DailyLogDialog, SubmitDialog, type DialogTask } from '@/components/work/my-tasks-screen';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { canAddDailyLog } from '@/lib/work/my-tasks';
import { useFeatures } from '@/lib/auth/features';
import {
  ONLY_LABEL,
  PROJECTS_TEXT as T,
  canSubmitRow,
  deliveredText,
  dueText,
  forPerson,
  invalidateMyProjects,
  lastWorkText,
  lateText,
  onlyRows,
  peopleOf,
  projectsLoadError,
  rowTitle,
  startWork,
  useMyProjects,
  type DeliveredRow,
  type MaintenanceRow,
  type MyProjects as Data,
  type ProjectsOnly,
  type ProjectsTab,
  type RunningRow,
} from '@/lib/work/my-projects';
import { Pager } from '@/components/pager';
import { HelperDialog } from './ops-desk-dialogs';
import { assigneeNames } from '@/lib/assignees';

// T-335: "My projects" on the Member, Lead and Manager dashboards. Three tabs with counts (Running, Maintenance,
// Delivered) and one compact line per project; a row opens the project thread. A Member sees their own; a Lead the
// team with the assignee and a Person filter; a Manager the same rows grouped by team under a header that folds.
// The turn state (who is waiting on whom) belongs to My tickets and is not shown here.
// T-347 / ADR 0086: every row names its stage and shows "Open ticket" when its thread waits on Operation. A card or a
// figure of the Lead's table opens this section with a focus (one person, one filter, one tab); the counts on the tabs
// are then the rows of that focus, so a figure always equals the list it opens.

const ring = 'focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';
const small = 'h-7 px-2.5 text-xs';
// Stages that say something the row does not already show. The turn state is left to My tickets.
const STAGE_TAG: Record<string, ChipTone> = { TODO: 'neutral', QC: 'new', QC_FAILED: 'danger', REVISION: 'warn', DELIVERY_REQUESTED: 'done' };

type Open = { kind: 'log'; task: DialogTask; hideProgress: boolean } | { kind: 'submit'; task: DialogTask } | { kind: 'assign'; row: MaintenanceRow };
/** T-338: `dailyLog` is the FEATURE_DAILY_LOG switch; off, Start work moves the order itself and logs and progress hide. */
type RowCtx = { showPeople: boolean; open: (o: Open) => void; dailyLog: boolean; start: (row: RunningRow) => void };

const taskOf = (r: { projectId: string; client: string; orderId: string | null; progress: number | null }): DialogTask => ({
  projectId: r.projectId,
  orderId: r.orderId,
  orderNumber: null,
  client: r.client,
  progress: r.progress,
});

/** One line: the title opens the thread and covers the row; the buttons sit above it. */
function Line({ row, attr, children }: { row: { projectId: string; client: string; profileName: string | null; projectName: string }; attr: Record<string, string>; children: ReactNode }) {
  const toThread = useThreadHref();
  const t = rowTitle(row);
  return (
    <li {...attr} className="relative flex min-h-10 items-center gap-3 px-3 py-1 hover:bg-surface-2">
      <Link href={toThread(row.projectId)} className={cn('min-w-0 flex-1 truncate rounded text-sm text-ink after:absolute after:inset-0', ring)}>
        <span className="font-medium">{t.client}</span>
        {t.profile && <span className="text-ink-2"> · {t.profile}</span>}
      </Link>
      {children}
    </li>
  );
}

const Who = ({ name, full }: { name: string | null; /** Every name, when `name` is shortened. */ full?: string | null }) => (
  <span data-assignee title={full && full !== name ? full : undefined} className={cn('hidden w-32 shrink-0 truncate text-sm md:block', name ? 'text-ink-2' : 'font-medium text-chip-warn-ink')}>
    {name ?? T.unassigned}
  </span>
);

function Bar({ value }: { value: number | null }) {
  const pct = Math.min(100, Math.max(0, Math.round(value ?? 0)));
  return (
    <span className="hidden w-28 shrink-0 items-center gap-2 sm:flex">
      <span role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-subtle">
        <span className="block h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-8 shrink-0 text-right text-xs tabular-nums text-ink-2">{pct}%</span>
    </span>
  );
}

function RunningLine({ row, showPeople, open, dailyLog, start }: RowCtx & { row: RunningRow }) {
  const toThread = useThreadHref();
  const canLog = dailyLog && canAddDailyLog(row);
  const canSubmit = dailyLog && canSubmitRow(row);
  // T-338 / ADR 0072: with Daily log off, Start work moves To do to In progress, and a Draft or Delivery in the thread
  // goes to QC (it replaces Submit for QC there).
  const canStart = !dailyLog && row.mine && row.stage === 'TODO' && !!row.orderId;
  const canSendQc = !dailyLog && row.mine && (row.stage === 'IN_PROGRESS' || row.stage === 'QC_FAILED' || row.stage === 'REVISION');
  const tag = STAGE_TAG[row.stage];
  const title = rowTitle(row).client;
  return (
    <Line row={row} attr={{ 'data-project-row': `running:${row.orderId}` }}>
      {row.priority === 'HIGH' && <Chip tone="danger">High</Chip>}
      {row.helper && <Chip>Helper</Chip>}
      {row.openTicket && <Chip tone="warn">{ONLY_LABEL.ticket}</Chip>}
      <Chip tone={tag ?? 'neutral'}>{row.stageLabel}</Chip>
      {dailyLog && row.noLogToday && <Chip tone="warn">{T.noLog}</Chip>}
      {showPeople && <Who name={assigneeNames(row, true)} full={assigneeNames(row)} />}
      {dailyLog && <Bar value={row.progress} />}
      <span data-due={row.late ? 'late' : 'due'} className={cn('w-[76px] shrink-0 text-right text-sm tabular-nums', row.late ? 'font-semibold text-chip-danger-ink' : 'text-ink-2')}>
        {row.late ? lateText(row.lateMinutes) : (dueText(row.dueAt) ?? '')}
      </span>
      <span className="relative z-10 flex shrink-0 items-center justify-end gap-1.5">
        {row.stage === 'QC_FAILED' && (
          <Button asChild size="sm" variant="outline" className={small}>
            <Link href={toThread(row.projectId)} aria-label={`${T.qcNotes}: ${title}`}>
              {T.qcNotes}
            </Link>
          </Button>
        )}
        {canLog && (
          <Button type="button" size="sm" variant={canSubmit ? 'outline' : 'default'} className={small} aria-label={`${row.stage === 'TODO' ? T.startWork : T.addLog}: ${title}`} onClick={() => open({ kind: 'log', task: taskOf(row), hideProgress: false })}>
            {row.stage === 'TODO' ? T.startWork : T.addLog}
          </Button>
        )}
        {canSubmit && (
          <Button type="button" size="sm" className={small} aria-label={`${T.submit}: ${title}`} onClick={() => open({ kind: 'submit', task: taskOf(row) })}>
            {T.submit}
          </Button>
        )}
        {canStart && (
          <Button type="button" size="sm" className={small} aria-label={`${T.startWork}: ${title}`} onClick={() => start(row)}>
            {T.startWork}
          </Button>
        )}
        {canSendQc && (
          <Button asChild size="sm" variant="outline" className={small}>
            <Link href={toThread(row.projectId)} aria-label={`${T.sendQc}: ${title}`}>
              {T.sendQc}
            </Link>
          </Button>
        )}
      </span>
    </Line>
  );
}

function MaintenanceLine({ row, showPeople, open, now, dailyLog }: RowCtx & { row: MaintenanceRow; now: number }) {
  const title = rowTitle(row).client;
  return (
    <Line row={row} attr={{ 'data-project-row': `maintenance:${row.projectId}` }}>
      {row.openTicket && <Chip tone="warn">{ONLY_LABEL.ticket}</Chip>}
      {showPeople && <Who name={row.unassigned ? null : row.assignees.map((p) => p.name).join(', ')} />}
      <span data-last-work className="w-36 shrink-0 text-right text-sm text-ink-2">
        {lastWorkText(row.lastWorkAt, now)}
      </span>
      <span className="relative z-10 flex shrink-0 items-center justify-end gap-1.5">
        {row.canAssign && (
          <Button type="button" size="sm" variant={row.unassigned ? 'default' : 'ghost'} className={small} aria-label={`${row.unassigned ? T.assign : T.change}: ${title}`} onClick={() => open({ kind: 'assign', row })}>
            {row.unassigned ? T.assign : T.change}
          </Button>
        )}
        {dailyLog && (
          <Button type="button" size="sm" variant="outline" className={small} aria-label={`${T.addLog}: ${title}`} onClick={() => open({ kind: 'log', task: taskOf(row), hideProgress: !row.orderId })}>
            {T.addLog}
          </Button>
        )}
      </span>
    </Line>
  );
}

function DeliveredLine({ row, showPeople }: { row: DeliveredRow; showPeople: boolean }) {
  return (
    <Line row={row} attr={{ 'data-project-row': `delivered:${row.orderId}` }}>
      {showPeople && <Who name={assigneeNames(row, true)} full={assigneeNames(row)} />}
      <span className="shrink-0 text-right text-sm text-ink-2">{deliveredText(row.deliveredAt)}</span>
    </Line>
  );
}

type Lists = Pick<Data, 'running' | 'maintenance' | 'delivered'>;

function Rows({ lists, tab, ctx, now, emptyText }: { lists: Lists; tab: ProjectsTab; ctx: RowCtx; now: number; emptyText: string | null }) {
  const n = lists[tab].length;
  if (n === 0) {
    return emptyText ? (
      <p data-empty-line className="px-3 py-2.5 text-sm text-ink-2">
        {emptyText}
      </p>
    ) : null;
  }
  return (
    <ul className="divide-y divide-line">
      {tab === 'running' && lists.running.map((r) => <RunningLine key={r.orderId} row={r} {...ctx} />)}
      {tab === 'maintenance' && lists.maintenance.map((r) => <MaintenanceLine key={r.projectId} row={r} now={now} {...ctx} />)}
      {tab === 'delivered' && lists.delivered.map((r) => <DeliveredLine key={r.orderId} row={r} showPeople={ctx.showPeople} />)}
    </ul>
  );
}

/** Rows per page in each list (and in each team of a Manager's grouped view). */
export const PROJECTS_PAGE_SIZE = 20;

/** One list, 20 rows a page, with Previous and Next under it. The parent remounts it (key) when the tab or filter changes. */
function PagedRows({ lists, tab, ctx, now, emptyText }: { lists: Lists; tab: ProjectsTab; ctx: RowCtx; now: number; emptyText: string | null }) {
  const [page, setPage] = useState(1);
  const total = lists[tab].length;
  const totalPage = Math.max(1, Math.ceil(total / PROJECTS_PAGE_SIZE));
  const at = Math.min(page, totalPage);
  const start = (at - 1) * PROJECTS_PAGE_SIZE;
  const shown = { ...lists, [tab]: lists[tab].slice(start, start + PROJECTS_PAGE_SIZE) } as Lists;
  return (
    <>
      <Rows lists={shown} tab={tab} ctx={ctx} now={now} emptyText={emptyText} />
      {totalPage > 1 && (
        <div data-projects-pager className="border-t border-line px-3 py-2">
          <Pager meta={{ page: at, limit: PROJECTS_PAGE_SIZE, total, totalPage }} onPage={setPage} />
        </div>
      )}
    </>
  );
}

const ofTeam = (d: Lists, teamId: string): Lists => ({
  running: d.running.filter((r) => r.teamId === teamId),
  maintenance: d.maintenance.filter((r) => r.teamId === teamId),
  delivered: d.delivered.filter((r) => r.teamId === teamId),
});

/** T-347: what a card or a table figure opens the section on. The parent remounts the section (key) for a new focus. */
export type ProjectsFocus = { person?: string | null; only?: ProjectsOnly | null; tab?: ProjectsTab };

export function MyProjects({
  teamId = null,
  heading = true,
  id = 'my-projects',
  focus = null,
}: {
  /** A Manager opened one team's Lead view: the lists of that team only. */
  teamId?: string | null;
  /** The section's own "My projects" heading; off where a tab already names it. */
  heading?: boolean;
  id?: string;
  focus?: ProjectsFocus | null;
}) {
  const qc = useQueryClient();
  const q = useMyProjects(teamId);
  // Open tickets can all sit on Maintenance projects: then the section opens there, not on an empty Running tab.
  const [pickedTab, setTab] = useState<ProjectsTab | null>(focus?.only === 'ticket' ? null : (focus?.tab ?? 'running'));
  const [person, setPerson] = useState(focus?.person ?? '');
  const [only, setOnly] = useState<ProjectsOnly | null>(focus?.only ?? null);
  // A person picked from the table counts only their own rows; picked from the menu, unassigned Maintenance stays.
  const [strict, setStrict] = useState(!!focus?.person);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const [dialog, setDialog] = useState<Open | null>(null);
  const { dailyLog } = useFeatures();
  const [notice, setNotice] = useState<string | null>(null);
  // The "Xd ago" words are whole days, so one reading per mount is exact enough.
  const [now] = useState(() => Date.now());
  const data = q.data;
  const people = useMemo(() => (data ? peopleOf(data) : []), [data]);

  const title = heading ? (
    <h2 id={`${id}-heading`} className="text-base font-semibold text-ink">
      {T.title}
    </h2>
  ) : null;
  if (q.isError && !data) {
    return (
      <section id={id} className="scroll-mt-6 space-y-2">
        {title}
        <ErrorState text={projectsLoadError(q.error)} onRetry={() => void q.refetch()} />
      </section>
    );
  }
  if (!data) {
    return (
      <section id={id} aria-busy="true" className="scroll-mt-6 space-y-2">
        {title}
        <Skeleton className="h-40 rounded-xl" />
      </section>
    );
  }

  const member = data.role === 'MEMBER';
  const grouped = data.role === 'MANAGER' && !teamId && data.teams.length > 0;
  const picked = !member && !grouped && people.some((p) => p.id === person) ? person : '';
  const lists = onlyRows(forPerson(data, picked || null, strict), only);
  const tab: ProjectsTab = pickedTab ?? (lists.running.length === 0 && lists.maintenance.length > 0 ? 'maintenance' : 'running');
  // A new tab, person or filter starts again on page 1.
  const pageKey = `${tab}|${picked}|${strict}|${only ?? ''}`;
  const ctx: RowCtx = {
    showPeople: !member,
    open: (o) => {
      setNotice(null);
      setDialog(o);
    },
    dailyLog,
    start: (row) => {
      if (!row.orderId) return;
      setNotice(null);
      startWork(row.orderId).then(
        (r) => {
          setNotice(r.message);
          invalidateMyProjects(qc);
        },
        (e: unknown) => setNotice(e instanceof Error && e.message ? e.message : "Couldn't start the work. Try again."),
      );
    },
  };
  const empty: Record<ProjectsTab, string> = {
    running: member ? 'No running projects. Your Lead assigns new orders.' : 'No running projects.',
    maintenance: member ? 'No maintenance projects assigned to you.' : 'No maintenance projects.',
    delivered: `Nothing delivered in the last ${data.deliveredDays} days.`,
  };
  const done = (message: string) => {
    setDialog(null);
    setNotice(message);
    invalidateMyProjects(qc);
  };

  return (
    <section id={id} aria-label={heading ? undefined : T.title} aria-labelledby={heading ? `${id}-heading` : undefined} data-my-projects={data.role} className="scroll-mt-6 space-y-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {title}
        <FilterPills<ProjectsTab>
          label={T.title}
          value={tab}
          onChange={setTab}
          options={[
            { value: 'running', label: 'Running', count: lists.running.length },
            { value: 'maintenance', label: 'Maintenance', count: lists.maintenance.length },
            { value: 'delivered', label: 'Delivered', count: lists.delivered.length },
          ]}
        />
        {!member && !grouped && people.length > 0 && (
          <PickPill
            className="ml-auto"
            label="Person"
            allLabel={T.everyone}
            icon={UserRound}
            options={people}
            value={picked || null}
            onChange={(id) => {
              setStrict(false);
              setPerson(id ?? '');
            }}
          />
        )}
      </div>
      {only && (
        <p data-only={only} className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          Showing only <Chip tone={only === 'late' ? 'danger' : 'warn'}>{ONLY_LABEL[only]}</Chip>
          <button type="button" onClick={() => setOnly(null)} className={cn('rounded font-medium text-brand underline-offset-4 hover:underline', ring)}>
            Show all
          </button>
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-ink">
          {notice}
        </p>
      )}
      {grouped ? (
        <div className="flex flex-col gap-2">
          {only && lists[tab].length === 0 && <p className="rounded-xl bg-paper px-4 py-3 text-sm text-ink-2 shadow-card">{empty[tab]}</p>}
          {data.teams.map((t) => {
            const own = ofTeam(lists, t.teamId);
            if (only && own[tab].length === 0) return null;
            const isOpen = !closed.has(t.teamId);
            const Icon = isOpen ? ChevronDown : ChevronRight;
            return (
              <div key={t.teamId} data-project-team={t.teamId} className="overflow-hidden rounded-xl bg-paper shadow-card">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() =>
                    setClosed((old) => {
                      const next = new Set(old);
                      if (!next.delete(t.teamId)) next.add(t.teamId);
                      return next;
                    })
                  }
                  className={cn('flex min-h-10 w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-2 focus-visible:ring-inset', ring)}
                >
                  <Icon aria-hidden className="h-4 w-4 shrink-0 text-ink-2" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{t.teamName}</span>
                  <span data-team-counts className="shrink-0 text-sm tabular-nums text-ink-2">
                    Running {t.running} · <span className={t.late > 0 ? 'font-semibold text-chip-danger-ink' : undefined}>Late {t.late}</span> · Maintenance {t.maintenance}
                  </span>
                </button>
                {isOpen && own[tab].length > 0 && (
                  <div className="border-t border-line">
                    <PagedRows key={pageKey} lists={own} tab={tab} ctx={ctx} now={now} emptyText={null} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl bg-paper shadow-card">
          <PagedRows key={pageKey} lists={lists} tab={tab} ctx={ctx} now={now} emptyText={empty[tab]} />
        </div>
      )}
      {dialog?.kind === 'log' && <DailyLogDialog task={dialog.task} hideProgress={dialog.hideProgress} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'submit' && <SubmitDialog task={dialog.task} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === 'assign' && (
        <HelperDialog
          projectId={dialog.row.projectId}
          clientName={dialog.row.client}
          client={api}
          title={`Assign ${dialog.row.client}`}
          fieldLabel="Person"
          onClose={() => {
            setDialog(null);
            invalidateMyProjects(qc);
          }}
        />
      )}
    </section>
  );
}
