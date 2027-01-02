'use client';

import { OrderSummary } from '@/components/ai/order-summary';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, ClipboardCheck, Inbox, Ticket } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { EmptyState, ErrorState, Skeleton, TOAST_MS } from '@/components/ui/feedback';
import { RowMenu } from '@/components/ui/menu';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { Pager } from '@/components/pager';
import { SideFilters } from '@/components/work/side-filters';
import { useOrgTree } from '@/lib/org/org';
import { useSideFilters, type SideFilterState } from '@/lib/work/side-filters';
import { cn } from '@/lib/utils';
import { api as defaultApi, type ApiClient } from '@/lib/api';
import { seesDashboard, seesMyTasks, seesOpsDesk, useAccess } from '@/lib/auth/access';
import { useSession } from '@/lib/auth/session';
import { isWebUrl } from '@/lib/ops/types';
import { TEXT } from '@/lib/shifts';
import { assigneeNames, assigneesOf } from '@/lib/assignees';
import { backupsKey, formatDay, type BackupList } from '@/lib/ops/team';
import { useMyProjects } from '@/lib/work/my-projects';
import { MyDashboardScreen, MyProjectsPage } from './my-dashboard';
import { MyProjects, type ProjectsFocus } from './my-projects';
import { EscalationsSection, MemberTable, heading as sectionHeading, opsCards } from './ops-dashboard';
import {
  ATTENTION_KEY,
  BOARD_KEY,
  BOARD_STAGES,
  DESK_KEY,
  DESK_TEXT,
  OPS_DESK_KEY,
  QC_ITEMS,
  QC_KEY,
  STAGE_LABEL,
  deskError,
  isForbidden,
  lastLogText,
  orderTitle,
  shortDay,
  type Attention,
  type AttentionOrder,
  type Board,
  type BoardCard,
  type Desk,
  type NewOrder,
  type QcList,
  type QcOrder,
  type Stage,
} from '@/lib/ops/desk';
import { MY_DASHBOARD_BOXES, StatBoxes, TeamSummary, type BoxAction } from '@/components/dashboard/team-summary';
import { isOpsManagerView, useTeamDashboard, type Escalation } from '@/lib/work/dashboard';
import { useGreeting } from '@/components/dashboard/greeting';
import { count, NeedsNow, type Need } from '@/components/dashboard/needs-now';
import { useWorkCounts } from '@/components/notifications/unread';
import { ManagerDashboard, ManagerWeek } from './manager-dashboard';
import { QuickLinks } from '@/components/dashboard/quick-links';
import { BACK_TO_DASHBOARD, asList, asOnly, deskHref, type DeskList } from '@/lib/work/dashboard-links';
import { ThreadFrom, useThreadHref } from '@/lib/work/thread-link';
import { AskSalesDialog, AssignDialog, ErrorLine, HelperDialog, SendBackDialog } from './ops-desk-dialogs';

// T-303, T-304 (ADR 0060 §6, C8): the Ops desk. Text is from docs/03-design/v4-ui-wording.md 3.5 to 3.11.
// T-321: one row of pills with counts opens each list; every row is a card with one main action and the rest in "⋯".

// T-323: 'mine' is the Lead's own orders (the old My tasks page), shown only to a Lead who is in an Operation team.
// T-380: each list is its own page (?tab=). With no tab a Lead sees the summary only.
type View = 'new' | 'board' | 'attention' | 'qc' | 'mine' | 'escalations';
type OrderRef = { orderId: string; projectId: string; client: string; orderNumber: string | null };
type Open =
  | { kind: 'assign' | 'reassign' | 'ask'; order: OrderRef }
  | { kind: 'helper'; order: OrderRef }
  | { kind: 'send-back'; order: OrderRef; assigneeName: string | null };
/** ADR 0098: the Super Admin's picked teams, as a query string and a cache key, and the name of an order's team. */
type Sides = { qs: string; key: string; teamName: (id: string | null | undefined) => string | null };
const NO_NAMES: ReadonlyMap<string, string> = new Map();
type Ctx = { /** Set for the Super Admin only: team filters, 20 a page, real waiting times. */ sides?: Sides | null; client: ApiClient; open: (o: Open) => void; say: (message: string) => void; /** T-327: one team's lists only (a Manager opened that team's Lead view). */ teamId?: string | null };
/** A list's route and query key, narrowed to one team when a Manager opened it. The server checks the team again. */
const listOf = (key: readonly string[], path: string, teamId?: string | null, sides?: Sides | null) =>
  sides?.qs
    ? { queryKey: [...key, sides.key] as const, path: `${path}?${sides.qs}` }
    : {
        queryKey: teamId ? ([...key, teamId] as const) : key,
        path: teamId ? `${path}?teamId=${encodeURIComponent(teamId)}` : path,
      };

const PER_PAGE = 20;
/** 20 rows a page for the Super Admin, who sees every team's orders; a team's own desk shows them all, as before. */
function usePaged<T>(items: T[], sides?: Sides | null): { shown: T[]; pager: ReactNode } {
  const [page, setPage] = useState(1);
  if (!sides) return { shown: items, pager: null };
  const totalPage = Math.max(1, Math.ceil(items.length / PER_PAGE));
  const at = Math.min(page, totalPage);
  return { shown: items.slice((at - 1) * PER_PAGE, at * PER_PAGE), pager: <Pager meta={{ page: at, limit: PER_PAGE, total: items.length, totalPage }} onPage={setPage} /> };
}

/** "Unassigned for 4 d" instead of the fixed "Unassigned for 3 h" of the rule. */
const reasonText = (o: AttentionOrder, r: { code: string; label: string }, sides?: Sides | null): string =>
  sides && r.code === 'UNASSIGNED_3H' && o.unassignedText ? `Unassigned for ${o.unassignedText}` : sides && r.code === 'QC_WAITING_8H' && o.qcWaitText ? `QC waiting for ${o.qcWaitText}` : r.label;

/** The first facts of a row. The Super Admin sees every team, so the order's team comes first. */
const teamFact = (o: { teamId?: string | null }, sides?: Sides | null): string | null => (sides ? sides.teamName(o.teamId) : null);

const target = (o: OrderRef) => ({ orderId: o.orderId, projectId: o.projectId, client: o.client, title: orderTitle(o) });
const panel = 'rounded-xl bg-paper shadow-card';
const loadError = (e: unknown) => (isForbidden(e) ? deskError(e) : TEXT.loadFailed);

const Loading = () => (
  <div className="space-y-2" aria-busy="true">
    <Skeleton className="h-14" />
    <Skeleton className="h-14" />
  </div>
);

/** Line 1 of a row: the client as the link to the project, the order number in grey, then chips. */
function RowTitle({ order, children }: { order: OrderRef; children?: ReactNode }) {
  const projectHref = useThreadHref();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <Link href={projectHref(order.projectId)} aria-label={orderTitle(order)} className="font-medium break-words text-ink underline-offset-4 hover:underline">
        {order.client}
      </Link>
      {order.orderNumber && (
        <span aria-hidden className="text-sm text-ink-3">
          #{order.orderNumber.replace(/^#/, '')}
        </span>
      )}
      {children}
    </div>
  );
}

/** One row as its own card: the facts on the left, the actions on the right (under the facts on a phone). */
function RowCard({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <li className={cn(panel, 'flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4')}>
      <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </li>
  );
}

const meta = 'text-sm break-words text-ink-2';
const rows = 'space-y-2';

/** New orders: not assigned yet. One main button (the suggested person, or Assign), Pick someone, and Ask Sales and Add helper in the menu. */
export function NewOrders({ orders, client, open, say, next, sides }: Ctx & { orders: NewOrder[]; next?: Next }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const { shown, pager } = usePaged(orders, sides);
  const quick = useMutation({
    mutationFn: (o: NewOrder) => client.request<{ message?: string }>(`/work/orders/${o.orderId}/assign`, { method: 'POST', body: { assigneeIds: [o.suggestion!.userId] } }),
    onSuccess: (res, o) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
      say(res?.message ?? `Assigned to ${o.suggestion!.name}.`);
    },
    onError: (e) => setError(deskError(e)),
  });
  return (
    <section aria-labelledby="desk-new-heading" className="space-y-3">
      <h2 id="desk-new-heading" className="sr-only">
        New orders
      </h2>
      <ErrorLine text={error} />
      {orders.length === 0 ? (
        next ? (
          <EmptyLine text={DESK_TEXT.noNewOrders} next={next} />
        ) : (
          <EmptyState text={DESK_TEXT.noNewOrders} />
        )
      ) : (
        <ul className={rows}>
          {shown.map((o) => (
            <RowCard
              key={o.orderId}
              actions={
                <>
                  {o.suggestion ? (
                    <>
                      <Button size="sm" disabled={quick.isPending} onClick={() => quick.mutate(o)}>
                        {o.suggestion.label || `Assign to ${o.suggestion.name}`}
                      </Button>
                      <Button size="sm" variant="outline" aria-label={`Pick someone for ${orderTitle(o)}`} onClick={() => open({ kind: 'assign', order: o })}>
                        Pick someone
                      </Button>
                    </>
                  ) : (
                    <Button size="sm" aria-label={`Assign ${orderTitle(o)}`} onClick={() => open({ kind: 'assign', order: o })}>
                      Assign
                    </Button>
                  )}
                  <RowMenu
                    label={`More actions ${orderTitle(o)}`}
                    items={[
                      { label: 'Ask Sales', onSelect: () => open({ kind: 'ask', order: o }) },
                      { label: 'Add helper', onSelect: () => open({ kind: 'helper', order: o }) },
                    ]}
                  />
                </>
              }
            >
              <RowTitle order={o}>{o.risk && <Chip tone={o.risk.code === 'LATE' ? 'danger' : 'warn'}>{o.risk.label}</Chip>}</RowTitle>
              <p className={meta}>
                {[teamFact(o, sides), o.projectName, sides ? null : o.profileName, o.deadlineAt ? `Due ${shortDay(o.deadlineAt)}` : null].filter(Boolean).join(' · ')}
                {!o.instructionUrl && (
                  <>
                    {' · '}
                    <span className="text-ink-2">Instruction sheet: Not found yet</span>
                  </>
                )}
                {o.instructionUrl && isWebUrl(o.instructionUrl) && (
                  <>
                    {' · '}
                    <a href={o.instructionUrl} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-4">
                      Instruction sheet
                    </a>
                  </>
                )}
              </p>
              <OrderSummary orderId={o.orderId} projectId={o.projectId} summary={o.aiSummary} />
            </RowCard>
          ))}
        </ul>
      )}
      {pager}
    </section>
  );
}

/** The Move menu on a board card. Every other column is offered; the server refuses the ones a Lead may not use. */
function MoveMenu({ card, onMove, disabled }: { card: BoardCard; onMove: (stage: Stage) => void; disabled: boolean }) {
  // The shared menu draws its list outside the board's scroll box, so a column never clips it.
  return (
    <RowMenu
      text="Move"
      label={`Move ${orderTitle(card)}`}
      disabled={disabled}
      items={BOARD_STAGES.filter((s) => s !== card.stage).map((s) => ({ label: STAGE_LABEL[s], onSelect: () => onMove(s) }))}
    />
  );
}

/**
 * Where a card may be dropped: any other column of the board except Delivery requested, which only QC pass opens.
 * The same server rule decides in the end (POST /work/orders/:id/stage); this only keeps a drop that cannot work
 * from being offered. The Move menu still lists every column, as before.
 */
export const canDropOn = (card: Pick<BoardCard, 'stage'>, stage: Stage): boolean => stage !== card.stage && stage !== 'DELIVERY_REQUESTED' && stage !== 'DONE';

const moveCard = (b: Board, orderId: string, to: Stage): Board => {
  const card = b.columns.flatMap((c) => c.cards).find((c) => c.orderId === orderId);
  if (!card) return b;
  const moved = { ...card, stage: to };
  const columns = b.columns.map((c) => ({ ...c, cards: c.cards.filter((x) => x.orderId !== orderId) }));
  // A stage with no column yet in the answer still gets the card.
  if (!columns.some((c) => c.stage === to)) columns.push({ stage: to, label: STAGE_LABEL[to], cards: [] });
  return { ...b, columns: columns.map((c) => (c.stage === to ? { ...c, cards: [moved, ...c.cards] } : c)) };
};

/**
 * Board: five columns by stage. A card moves by dragging it onto another column or with its Move menu (keyboard and
 * touch); both call the same route. A drop shows at once and goes back, with a toast, when the server refuses.
 */
export function BoardTab({ client, open, say, teamId, sides }: Ctx) {
  const projectHref = useThreadHref();
  const qc = useQueryClient();
  const boardList = listOf(BOARD_KEY, '/work/board', teamId, sides);
  const board = useQuery({ queryKey: boardList.queryKey, queryFn: () => client.request<Board>(boardList.path), retry: false });
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [drag, setDrag] = useState<BoardCard | null>(null);
  const [over, setOver] = useState<Stage | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);
  const move = useMutation({
    mutationFn: (v: { card: BoardCard; stage: Stage; dropped?: boolean }) => client.request<{ message?: string }>(`/work/orders/${v.card.orderId}/stage`, { method: 'POST', body: { stage: v.stage } }),
    onMutate: async (v) => {
      if (!v.dropped) return { before: undefined };
      // A drop moves the card at once; the board as it was is kept to put it back.
      await qc.cancelQueries({ queryKey: boardList.queryKey });
      const before = qc.getQueryData<Board>(boardList.queryKey);
      if (before) qc.setQueryData<Board>(boardList.queryKey, moveCard(before, v.card.orderId, v.stage));
      return { before };
    },
    onSuccess: (res, v) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
      say(res?.message ?? `Moved to ${STAGE_LABEL[v.stage]}.`);
    },
    onError: (e, v, ctx) => {
      if (!v.dropped) return setError(deskError(e));
      if (ctx?.before) qc.setQueryData<Board>(boardList.queryKey, ctx.before);
      setToast(deskError(e));
      void qc.invalidateQueries({ queryKey: BOARD_KEY });
    },
  });
  if (board.isError) return <ErrorState text={loadError(board.error)} onRetry={() => void board.refetch()} />;
  if (!board.data) return <Loading />;
  const cardsOf = (stage: Stage) => board.data.columns.find((c) => c.stage === stage)?.cards ?? [];
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  return (
    <section aria-label="Board" className="space-y-3">
      <ErrorLine text={error} />
      <div className="flex gap-3 overflow-x-auto pb-2">
        {BOARD_STAGES.map((stage) => {
          const cards = cardsOf(stage);
          const target = !!drag && !move.isPending && canDropOn(drag, stage);
          return (
            <section
              key={stage}
              aria-label={STAGE_LABEL[stage]}
              data-drop={target && over === stage ? 'over' : undefined}
              className={cn('w-[240px] shrink-0 rounded-xl border p-2 lg:w-auto lg:min-w-[210px] lg:flex-1', target && over === stage ? 'border-ink bg-brand-soft' : 'border-line bg-surface-2')}
              onDragOver={(e) => {
                // Only a column the card may move to takes the drop; the others stay as they are.
                if (!target) return;
                e.preventDefault();
                if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                if (over !== stage) setOver(stage);
              }}
              onDragLeave={(e) => {
                if (over === stage && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
              }}
              onDrop={(e) => {
                const card = drag;
                endDrag();
                if (!card || !target) return;
                e.preventDefault();
                setError(null);
                move.mutate({ card, stage, dropped: true });
              }}
            >
              <h3 className="flex items-center justify-between px-1 pb-2 text-sm font-semibold">
                {STAGE_LABEL[stage]}
                <span className="text-sm font-normal text-ink-2">{cards.length}</span>
              </h3>
              {cards.length === 0 ? (
                <p className="px-1 py-3 text-sm text-ink-2">{DESK_TEXT.emptyColumn}</p>
              ) : (
                <ul className="space-y-2">
                  {cards.map((c) => {
                    const dragging = drag?.orderId === c.orderId;
                    return (
                      <li
                        key={c.orderId}
                        data-card={c.orderId}
                        data-dragging={dragging || undefined}
                        draggable={!move.isPending}
                        onDragStart={(e) => {
                          if (e.dataTransfer) {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', c.orderId);
                          }
                          setDrag(c);
                        }}
                        onDragEnd={endDrag}
                        className={cn('cursor-grab space-y-1.5 rounded-xl bg-paper p-3 text-sm active:cursor-grabbing', dragging ? 'border-2 border-ink opacity-60' : 'border border-line')}
                      >
                        <Link href={projectHref(c.projectId)} draggable={false} className="block font-medium break-words text-ink underline-offset-4 hover:underline">
                          {c.client} · {assigneeNames(c, true) ?? DESK_TEXT.notAssigned}
                        </Link>
                        <p className="text-sm break-words text-ink-2">
                          {[c.orderNumber ? `#${c.orderNumber.replace(/^#/, '')}` : null, `${c.progress ?? 0}%`, lastLogText(c.minutesSinceLastLog)].filter(Boolean).join(' · ')}
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <MoveMenu card={c} disabled={move.isPending} onMove={(s) => move.mutate({ card: c, stage: s })} />
                          <button type="button" className="text-sm text-brand underline underline-offset-4" aria-label={`Add helper ${orderTitle(c)}`} onClick={() => open({ kind: 'helper', order: c })}>
                            Add helper
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 max-md:bottom-20 z-30 flex justify-center px-4">
          <p role="alert" data-toast className="rounded-lg bg-toast px-4 py-2 text-sm text-white">
            {toast}
          </p>
        </div>
      )}
    </section>
  );
}

const REASON_TONE: Record<string, 'danger' | 'warn'> = { LATE: 'danger', DEADLINE_TODAY: 'warn', NO_LOG_48H: 'warn', SALES_NOT_ANSWERING: 'warn', TICKET_UNANSWERED_12H: 'danger', UNASSIGNED_3H: 'warn', QC_WAITING_8H: 'warn' };

/** T-380: the reasons Needs attention can be narrowed to from a link (?only=). */
const ATTENTION_ONLY = { late: { code: 'LATE', label: 'Late' }, unassigned: { code: 'UNASSIGNED_3H', label: 'Unassigned over 3 h' } } as const;
type AttentionOnly = keyof typeof ATTENTION_ONLY;
const asReason = (v: string | null | undefined): AttentionOnly | null => (v === 'late' || v === 'unassigned' ? v : null);

/** An empty list as one line that points to the next thing to do. */
type Next = { text: string; onSelect: () => void } | null;
function EmptyLine({ text, next }: { text: string; next?: Next }) {
  return (
    <p data-empty-line className={cn(panel, 'px-4 py-2.5 text-sm text-ink-2')}>
      {text.replace(/\.$/, '')}
      {next && (
        <>
          {' · '}
          <button type="button" onClick={next.onSelect} className="rounded font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
            {next.text} → view
          </button>
        </>
      )}
    </p>
  );
}

/**
 * Needs attention: each order with its reasons (late, due today, no log for 48 h, a ticket unanswered for 12 h, nobody
 * assigned for 3 h, QC waiting for 8 h). Assign or Reassign is the main action, then Escalate (to the Operation
 * Manager) and Open thread; Escalate to Sales Lead and Ask Sales stay in the menu.
 */
export function AttentionTab({ client, open, say, teamId, next, sides, reason: first = null }: Ctx & { next?: Next; /** T-380: start on the orders with one reason (the Manager's Late and Unassigned figures). */ reason?: AttentionOnly | null }) {
  const [reason, setReason] = useState(first);
  const projectHref = useThreadHref();
  const qc = useQueryClient();
  const from = listOf(ATTENTION_KEY, '/work/needs-attention', teamId, sides);
  const list = useQuery({ queryKey: from.queryKey, queryFn: () => client.request<Attention>(from.path), retry: false });
  const found = (list.data?.orders ?? []).filter((o) => !reason || o.reasons.some((r) => r.code === ATTENTION_ONLY[reason].code));
  const { shown, pager } = usePaged(found, sides);
  const [error, setError] = useState<string | null>(null);
  const escalate = useMutation({
    mutationFn: (o: AttentionOrder) => client.request<{ message?: string }>(`/work/orders/${o.orderId}/escalate-sales`, { method: 'POST' }),
    onSuccess: (res) => {
      setError(null);
      say(res?.message ?? DESK_TEXT.escalated);
    },
    onError: (e) => setError(deskError(e)),
  });
  // ADR 0068 §7: an Escalation ticket to the Operation Manager above the team.
  const toManager = useMutation({
    mutationFn: (o: AttentionOrder) => client.request<{ message?: string }>(`/work/orders/${o.orderId}/escalate`, { method: 'POST', body: {} }),
    onSuccess: (res) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
      say(res?.message ?? DESK_TEXT.escalatedToManager);
    },
    onError: (e) => setError(deskError(e)),
  });
  if (list.isError) return <ErrorState text={loadError(list.error)} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Loading />;
  return (
    <section aria-labelledby="desk-attention-heading" className="space-y-3">
      <h2 id="desk-attention-heading" className="sr-only">
        Needs attention
      </h2>
      <ErrorLine text={error} />
      {reason && (
        <p data-only={reason} className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          Showing only <Chip tone={REASON_TONE[ATTENTION_ONLY[reason].code]}>{ATTENTION_ONLY[reason].label}</Chip>
          <button type="button" onClick={() => setReason(null)} className="rounded font-medium text-brand underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35">
            Show all
          </button>
        </p>
      )}
      {found.length === 0 ? (
        next ? (
          <EmptyLine text={DESK_TEXT.noAttention} next={next} />
        ) : (
          <EmptyState text={DESK_TEXT.noAttention} />
        )
      ) : (
        <ul className={rows}>
          {shown.map((o) => (
            <RowCard
              key={o.orderId}
              actions={
                <>
                  {assigneesOf(o).length ? (
                    <Button size="sm" aria-label={`Reassign ${orderTitle(o)}`} onClick={() => open({ kind: 'reassign', order: o })}>
                      Reassign
                    </Button>
                  ) : (
                    <Button size="sm" aria-label={`Assign ${orderTitle(o)}`} onClick={() => open({ kind: 'assign', order: o })}>
                      Assign
                    </Button>
                  )}
                  <Button size="sm" variant="outline" aria-label={`Escalate ${orderTitle(o)}`} disabled={toManager.isPending} onClick={() => toManager.mutate(o)}>
                    Escalate
                  </Button>
                  <Button asChild size="sm" variant="ghost">
                    <Link href={projectHref(o.projectId)} aria-label={`Open thread ${orderTitle(o)}`}>
                      Open thread
                    </Link>
                  </Button>
                  <RowMenu
                    label={`More actions ${orderTitle(o)}`}
                    items={[
                      // One escalation at a time, as the button was while a request was on its way.
                      { label: 'Escalate to Sales Lead', onSelect: () => !escalate.isPending && escalate.mutate(o) },
                      { label: 'Ask Sales', onSelect: () => open({ kind: 'ask', order: o }) },
                    ]}
                  />
                </>
              }
            >
              <RowTitle order={o}>
                {o.reasons.map((r) => (
                  <Chip key={r.code} tone={REASON_TONE[r.code] ?? 'warn'}>
                    {reasonText(o, r, sides)}
                  </Chip>
                ))}
              </RowTitle>
              <p className={meta}>
                {[teamFact(o, sides), o.projectName, STAGE_LABEL[o.stage] ?? null, assigneeNames(o) ?? DESK_TEXT.notAssigned, o.deadlineAt ? `Due ${shortDay(o.deadlineAt)}` : null].filter(Boolean).join(' · ')}
              </p>
            </RowCard>
          ))}
        </ul>
      )}
      {pager}
    </section>
  );
}

type Ticks = Record<(typeof QC_ITEMS)[number]['key'], boolean>;
const NO_TICKS: Ticks = { matchesInstructionSheet: false, meetingActionItemsDone: false, filesAttached: false };

function QcRow({ order, client, open, say, sides }: Ctx & { order: QcOrder }) {
  const qc = useQueryClient();
  const [ticks, setTicks] = useState<Ticks>(NO_TICKS);
  const [error, setError] = useState<string | null>(null);
  const pass = useMutation({
    mutationFn: () => client.request<{ message?: string }>(`/work/orders/${order.orderId}/qc-pass`, { method: 'POST', body: { checklist: ticks } }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
      say(res?.message ?? DESK_TEXT.passed);
    },
    onError: (e) => setError(deskError(e)),
  });
  return (
    <RowCard
      actions={
        <>
          <Button
            size="sm"
            aria-label={`QC pass ${orderTitle(order)}`}
            disabled={pass.isPending}
            onClick={() => {
              // All three ticks are required; the server checks the same rule.
              if (!QC_ITEMS.every((i) => ticks[i.key])) return setError(DESK_TEXT.tickAll);
              setError(null);
              pass.mutate();
            }}
          >
            QC pass
          </Button>
          <Button size="sm" variant="outline" aria-label={`Send back ${orderTitle(order)}`} onClick={() => open({ kind: 'send-back', order, assigneeName: assigneeNames(order) })}>
            Send back
          </Button>
        </>
      }
    >
      <RowTitle order={order} />
      <p className={meta}>{[teamFact(order, sides), order.projectName, assigneeNames(order), order.deadlineAt ? `Due ${shortDay(order.deadlineAt)}` : null].filter(Boolean).join(' · ')}</p>
      <fieldset aria-label={`Checklist ${orderTitle(order)}`} className="flex flex-col gap-x-5 pt-1 lg:flex-row lg:flex-wrap">
        {QC_ITEMS.map((item) => (
          <label key={item.key} className="flex min-h-8 items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="accent-brand"
              checked={ticks[item.key]}
              onChange={(e) => {
                setError(null);
                setTicks((t) => ({ ...t, [item.key]: e.target.checked }));
              }}
            />
            {item.label}
          </label>
        ))}
      </fieldset>
      <ErrorLine text={error} />
    </RowCard>
  );
}

/** QC: the orders waiting, each with the three checklist items, QC pass and Send back. */
export function QcTab(ctx: Ctx) {
  const from = listOf(QC_KEY, '/work/qc', ctx.teamId, ctx.sides);
  const list = useQuery({ queryKey: from.queryKey, queryFn: () => ctx.client.request<QcList>(from.path), retry: false });
  const { shown, pager } = usePaged(list.data?.orders ?? [], ctx.sides);
  if (list.isError) return <ErrorState text={loadError(list.error)} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Loading />;
  return (
    <section aria-labelledby="desk-qc-heading" className="space-y-3">
      <h2 id="desk-qc-heading" className="sr-only">
        QC
      </h2>
      {list.data.orders.length === 0 ? (
        <EmptyState text={DESK_TEXT.noQc} />
      ) : (
        <ul className={rows}>
          {shown.map((o) => (
            <QcRow key={o.orderId} order={o} {...ctx} />
          ))}
        </ul>
      )}
      {pager}
    </section>
  );
}

/**
 * T-323: who covers the Lead, in one line, with the link to the Team page where it is set (Backup and off today).
 * Shown for a desk of one team; nothing when the server does not let the person read the backups.
 */
function BackupLine({ teamId, client }: { teamId: string; client: ApiClient }) {
  const list = useQuery({ queryKey: backupsKey(teamId), queryFn: () => client.request<BackupList>(`/ops-teams/${teamId}/backups`), retry: false, refetchOnWindowFocus: false });
  const d = list.data;
  if (!d || !Array.isArray(d.items)) return null;
  const item = d.items.find((i) => i.coversToday) ?? d.items[0] ?? null;
  const named = item?.backup.name ?? d.deputy?.name ?? null;
  const who = named ?? 'not set';
  const away = item ? `${formatDay(item.awayFrom)} to ${formatDay(item.awayTo)}` : 'no dates set';
  // T-327: with nobody to stand in, the line turns amber: a team with no backup stops when its Lead is away.
  return (
    <p
      data-backup-line
      data-tone={named ? undefined : 'warn'}
      className={cn('flex flex-wrap items-baseline gap-x-2 text-sm', named ? 'border-t border-line pt-3 text-ink-2' : 'rounded-lg bg-chip-warn-bg px-3 py-2 text-chip-warn-ink')}
    >
      <span>
        Backup: <span className={cn('font-medium', named && 'text-ink')}>{who}</span> · Away: <span className={cn('font-medium', named && 'text-ink')}>{away}</span>
      </span>
      <Link href={`/team?unit=${encodeURIComponent(teamId)}`} className={cn('font-medium underline underline-offset-4', named ? 'text-brand' : 'text-chip-warn-ink')}>
        {item ? 'Change' : 'Set backup'}
      </Link>
    </p>
  );
}

/** The Ops desk page. The server decides who may see it; anyone else gets one plain sentence. */
const VIEWS: View[] = ['new', 'board', 'attention', 'qc', 'mine', 'escalations'];
const VIEW_TITLE: Record<View, string> = { new: 'New orders', board: 'Board', attention: 'Needs attention', qc: 'QC waiting', mine: 'Projects', escalations: 'Escalations' };

export function OpsDeskScreen({
  client = defaultApi,
  teamName,
  team: teamParam,
  tab,
  focus = null,
  reason = null,
  withSummary = true,
  mine = false,
  title = DESK_TEXT.title,
  lead = false,
  onlyTeam = null,
  escalations = null,
  sideFilters = null,
  teamNames = NO_NAMES,
}: {
  /** ADR 0098: the Super Admin's Operation and Sales team filters. */
  sideFilters?: SideFilterState | null;
  teamNames?: ReadonlyMap<string, string>;
  client?: ApiClient;
  teamName?: string | null;
  /** T-322: start on this team's new orders (?team=). */
  team?: string;
  /** T-322: start on this list (?tab=new; T-323: ?tab=mine). The page starts on New orders when the link names none (ADR 0091: no Open tickets tab). */
  tab?: string;
  /** T-380: what My projects opens on (?only=, ?person=, ?list=). */
  focus?: ProjectsFocus | null;
  /** T-380: Needs attention opens on one reason (?only=late, ?only=unassigned). */
  reason?: AttentionOnly | null;
  /** T-322: ask for the team summary; false for someone with no dashboard. */
  withSummary?: boolean;
  /** T-323: the person is in an Operation team, so they have projects of their own ("My projects", T-335). */
  mine?: boolean;
  /** T-323: "My dashboard", or "Ops desk" for the Super Admin. */
  title?: string;
  /** T-327: the Lead's view: four boxes on top (no team block, no Manpower) and the team's "My projects" (T-335). */
  lead?: boolean;
  /** T-327: a Manager opened this one team's Lead view: every list is asked for that team only. */
  onlyTeam?: { teamId: string; teamName: string } | null;
  /** T-347: the open Escalations of the team (from GET /work/dashboard); null when the person has no dashboard. */
  escalations?: Escalation[] | null;
}) {
  const only = onlyTeam?.teamId ?? null;
  const greeting = useGreeting();
  const tickets = useWorkCounts()?.myTickets ?? 0;
  const sides: Sides | null = sideFilters ? { qs: sideFilters.apply(new URLSearchParams()).toString(), key: sideFilters.key, teamName: (id) => (teamNames.size ? (teamNames.get(id ?? '') ?? 'No team') : null) } : null;
  const deskList = listOf(DESK_KEY, '/work/ops-desk', only, sides);
  const desk = useQuery({ queryKey: deskList.queryKey, queryFn: () => client.request<Desk>(deskList.path), retry: false, placeholderData: sides ? keepPreviousData : undefined });
  const [wanted, setView] = useState<View>(VIEWS.includes(tab as View) ? (tab as View) : 'new');
  // T-335: "My projects" (Running, Maintenance, Delivered). A Lead always has it, for the whole team; so does a
  // Manager on one team's Lead view. Anyone else only when they are in an Operation team themself.
  const hasMine = lead || mine;
  // T-380: a Lead with no list named in the address sees the summary; every other case is one list on its own page.
  const summaryOnly = lead && !VIEWS.includes(tab as View);
  const to = (l: DeskList = {}) => deskHref({ team: only ?? teamParam, ...l });
  const myProjects = useMyProjects(only, hasMine);
  const view: View = (wanted === 'mine' && !hasMine) || (wanted === 'escalations' && !escalations) ? 'new' : wanted;
  // T-322: the team summary on top. Someone with no dashboard (the backup standing in) sees no summary, and the page does not ask for it.
  const summary = useTeamDashboard({ client, enabled: withSummary && !lead }).data;
  const [pickedTeam, setPickedTeam] = useState<string | null>(teamParam || null);
  const [dialog, setDialog] = useState<Open | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const close = useCallback(() => setDialog(null), []);
  const ctx: Ctx = { client, open: setDialog, say: setNote, teamId: only, sides };
  const go = (v: View) => {
    setNote(null);
    setView(v);
  };

  const data = desk.data;
  // The team filter narrows New orders, and only to a team this desk covers.
  const team = pickedTeam && data?.teams.includes(pickedTeam) ? pickedTeam : null;
  const newOrders = data ? (team ? data.newOrders.filter((o) => o.teamId === team) : data.newOrders) : [];
  const teamLabelText = team ? (onlyTeam?.teamName ?? summary?.teams.find((t) => t.teamId === team)?.teamName ?? 'One team') : null;
  // Unassigned of an Operation team this desk covers opens here, in place; everything else follows its link.
  const onBox: BoxAction = (t, box) => {
    if (t.side !== 'OPERATION' || !data?.teams.includes(t.teamId) || box !== 'unassigned') return false;
    setPickedTeam(t.teamId);
    go('new');
    return true;
  };
  const newCount = team ? newOrders.length : (data?.counts.newOrders ?? 0);
  const atRisk = data?.counts.atRisk ?? 0;
  const late = data?.counts.late ?? 0;
  const qcWaiting = data?.counts.qcWaiting ?? 0;
  // The four counts and the old tab row in one place. At risk opens Needs attention, QC waiting opens QC.
  const pills: { value: View; label: string; count?: number; tone?: 'danger' | 'warn' }[] = lead
    ? [
        { value: 'new', label: 'New / Unassigned', count: newCount, tone: 'warn' },
        { value: 'attention', label: 'Needs attention', count: atRisk, tone: 'danger' },
        { value: 'qc', label: 'QC waiting', count: qcWaiting },
        { value: 'board', label: 'Board' },
        ...(hasMine ? [{ value: 'mine' as const, label: 'Projects', count: myProjects.data?.counts.running }] : []),
        ...(escalations?.length || view === 'escalations' ? [{ value: 'escalations' as const, label: 'Escalations', count: escalations?.length ?? 0, tone: 'danger' as const }] : []),
      ]
    : [
        { value: 'new', label: 'New orders', count: newCount },
        { value: 'qc', label: 'QC waiting', count: qcWaiting },
        { value: 'attention', label: 'At risk', count: atRisk, tone: 'danger' },
        { value: 'board', label: 'Board' },
        ...(hasMine ? [{ value: 'mine' as const, label: 'Projects', count: myProjects.data?.counts.running }] : []),
      ];
  // T-347 / ADR 0086: the Lead's cards, the same as the Manager's in the same order. Late and At risk are counted on
  // the team's My projects rows and open that list on the filter; Unassigned and QC waiting open the desk's own lists
  // (where the Lead assigns and passes QC); Escalations opens its section below.
  const pc = myProjects.data?.counts;
  const boxes = opsCards({
    late: { value: pc?.late ?? late, hint: 'Deadline passed', href: to({ tab: 'mine', only: 'late' }) },
    atRisk: { value: pc?.atRisk ?? 0, hint: 'Due in 2 days', href: to({ tab: 'mine', only: 'atRisk' }) },
    unassigned: { value: newCount, hint: 'Orders nobody has yet', href: to({ tab: 'new' }) },
    qc: { value: qcWaiting, hint: 'Submitted for QC', href: to({ tab: 'qc' }) },
    ...(escalations ? { escalations: { value: escalations.length, hint: 'Waiting on the Manager', href: to({ tab: 'escalations' }) } } : {}),
  });
  // ADR 0100: what the Lead must do next. The tickets are the threads whose turn is theirs (the number in the menu); they
  // are left out when a Manager looks at one team.
  const myTickets = onlyTeam ? 0 : tickets;
  const lateNow = pc?.late ?? late;
  const needs: Need[] = [
    { key: 'unassigned', icon: Inbox, count: newCount, text: count(newCount, 'project is unassigned', 'projects are unassigned'), detail: 'Give each one to someone in the team.', action: newCount === 1 ? 'Assign' : undefined, href: to({ tab: 'new' }) },
    { key: 'qc', icon: ClipboardCheck, count: qcWaiting, text: count(qcWaiting, 'project waits for your QC', 'projects wait for your QC'), detail: 'Pass it or send it back.', action: qcWaiting === 1 ? 'Check it' : undefined, href: to({ tab: 'qc' }) },
    { key: 'tickets', icon: Ticket, count: myTickets, text: count(myTickets, 'ticket waits for your reply', 'tickets wait for your reply'), detail: 'Sales is waiting for an answer.', action: myTickets === 1 ? 'Reply' : undefined, href: '/my-work' },
    { key: 'late', icon: AlarmClock, count: lateNow, text: count(lateNow, 'project is late', 'projects are late'), detail: 'The due date has passed.', href: to({ tab: 'mine', only: 'late' }) },
  ];
  // An empty list points to the next list with something in it.
  const nextFrom = (self: View): Next => {
    const order: { view: View; n: number; text: string }[] = [
      { view: 'attention', n: atRisk, text: `${atRisk} ${atRisk === 1 ? 'order needs' : 'orders need'} attention` },
      { view: 'new', n: newCount, text: `${newCount} new ${newCount === 1 ? 'order' : 'orders'} to assign` },
      { view: 'qc', n: qcWaiting, text: `${qcWaiting} waiting for QC` },
    ];
    const hit = lead ? order.find((o) => o.view !== self && o.n > 0) : undefined;
    return hit ? { text: hit.text, onSelect: () => go(hit.view) } : null;
  };
  // A Manager's desk covers several teams, so their own team's name would be wrong there.
  const who = onlyTeam ? onlyTeam.teamName : data && data.teams.length > 1 ? `${data.teams.length} teams` : teamName || null;
  // A project opened from a tab opens its own thread page; Back returns to this tab.
  const threadFrom = sides ? `/ops-desk?tab=${view}${sideFilters!.ops.length ? `&ops=${sideFilters!.ops.join(',')}` : ''}${sideFilters!.sales.length ? `&sales=${sideFilters!.sales.join(',')}` : ''}` : to(view === 'mine' ? { tab: view, only: focus?.only, person: focus?.person, list: focus?.tab } : { tab: view });
  return (
    <ThreadFrom.Provider value={threadFrom}>
    <div className="w-full space-y-4">
      {sides ? (
        <PageHeader title={title} subtitle="Orders of every Operation team: assign new ones, pass QC, and see what is at risk." />
      ) : summaryOnly ? (
        <PageHeader back={onlyTeam ? { href: deskHref(), label: 'All teams' } : undefined} title={onlyTeam ? onlyTeam.teamName : greeting} subtitle={onlyTeam ? undefined : (who ?? undefined)} />
      ) : lead ? (
        <PageHeader back={{ href: to(), label: onlyTeam ? `Back to ${onlyTeam.teamName}` : BACK_TO_DASHBOARD }} title={VIEW_TITLE[view]} subtitle={who ?? undefined} />
      ) : (
        <PageHeader title={title} subtitle={who ?? undefined} />
      )}
      {sideFilters && <SideFilters state={sideFilters} onChange={() => setNote(null)} />}
      {desk.isError ? (
        isForbidden(desk.error) ? (
          <p role="alert" className="text-sm text-ink">
            {TEXT.notAllowed}
          </p>
        ) : (
          <ErrorState text={TEXT.loadFailed} onRetry={() => void desk.refetch()} />
        )
      ) : !data ? (
        <Loading />
      ) : (
        <>
          {data.backupFor.map((b) => (
            <p key={b.teamId} role="status" className="rounded-lg bg-paper shadow-card px-4 py-2 text-sm text-ink">
              You are backup for {b.leadName} until {shortDay(b.until)}.
            </p>
          ))}
          {summaryOnly && <NeedsNow needs={needs} />}
          {summaryOnly && <StatBoxes boxes={boxes} />}
          {summaryOnly && (
            <section aria-labelledby="members-heading" className="space-y-3">
              <h2 id="members-heading" className={sectionHeading}>
                Team <span className="font-sans text-sm font-medium text-ink-2">worst first</span>
              </h2>
              {myProjects.data ? <MemberTable members={myProjects.data.members ?? []} hrefOf={(f) => to({ tab: 'mine', person: f.person, only: f.only, list: f.tab })} /> : myProjects.isError ? null : <Skeleton className="h-32 rounded-xl" />}
            </section>
          )}
          {!lead && summary && summary.teams.length > 0 && (
            <div className="space-y-2">
              {/* A Lead reads one team; a Manager reads the totals, then every team under them. */}
              <h2 className="px-1 font-display text-base font-semibold text-ink">
                {summary.teams.length > 1 ? 'Your teams' : 'Your team'}
                {summary.teams.length > 1 && <span className="font-normal text-ink-3"> · {summary.teams.length}</span>}
              </h2>
              <TeamSummary
                data={summary}
                onBox={onBox}
                // The box whose list is on screen: the picked team's, or the only team's.
                currentTeamId={team ?? (summary.teams.length === 1 && data.teams.includes(summary.teams[0].teamId) ? summary.teams[0].teamId : null)}
                currentBox={view === 'new' ? 'unassigned' : null}
                foldAfter={4}
                boxes={MY_DASHBOARD_BOXES}
              />
            </div>
          )}
          {summaryOnly ? (
            <QuickLinks
              links={[
                { label: 'All projects', href: to({ tab: 'mine' }), count: pc?.running },
                { label: 'Needs attention', href: to({ tab: 'attention' }), count: atRisk },
                { label: 'Board', href: to({ tab: 'board' }) },
              ]}
            />
          ) : (
            <FilterPills label="Ops desk lists" options={pills} value={view} onChange={go} />
          )}
          {note && (
            <p role="status" className="rounded-lg bg-brand-soft px-4 py-2 text-sm text-ink">
              {note}
            </p>
          )}
          {!summaryOnly && (
            <>
              {view === 'new' && team && !onlyTeam && !sides && (
                <p className="text-sm text-ink-2">
                  {`New orders of ${teamLabelText} · `}
                  <button type="button" onClick={() => setPickedTeam(null)} className="font-semibold underline">
                    Show all teams
                  </button>
                </p>
              )}
              {view === 'new' && <NewOrders key={sides?.key} orders={newOrders} {...ctx} next={nextFrom('new')} />}
              {view === 'board' && <BoardTab {...ctx} />}
              {view === 'attention' && <AttentionTab key={sides?.key} {...ctx} reason={reason} next={nextFrom('attention')} />}
              {view === 'qc' && <QcTab key={sides?.key} {...ctx} />}
              {view === 'mine' && <MyProjects teamId={only} heading={false} focus={focus} />}
              {view === 'escalations' && escalations && <EscalationsSection heading={false} escalations={escalations} />}
              {view === 'new' && data.teams.length === 1 && !sides && <BackupLine teamId={data.teams[0]} client={client} />}
            </>
          )}
        </>
      )}
      {dialog && (dialog.kind === 'assign' || dialog.kind === 'reassign') && <AssignDialog noPastDate={!!sides} order={target(dialog.order)} reassign={dialog.kind === 'reassign'} client={client} onClose={close} onDone={setNote} />}
      {dialog?.kind === 'ask' && <AskSalesDialog order={target(dialog.order)} client={client} onClose={close} onDone={setNote} />}
      {dialog?.kind === 'send-back' && <SendBackDialog order={target(dialog.order)} assigneeName={dialog.assigneeName} client={client} onClose={close} onDone={setNote} />}
      {dialog?.kind === 'helper' && <HelperDialog projectId={dialog.order.projectId} clientName={dialog.order.client} client={client} onClose={close} />}
    </div>
    </ThreadFrom.Provider>
  );
}

/** The Super Admin's desk, filtered by Operation and Sales teams. An old ?team= link starts on that Operation team. */
function AdminDesk({ team, tab, mine }: { team?: string; tab: string; mine: boolean }) {
  const filters = useSideFilters({ ops: team });
  const units = useOrgTree().data?.units;
  const teamNames = useMemo(() => new Map((units ?? []).map((u) => [u.id, u.name])), [units]);
  return <OpsDeskScreen tab={tab} withSummary={false} mine={mine} title={DESK_TEXT.adminTitle} sideFilters={filters} teamNames={teamNames} />;
}

/**
 * My dashboard as the page shows it (T-323, T-327). The access answer picks the view, and each view's own route
 * checks again:
 *   a member of an Operation team   their own orders and tickets
 *   a Lead or the backup today      the Lead's desk of their team
 *   an Operation Manager            the oversight view of every team under them; a row opens that team's Lead view
 *   the Super Admin                 the orders of every team with the two team filters (ADR 0098)
 * Anyone else gets the desk's one plain "not allowed" sentence.
 */
export function OpsDesk({ team, tab, only, person, list }: { team?: string; tab?: string; /** T-380: the filter the list opens on. */ only?: string; person?: string; list?: string } = {}) {
  const { user } = useSession();
  const access = useAccess();
  const a = access.data;
  const admin = a?.systemRole === 'SUPER_ADMIN';
  const member = !!a && !seesOpsDesk(a) && seesMyTasks(a);
  const withSummary = seesDashboard(a);
  // The same answer the Manager view reads; it tells a Manager (teams under a line) from a Lead (their own team).
  const summary = useTeamDashboard({ enabled: !!a && withSummary && !admin && !member });
  const focus: ProjectsFocus = { only: asOnly(only), person: person || null, tab: asList(list) ?? 'running' };
  // A new address is a new page: the list, its filter and its dialogs start again.
  const page = [team, tab, only, person, list].join('|');
  if (access.isPending) return <Loading />;
  if (member && tab) return <MyProjectsPage key={page} focus={focus} />;
  if (member) return <MyDashboardScreen teamName={user?.teamName} withSummary={withSummary} />;
  // ADR 0098: orders only; the team numbers are on the Dashboard.
  if (admin) return <AdminDesk team={team} tab={tab ?? 'new'} mine={seesMyTasks(a)} />;
  if (withSummary && summary.isPending) return <Loading />;
  if (isOpsManagerView(summary.data)) {
    const opened = team ? summary.data.oversight.teams.find((t) => t.teamId === team) : undefined;
    // A team under the Manager opens as its Lead view (read and reassign); any other id falls back to the overview.
    if (opened)
      return (
        <OpsDeskScreen
          key={page}
          lead
          tab={tab}
          focus={focus}
          reason={asReason(only)}
          withSummary={false}
          onlyTeam={{ teamId: opened.teamId, teamName: opened.teamName }}
          escalations={summary.data.oversight.escalations.filter((e) => e.teamId === opened.teamId)}
        />
      );
    if (tab === 'week') return <ManagerWeek data={summary.data} />;
    // T-380: the same lists across every team under the Manager.
    if (VIEWS.includes(tab as View)) return <OpsDeskScreen key={page} lead tab={tab} focus={focus} reason={asReason(only)} withSummary={false} escalations={summary.data.oversight.escalations} />;
    return <ManagerDashboard data={summary.data} />;
  }
  return <OpsDeskScreen key={page} lead teamName={user?.teamName} team={team} tab={tab} focus={focus} reason={asReason(only)} withSummary={false} mine={seesMyTasks(a)} escalations={summary.data?.oversight?.escalations ?? null} />;
}
