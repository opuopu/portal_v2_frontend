'use client';

import { OrderSummary } from '@/components/ai/order-summary';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { OffTodayList } from '@/components/team/ops-backup';
import { cn } from '@/lib/utils';
import { api as defaultApi, type ApiClient } from '@/lib/api';
import { isWebUrl } from '@/lib/ops/types';
import { TEXT } from '@/lib/shifts';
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
import { AskSalesDialog, AssignDialog, ErrorLine, HelperDialog, SendBackDialog } from './ops-desk-dialogs';

// T-303, T-304 (ADR 0060 §6, C8): the Ops desk. Four cards that open their lists, New orders with Assign, and the
// Board, Needs attention and QC tabs. Text is from docs/03-design/v4-ui-wording.md 3.5 to 3.11.

type View = 'new' | 'tickets' | 'board' | 'attention' | 'qc';
type OrderRef = { orderId: string; projectId: string; client: string; orderNumber: string | null };
type Open =
  | { kind: 'assign' | 'reassign' | 'ask'; order: OrderRef }
  | { kind: 'helper'; order: OrderRef }
  | { kind: 'send-back'; order: OrderRef; assigneeName: string | null };
type Ctx = { client: ApiClient; open: (o: Open) => void; say: (message: string) => void };

const target = (o: OrderRef) => ({ orderId: o.orderId, projectId: o.projectId, client: o.client, title: orderTitle(o) });
const projectHref = (projectId: string) => `/my-work?project=${projectId}`;
const panel = 'rounded-xl border border-line bg-paper';
const loadError = (e: unknown) => (isForbidden(e) ? deskError(e) : TEXT.loadFailed);

const Loading = () => (
  <div className="space-y-2" aria-busy="true">
    <Skeleton className="h-14" />
    <Skeleton className="h-14" />
  </div>
);

const ProjectLink = ({ order }: { order: OrderRef }) => (
  <Link href={projectHref(order.projectId)} className="font-medium text-ink underline-offset-4 hover:underline">
    {orderTitle(order)}
  </Link>
);

/** New orders: not assigned yet. Assign, the one-click "Assign to <last assignee>", Ask Sales and Add helper. */
export function NewOrders({ orders, client, open, say }: Ctx & { orders: NewOrder[] }) {
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const quick = useMutation({
    mutationFn: (o: NewOrder) => client.request<{ message?: string }>(`/work/orders/${o.orderId}/assign`, { method: 'POST', body: { assigneeId: o.suggestion!.userId } }),
    onSuccess: (res, o) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
      say(res?.message ?? `Assigned to ${o.suggestion!.name}.`);
    },
    onError: (e) => setError(deskError(e)),
  });
  return (
    <section aria-labelledby="desk-new-heading" className="space-y-3">
      <h2 id="desk-new-heading">New orders</h2>
      <ErrorLine text={error} />
      {orders.length === 0 ? (
        <EmptyState text={DESK_TEXT.noNewOrders} />
      ) : (
        <ul className={cn(panel, 'divide-y divide-line')}>
          {orders.map((o) => (
            <li key={o.orderId} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <ProjectLink order={o} />
                {o.risk && (
                  <span className="flex items-center gap-1.5 text-[13px] text-ink-2">
                    Risk <Chip tone={o.risk.code === 'LATE' ? 'danger' : 'warn'}>{o.risk.label}</Chip>
                  </span>
                )}
              </div>
              <p className="text-[13px] break-words text-ink-2">
                {[o.projectName, o.profileName, o.deadlineAt ? `Due ${shortDay(o.deadlineAt)}` : null].filter(Boolean).join(' · ')}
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
              <div className="flex flex-wrap gap-2">
                <Button size="sm" aria-label={`Assign ${orderTitle(o)}`} onClick={() => open({ kind: 'assign', order: o })}>
                  Assign
                </Button>
                {o.suggestion && (
                  <Button size="sm" variant="outline" disabled={quick.isPending} onClick={() => quick.mutate(o)}>
                    {o.suggestion.label || `Assign to ${o.suggestion.name}`}
                  </Button>
                )}
                <Button size="sm" variant="outline" aria-label={`Ask Sales ${orderTitle(o)}`} onClick={() => open({ kind: 'ask', order: o })}>
                  Ask Sales
                </Button>
                <Button size="sm" variant="ghost" aria-label={`Add helper ${orderTitle(o)}`} onClick={() => open({ kind: 'helper', order: o })}>
                  Add helper
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function OpenTickets({ desk }: { desk: Desk }) {
  return (
    <section aria-labelledby="desk-tickets-heading" className="space-y-3">
      <h2 id="desk-tickets-heading">Open tickets</h2>
      {desk.openTickets.length === 0 ? (
        <EmptyState text={DESK_TEXT.noTickets} />
      ) : (
        <ul className={cn(panel, 'divide-y divide-line')}>
          {desk.openTickets.map((t) => (
            <li key={t.id} className="px-4 py-3 text-sm">
              <Link href={projectHref(t.projectId)} className="font-medium text-ink underline-offset-4 hover:underline">
                {t.name} · {orderTitle(t)}
              </Link>
              <p className="text-[13px] break-words text-ink-2">{[t.projectName, t.ownerLine, t.ageText].filter(Boolean).join(' · ')}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The Move menu on a board card. Every other column is offered; the server refuses the ones a Lead may not use. */
function MoveMenu({ card, onMove, disabled }: { card: BoardCard; onMove: (stage: Stage) => void; disabled: boolean }) {
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shown) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setShown(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setShown(false);
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', key);
    };
  }, [shown]);
  return (
    <div ref={box} className="relative">
      <Button size="sm" variant="outline" aria-haspopup="menu" aria-expanded={shown} aria-label={`Move ${orderTitle(card)}`} disabled={disabled} onClick={() => setShown((v) => !v)}>
        Move
      </Button>
      {shown && (
        <div role="menu" className="absolute top-full left-0 z-20 mt-1 min-w-44 rounded-lg border border-line bg-paper p-1">
          {BOARD_STAGES.filter((s) => s !== card.stage).map((s) => (
            <button
              key={s}
              type="button"
              role="menuitem"
              className="flex h-8 w-full items-center rounded-md px-2 text-left text-sm text-ink hover:bg-surface"
              onClick={() => {
                setShown(false);
                onMove(s);
              }}
            >
              {STAGE_LABEL[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Board: five columns by stage. A card moves with its Move menu; a refused move shows the server's sentence. */
export function BoardTab({ client, open, say }: Ctx) {
  const qc = useQueryClient();
  const board = useQuery({ queryKey: BOARD_KEY, queryFn: () => client.request<Board>('/work/board'), retry: false });
  const [error, setError] = useState<string | null>(null);
  const move = useMutation({
    mutationFn: (v: { card: BoardCard; stage: Stage }) => client.request<{ message?: string }>(`/work/orders/${v.card.orderId}/stage`, { method: 'POST', body: { stage: v.stage } }),
    onSuccess: (res, v) => {
      setError(null);
      void qc.invalidateQueries({ queryKey: OPS_DESK_KEY });
      say(res?.message ?? `Moved to ${STAGE_LABEL[v.stage]}.`);
    },
    onError: (e) => setError(deskError(e)),
  });
  if (board.isError) return <ErrorState text={loadError(board.error)} onRetry={() => void board.refetch()} />;
  if (!board.data) return <Loading />;
  const cardsOf = (stage: Stage) => board.data.columns.find((c) => c.stage === stage)?.cards ?? [];
  return (
    <section aria-label="Board" className="space-y-3">
      <ErrorLine text={error} />
      <div className="flex flex-col gap-3 lg:flex-row lg:overflow-x-auto lg:pb-2">
        {BOARD_STAGES.map((stage) => {
          const cards = cardsOf(stage);
          return (
            <section key={stage} aria-label={STAGE_LABEL[stage]} className="min-w-0 rounded-xl border border-line bg-surface-2 p-2 lg:min-w-[210px] lg:flex-1">
              <h3 className="flex items-center justify-between px-1 pb-2 text-sm font-semibold">
                {STAGE_LABEL[stage]}
                <span className="text-[13px] font-normal text-ink-2">{cards.length}</span>
              </h3>
              {cards.length === 0 ? (
                <p className="px-1 py-3 text-[13px] text-ink-2">{DESK_TEXT.emptyColumn}</p>
              ) : (
                <ul className="space-y-2">
                  {cards.map((c) => (
                    <li key={c.orderId} className={cn(panel, 'space-y-1.5 p-3 text-sm')}>
                      <Link href={projectHref(c.projectId)} className="block font-medium break-words text-ink underline-offset-4 hover:underline">
                        {c.client} · {c.assignee?.name ?? DESK_TEXT.notAssigned}
                      </Link>
                      <p className="text-[13px] break-words text-ink-2">
                        {[c.orderNumber ? `#${c.orderNumber.replace(/^#/, '')}` : null, `${c.progress ?? 0}%`, lastLogText(c.minutesSinceLastLog)].filter(Boolean).join(' · ')}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <MoveMenu card={c} disabled={move.isPending} onMove={(s) => move.mutate({ card: c, stage: s })} />
                        <button type="button" className="text-[13px] text-brand underline underline-offset-4" aria-label={`Add helper ${orderTitle(c)}`} onClick={() => open({ kind: 'helper', order: c })}>
                          Add helper
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </section>
  );
}

const REASON_TONE: Record<string, 'danger' | 'warn'> = { LATE: 'danger', DEADLINE_TODAY: 'warn', NO_LOG_48H: 'warn', SALES_NOT_ANSWERING: 'warn' };

/** Needs attention: each order with its reasons, and Reassign, Escalate to Sales Lead and Ask Sales. */
export function AttentionTab({ client, open, say }: Ctx) {
  const list = useQuery({ queryKey: ATTENTION_KEY, queryFn: () => client.request<Attention>('/work/needs-attention'), retry: false });
  const [error, setError] = useState<string | null>(null);
  const escalate = useMutation({
    mutationFn: (o: AttentionOrder) => client.request<{ message?: string }>(`/work/orders/${o.orderId}/escalate-sales`, { method: 'POST' }),
    onSuccess: (res) => {
      setError(null);
      say(res?.message ?? DESK_TEXT.escalated);
    },
    onError: (e) => setError(deskError(e)),
  });
  if (list.isError) return <ErrorState text={loadError(list.error)} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Loading />;
  return (
    <section aria-labelledby="desk-attention-heading" className="space-y-3">
      <h2 id="desk-attention-heading">Needs attention</h2>
      <ErrorLine text={error} />
      {list.data.orders.length === 0 ? (
        <EmptyState text={DESK_TEXT.noAttention} />
      ) : (
        <ul className={cn(panel, 'divide-y divide-line')}>
          {list.data.orders.map((o) => (
            <li key={o.orderId} className="space-y-2 px-4 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <ProjectLink order={o} />
                {o.reasons.map((r) => (
                  <Chip key={r.code} tone={REASON_TONE[r.code] ?? 'warn'}>
                    {r.label}
                  </Chip>
                ))}
              </div>
              <p className="text-[13px] break-words text-ink-2">
                {[o.projectName, STAGE_LABEL[o.stage] ?? null, o.assignee?.name ?? DESK_TEXT.notAssigned, o.deadlineAt ? `Due ${shortDay(o.deadlineAt)}` : null].filter(Boolean).join(' · ')}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" aria-label={`Reassign ${orderTitle(o)}`} onClick={() => open({ kind: 'reassign', order: o })}>
                  Reassign
                </Button>
                <Button size="sm" variant="outline" aria-label={`Escalate to Sales Lead ${orderTitle(o)}`} disabled={escalate.isPending} onClick={() => escalate.mutate(o)}>
                  Escalate to Sales Lead
                </Button>
                <Button size="sm" variant="outline" aria-label={`Ask Sales ${orderTitle(o)}`} onClick={() => open({ kind: 'ask', order: o })}>
                  Ask Sales
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type Ticks = Record<(typeof QC_ITEMS)[number]['key'], boolean>;
const NO_TICKS: Ticks = { matchesInstructionSheet: false, meetingActionItemsDone: false, filesAttached: false };

function QcRow({ order, client, open, say }: Ctx & { order: QcOrder }) {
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
    <li className="space-y-2 px-4 py-3">
      <div className="text-sm">
        <ProjectLink order={order} />
      </div>
      <p className="text-[13px] break-words text-ink-2">{[order.projectName, order.assignee?.name, order.deadlineAt ? `Due ${shortDay(order.deadlineAt)}` : null].filter(Boolean).join(' · ')}</p>
      <fieldset aria-label={`Checklist ${orderTitle(order)}`} className="space-y-1">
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
      <div className="flex flex-wrap gap-2">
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
        <Button size="sm" variant="outline" aria-label={`Send back ${orderTitle(order)}`} onClick={() => open({ kind: 'send-back', order, assigneeName: order.assignee?.name ?? null })}>
          Send back
        </Button>
      </div>
    </li>
  );
}

/** QC: the orders waiting, each with the three checklist items, QC pass and Send back. */
export function QcTab(ctx: Ctx) {
  const list = useQuery({ queryKey: QC_KEY, queryFn: () => ctx.client.request<QcList>('/work/qc'), retry: false });
  if (list.isError) return <ErrorState text={loadError(list.error)} onRetry={() => void list.refetch()} />;
  if (!list.data) return <Loading />;
  return (
    <section aria-labelledby="desk-qc-heading" className="space-y-3">
      <h2 id="desk-qc-heading">QC</h2>
      {list.data.orders.length === 0 ? (
        <EmptyState text={DESK_TEXT.noQc} />
      ) : (
        <ul className={cn(panel, 'divide-y divide-line')}>
          {list.data.orders.map((o) => (
            <QcRow key={o.orderId} order={o} {...ctx} />
          ))}
        </ul>
      )}
    </section>
  );
}

const TABS: { view: View; label: string }[] = [
  { view: 'board', label: 'Board' },
  { view: 'attention', label: 'Needs attention' },
  { view: 'qc', label: 'QC' },
];

/** The Ops desk page. The server decides who may see it; anyone else gets one plain sentence. */
export function OpsDeskScreen({ client = defaultApi }: { client?: ApiClient }) {
  const desk = useQuery({ queryKey: DESK_KEY, queryFn: () => client.request<Desk>('/work/ops-desk'), retry: false });
  const [view, setView] = useState<View>('new');
  const [dialog, setDialog] = useState<Open | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const close = useCallback(() => setDialog(null), []);
  const ctx: Ctx = { client, open: setDialog, say: setNote };
  const go = (v: View) => {
    setNote(null);
    setView(v);
  };

  const data = desk.data;
  const cards: { view: View; label: string; count: number }[] = [
    { view: 'new', label: 'New orders', count: data?.counts.newOrders ?? 0 },
    { view: 'qc', label: 'QC waiting', count: data?.counts.qcWaiting ?? 0 },
    { view: 'attention', label: 'At risk', count: data?.counts.atRisk ?? 0 },
    { view: 'tickets', label: 'Open tickets', count: data?.counts.openTickets ?? 0 },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <h1>{DESK_TEXT.title}</h1>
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
            <p key={b.teamId} role="status" className="rounded-lg border border-line bg-surface-2 px-4 py-2 text-[13px] text-ink">
              You are backup for {b.leadName} until {shortDay(b.until)}.
            </p>
          ))}
          <ul aria-label="Summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {cards.map((c) => (
              <li key={c.label}>
                <button
                  type="button"
                  aria-pressed={view === c.view}
                  onClick={() => go(c.view)}
                  className={cn(
                    panel,
                    'flex w-full flex-col items-start gap-1 px-4 py-3 text-left hover:bg-surface focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                    view === c.view && 'border-brand bg-brand-soft hover:bg-brand-soft',
                  )}
                >
                  <span className="text-2xl font-semibold text-ink">{c.count}</span>
                  <span className="text-[13px] text-ink-2">{c.label}</span>
                </button>
              </li>
            ))}
          </ul>
          <div role="tablist" aria-label="Ops desk lists" className="flex gap-1 border-b border-line">
            {TABS.map((t) => (
              <button
                key={t.view}
                type="button"
                role="tab"
                aria-selected={view === t.view}
                onClick={() => go(t.view)}
                className={cn(
                  '-mb-px h-10 border-b-2 px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35',
                  view === t.view ? 'border-brand text-ink' : 'border-transparent text-ink-2 hover:text-ink',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          {note && (
            <p role="status" className="rounded-lg bg-brand-soft px-4 py-2 text-sm text-ink">
              {note}
            </p>
          )}
          {view === 'new' && (
            <>
              <NewOrders orders={data.newOrders} {...ctx} />
              {data.members.map((t) => (
                <OffTodayList key={t.teamId} teamId={t.teamId} members={t.members.map((m) => ({ userId: m.id, name: m.name, position: 'MEMBER' }))} client={client} />
              ))}
            </>
          )}
          {view === 'tickets' && <OpenTickets desk={data} />}
          {view === 'board' && <BoardTab {...ctx} />}
          {view === 'attention' && <AttentionTab {...ctx} />}
          {view === 'qc' && <QcTab {...ctx} />}
        </>
      )}
      {dialog && (dialog.kind === 'assign' || dialog.kind === 'reassign') && <AssignDialog order={target(dialog.order)} reassign={dialog.kind === 'reassign'} client={client} onClose={close} onDone={setNote} />}
      {dialog?.kind === 'ask' && <AskSalesDialog order={target(dialog.order)} client={client} onClose={close} onDone={setNote} />}
      {dialog?.kind === 'send-back' && <SendBackDialog order={target(dialog.order)} assigneeName={dialog.assigneeName} client={client} onClose={close} onDone={setNote} />}
      {dialog?.kind === 'helper' && <HelperDialog projectId={dialog.order.projectId} clientName={dialog.order.client} client={client} onClose={close} />}
    </div>
  );
}
