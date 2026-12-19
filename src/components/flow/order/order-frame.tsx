'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft, BellOff, ChevronDown, PanelRight } from 'lucide-react';
import { IssueLineBox, NowLine, StatusChip, StepRail } from '@/components/flow/parts';
import { AssignDialog, HelperDialog } from '@/components/ops/ops-desk-dialogs';
import { Button } from '@/components/ui/button';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { ThreadTurnLine, TurnButtons } from '@/components/work/ops-header';
import { HeldByLine } from '@/components/work/search-groups';
import type { PickerType, QcAction } from '@/components/work/work-composer';
import { TurnSlot } from '@/components/work/work-history';
import { api } from '@/lib/api';
import { useFeatures } from '@/lib/auth/features';
import type { OrderPage } from '@/lib/flow/types';
import { cn } from '@/lib/utils';
import { niceDay } from '@/lib/when';
import type { OrdersView } from '@/lib/work/orders';
import { setThreadArchived, type QuickPhrase } from '@/lib/work/ops-thread';
import type { ProjectWorkStage } from '@/lib/work/sales-desk';
import type { Item, MeetingPerson, PostInput, ProjectView } from '@/lib/work/v2';
import { ChecklistEditor } from './checklist-editor';
import { DeliveryBox, QcDialog, TeamDialog } from './dialogs';
import { OrderComposer } from './order-composer';
import { sayError } from './order-files';
import { SidePanel, useSidePanel } from './side-panel';

// ADR 0102: the look of the order page. ProjectPane owns the data, the live updates and every action, and draws the
// conversation; this puts the header, the composer, the side panel and the ⋯ menu around it.

export type OrderFrameProps = {
  order: OrderPage;
  view: ProjectView;
  orders: OrdersView | undefined;
  /** An order that is no longer the current one: the conversation shows only its messages. */
  older: boolean;
  stage: ProjectWorkStage | undefined;
  menu: MenuItem[];
  muted: boolean;
  syncNote: string | null;
  log: boolean;
  onLog: (on: boolean) => void;
  conversation: ReactNode;
  phrases: QuickPhrase[];
  busy: boolean;
  files: File[] | null;
  seed: { type: PickerType; text: string } | null;
  onSeed: (type: PickerType, text: string) => void;
  onQuick: (p: QuickPhrase) => void;
  onSend: (input: PostInput) => Promise<void>;
  onQc: (a: QcAction) => Promise<void>;
  onAskUpdate: () => void;
  onIssue: () => void;
  onTeam: () => void;
  onCopyForClient: (item: Item) => void;
  onTurn: () => void;
  onJump: (itemId: string | null) => void;
  loadPeople: () => Promise<MeetingPerson[]>;
  notify: (t: { text: string; error?: boolean }) => void;
};

const HEAD_BTN =
  'inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35';

/** The newest Delivery of this order. A message from before orders were kept on messages has no order. */
const lastDelivery = (items: Item[], orderId: string, ok: (i: Item) => boolean): Item | null =>
  [...items].reverse().find((i) => i.kind === 'WORK_UPDATE' && i.updateType === 'DELIVERY' && (!i.orderId || i.orderId === orderId) && ok(i)) ?? null;

export function OrderFrame(p: OrderFrameProps) {
  const { order, view, stage, log, notify } = p;
  const projectId = order.projectId;
  const side = view.mySide;
  const { dailyLog } = useFeatures();
  const panel = useSidePanel();
  const [dialog, setDialog] = useState<'member' | 'team' | 'helpers' | 'qc' | null>(null);
  const [archived, setArchived] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(true);

  const turn = stage?.turn ?? null;
  const pending = order.can.checkQc && order.status === 'inQc' ? lastDelivery(view.items, order.orderId, (i) => i.qcState === 'PENDING') : null;
  const toSend = side === 'SALES' && order.status === 'readyToSend' ? lastDelivery(view.items, order.orderId, (i) => i.qcState !== 'PENDING' && i.qcState !== 'FAILED') : null;
  // A delivery to send has its own buttons (copy, screenshot, mark as sent), so no Acknowledged or Done beside them.
  const latest = turn?.latestItemId ? view.items.find((i) => i.id === turn.latestItemId) : undefined;
  const deliveryLatest = !!toSend && !!latest && (latest.id === toSend.id || latest.kind === 'REQUEST_DELIVERY');
  const answerTurn = turn && toSend ? { ...turn, canSendToClient: false } : turn;
  const canAnswer = !!side && !view.archived && !deliveryLatest && !!answerTurn?.canAct;
  // The answers sit under the message they answer. When that message is not on screen they go above the box.
  const underMessage = !log && !!turn?.latestItemId && view.items.some((i) => i.id === turn.latestItemId && (!p.older || i.orderId === order.orderId));
  const answers = canAnswer && answerTurn ? <TurnButtons projectId={projectId} turn={answerTurn} onDone={p.onTurn} /> : null;

  const copy = (item: Item) => {
    if (item.canSetStatus && item.status !== 'DONE') return p.onCopyForClient(item);
    void navigator.clipboard.writeText(item.body).then(
      () => notify({ text: 'Copied' }),
      () => notify({ text: "Couldn't copy. Select the text and copy it.", error: true }),
    );
  };

  const slots: { itemId: string; node: ReactNode }[] = [];
  if (pending)
    slots.push({
      itemId: pending.id,
      node: (
        <Button type="button" size="sm" onClick={() => setDialog('qc')}>
          Check this delivery
        </Button>
      ),
    });
  if (toSend) slots.push({ itemId: toSend.id, node: <DeliveryBox key={toSend.id} order={order} item={toSend} canMark={!view.archived} onCopy={copy} onDone={p.onTurn} /> });
  if (underMessage && turn?.latestItemId && answers) slots.push({ itemId: turn.latestItemId, node: answers });

  const call = (path: string, done: string) =>
    void api.request<{ message?: string }>(`/work/orders/${encodeURIComponent(order.orderId)}/${path}`, { method: 'POST', body: {} }).then(
      (r) => notify({ text: r?.message ?? done }),
      (e: unknown) => notify({ text: sayError(e), error: true }),
    );
  const archive = () =>
    void setThreadArchived(projectId, !archived).then(
      () => {
        setArchived(!archived);
        notify({ text: archived ? 'Back in your list' : 'Archived for you' });
      },
      (e: unknown) => notify({ text: sayError(e), error: true }),
    );
  const sheetUrl = order.details.instructionUrl;
  const writes = !!side && !view.archived;
  const closed = order.status === 'delivered' || order.status === 'cancelled';
  const menu: MenuItem[] = [
    ...(order.can.checkQc && order.status === 'inQc' ? [{ label: 'Check this delivery', onSelect: () => setDialog('qc') }] : []),
    ...(order.can.assignMember ? [{ label: order.assignee ? 'Change member' : 'Give to a member', onSelect: () => setDialog('member') }] : []),
    ...(order.can.assignTeam
      ? [{ label: order.team ? 'Change team' : 'Give to a team', onSelect: () => setDialog('team') }]
      : view.canChangeTeam
        ? [{ label: 'Change team', onSelect: p.onTeam }]
        : []),
    ...(order.can.assignMember ? [{ label: 'Helpers', onSelect: () => setDialog('helpers') }] : []),
    ...(writes && side === 'SALES'
      ? [
          { label: 'Add a client message', onSelect: () => p.onSeed('CLIENT_MESSAGE', '') },
          { label: 'Client wants an update', onSelect: () => void (p.busy || p.onAskUpdate()) },
        ]
      : []),
    ...(writes && side === 'OPERATION' && dailyLog ? [{ label: 'Add a daily log', onSelect: () => p.onSeed('DAILY_LOG', '') }] : []),
    ...(sheetUrl && /^https?:\/\//i.test(sheetUrl) ? [{ label: 'Instruction sheet', onSelect: () => void window.open(sheetUrl, '_blank', 'noopener') }] : []),
    { label: log ? 'Back to messages' : 'Full log', onSelect: () => p.onLog(!log) },
    ...p.menu,
    ...(side ? [{ label: archived ? 'Take out of archive' : 'Archive for me', onSelect: archive }] : []),
    ...(order.can.assignMember && !closed
      ? [
          { label: 'Escalate to Sales Lead', onSelect: () => call('escalate-sales', 'Sent to the Sales Lead.') },
          { label: 'Escalate to Operations Manager', onSelect: () => call('escalate', 'Escalated to the Operations Manager.') },
        ]
      : []),
  ];

  const facts = [order.orderNumber ?? 'No order number', order.profile, order.service, order.phase, order.team?.name ?? 'No team yet', order.salesPerson && `Sales: ${order.salesPerson}`].filter(Boolean);
  const issue = order.openIssues[0];
  const manyIssues = order.openIssues.length > 1;
  const issueHref = issue && `/issues?projectId=${encodeURIComponent(projectId)}${manyIssues ? '' : `&issue=${encodeURIComponent(issue.issueId)}`}`;
  const orderNumbers = useMemo(() => [...order.siblings.map((s) => s.orderNumber), order.orderNumber].filter((n): n is string => !!n), [order.siblings, order.orderNumber]);
  const saved = (text: string) => {
    setDialog(null);
    notify({ text });
    p.onTurn();
  };

  return (
    <>
      <header data-order-header className="shrink-0 border-b border-line bg-paper px-5 py-2.5 max-[700px]:px-4">
        <div className="flex items-center gap-x-3">
          <Link href="/orders" className={cn(HEAD_BTN, '-ml-2 shrink-0 text-link')}>
            <ArrowLeft aria-hidden className="h-4 w-4" />
            <span className="max-[700px]:sr-only">Orders</span>
          </Link>
          <h1 title={order.client} className="min-w-0 truncate text-xl leading-tight font-semibold">
            {order.client}
          </h1>
          <StatusChip status={order.status} sent={order.sent} />
          {p.muted && <BellOff role="img" aria-label="Notifications muted" className="h-4 w-4 shrink-0 text-ink-3" />}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {log && (
              <button type="button" className={HEAD_BTN} onClick={() => p.onLog(false)}>
                Back to messages
              </button>
            )}
            <button type="button" aria-expanded={panel.open} className={HEAD_BTN} onClick={() => panel.set(!panel.open)}>
              <PanelRight aria-hidden className="h-4 w-4" />
              <span className="max-[700px]:sr-only">{panel.open ? 'Hide panel' : 'Show panel'}</span>
            </button>
            <RowMenu label="More actions" items={menu} />
          </div>
        </div>
        <p className="mb-1.5 truncate text-[13px] text-ink-2 max-[700px]:whitespace-normal">
          <span className={cn(order.overdue && 'font-semibold text-late')}>{order.dueAt ? `Due ${niceDay(order.dueAt)}${order.overdue ? ', overdue' : ''}` : 'No due date'}</span>
          {facts.map((f, i) => (
            <span key={i}> · {f}</span>
          ))}
        </p>
        <StepRail rail={order.rail} compact />
        <div className="flex flex-wrap gap-x-2 [&_.f-now]:mt-1.5 [&_.f-now]:min-w-[min(260px,100%)] [&_.f-now]:flex-1 [&_.f-now]:py-1.5 [&_.f-now]:text-sm">
          {!closed && <NowLine person={order.withPerson} next={order.nextStep} yourTurn={order.yourTurn} sent={order.sent} />}
          {issue && issueHref && (
            <IssueLineBox>
              <div className="flex items-center gap-2">
                <span className="min-w-0 truncate" title={issue.title}>
                  <b>{manyIssues ? `${order.openIssues.length} open issues` : 'Open issue'}</b>
                  {issue.title}
                </span>
                <Link href={issueHref} className="ml-auto shrink-0 font-semibold underline underline-offset-2">
                  View details
                </Link>
              </div>
            </IssueLineBox>
          )}
        </div>
        {side && <ThreadTurnLine projectId={projectId} onJump={p.onJump} />}
      </header>
      {side === 'SALES' && <HeldByLine projectId={projectId} initial={view.holding} notify={notify} />}

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {order.can.confirmChecklist && (
            <section aria-label="Checklist to confirm" className="shrink-0 border-b border-line bg-paper px-5 py-3 max-[700px]:px-4">
              <button type="button" aria-expanded={checklistOpen} onClick={() => setChecklistOpen(!checklistOpen)} className="flex w-full items-center justify-between gap-3 text-left font-semibold">
                Confirm the checklist to start work
                <ChevronDown aria-hidden className={cn('h-4 w-4 text-ink-2', checklistOpen && 'rotate-180')} />
              </button>
              {/* Hidden, not removed: rows already changed stay as they are. */}
              <div hidden={!checklistOpen} className="mt-2 max-h-[38vh] overflow-y-auto p-[3px]">
                <ChecklistEditor orderId={order.orderId} dueAt={order.dueAt} onDone={() => saved('Checklist confirmed. Work has started.')} />
              </div>
            </section>
          )}
          <TurnSlot.Provider value={slots}>{p.conversation}</TurnSlot.Provider>
          {side && view.archived && (
            <p role="status" className="shrink-0 border-t border-line bg-paper px-4 py-3 text-center text-sm text-ink-2">
              This thread is read-only. The project was delivered more than 14 days ago.
            </p>
          )}
          {writes && side && (
            <div className="shrink-0 border-t border-line bg-paper px-5 py-2.5 max-[700px]:px-3">
              {answers && !underMessage && <div className="mb-2">{answers}</div>}
              <OrderComposer
                key={order.orderId}
                side={side}
                lead={!!stage?.canQc}
                orderId={order.orderId}
                client={order.client}
                orderNumbers={orderNumbers}
                phrases={p.phrases}
                busy={p.busy}
                files={p.files}
                seed={p.seed}
                onQuick={p.onQuick}
                onSend={p.onSend}
                onIssue={p.onIssue}
                loadPeople={p.loadPeople}
              />
            </div>
          )}
        </div>
        {panel.open && <SidePanel sheet={panel.sheet} onClose={() => panel.set(false)} order={order} view={view} orders={p.orders} stage={stage} syncNote={p.syncNote} notify={notify} />}
      </div>

      {dialog === 'member' && (
        <AssignDialog
          order={{ orderId: order.orderId, projectId, client: order.client, title: order.service }}
          reassign={!!order.assignee}
          noPastDate
          client={api}
          onClose={() => setDialog(null)}
          onDone={saved}
        />
      )}
      {dialog === 'team' && <TeamDialog order={order} onClose={() => setDialog(null)} onDone={saved} />}
      {dialog === 'helpers' && <HelperDialog projectId={projectId} clientName={order.client} client={api} onClose={() => setDialog(null)} />}
      {dialog === 'qc' && <QcDialog client={order.client} message={pending?.body ?? null} onAction={p.onQc} onClose={() => setDialog(null)} />}
    </>
  );
}
