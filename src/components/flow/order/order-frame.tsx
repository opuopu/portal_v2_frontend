'use client';

import { profileLabel } from '@/lib/flow/profile-label';
import { useContext, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BellOff, ChevronDown, MessageSquare } from 'lucide-react';
import { IssueLineBox, NowLine, StatusChip, StepRail } from '@/components/flow/parts';
import { AssignDialog, HelperDialog } from '@/components/ops/ops-desk-dialogs';
import { Button } from '@/components/ui/button';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { ThreadTurnLine, TurnButtons } from '@/components/work/ops-header';
import { HeldByLine, HolderPill } from '@/components/work/search-groups';
import type { PickerType, QcAction } from '@/components/work/work-composer';
import { CopyIcon, OpsName, TurnSlot } from '@/components/work/work-history';
import { api } from '@/lib/api';
import { useFeatures } from '@/lib/auth/features';
import { MESSAGES_KEY } from '@/lib/flow/keys';
import { chatPath, orderPath } from '@/lib/flow/old-links';
import type { OrderPage } from '@/lib/flow/types';
import { formatMoney } from '@/lib/projects/types';
import { cn } from '@/lib/utils';
import { niceDay } from '@/lib/when';
import type { OrdersView } from '@/lib/work/orders';
import { setThreadArchived, type QuickPhrase } from '@/lib/work/ops-thread';
import type { ProjectWorkStage } from '@/lib/work/sales-desk';
import type { Item, MeetingPerson, PostInput, ProjectView } from '@/lib/work/v2';
import { plainMentions } from '@/lib/work/mentions';
import { EditOrderDialog } from '../add-order';
import { DeleteThread } from '../delete-thread';
import { ChecklistEditor } from './checklist-editor';
import { DeliveryFiles } from './delivery-files';
import { DeliveryBox, QcDialog, TeamDialog } from './dialogs';
import { InboxContext } from './inbox';
import { OrderComposer } from './order-composer';
import { sayError } from './order-files';
import { SidePanel } from './side-panel';
import { ShareOrder } from './share-order';
import { ReplyContext } from '@/components/work/reply';
import { InboxPanel, PanelToggle, useInboxPanel } from './inbox-panel';
import { assigneesOf } from '@/lib/assignees';

// ADR 0102: the look of the order page. ProjectPane owns the data, the live updates and every action, and draws the
// conversation; this puts the header, the composer, the panel and the ⋯ menu around it. It draws one of two pages: the
// order page (steps, checklist, tracker, files; Send message opens the chat) or, inside InboxContext, only the chat.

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
  onMeeting: () => void;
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
  const inbox = useContext(InboxContext);
  const router = useRouter();
  const [dialog, setDialog] = useState<'member' | 'team' | 'helpers' | 'qc' | 'edit' | null>(null);
  const [archivedNow, setArchived] = useState<boolean | null>(null);
  const archived = archivedNow ?? view.archivedForMe ?? false;
  const qc = useQueryClient();
  const [checklistOpen, setChecklistOpen] = useState(true);
  // ADR 0153: the message being replied to, shown above the box until it is sent or cancelled.
  const [replyTo, setReplyTo] = useState<Item | null>(null);
  // T-404: the order panel beside the chat in Messages.
  const panel = useInboxPanel();

  const turn = stage?.turn ?? null;
  const pending = order.can.checkQc && order.status === 'inQc' ? lastDelivery(view.items, order.orderId, (i) => i.qcState === 'PENDING') : null;
  const toSend = side === 'SALES' && order.status === 'readyToSend' ? lastDelivery(view.items, order.orderId, (i) => i.qcState !== 'PENDING' && i.qcState !== 'FAILED') : null;
  // A delivery to send has its own buttons (copy, sent), so no Acknowledged or Done beside them.
  const latest = turn?.latestItemId ? view.items.find((i) => i.id === turn.latestItemId) : undefined;
  const deliveryLatest = !!toSend && !!latest && (latest.id === toSend.id || latest.kind === 'REQUEST_DELIVERY');
  const answerTurn = turn && toSend ? { ...turn, canSendToClient: false } : turn;
  const canAnswer = !!side && !view.archived && !deliveryLatest && !!answerTurn?.canAct;
  // The answers sit under the message they answer. When that message is not on screen they go above the box.
  const underMessage = !log && !!turn?.latestItemId && view.items.some((i) => i.id === turn.latestItemId && (!p.older || i.orderId === order.orderId));
  const answers = canAnswer && answerTurn ? <TurnButtons projectId={projectId} turn={answerTurn} onDone={p.onTurn} /> : null;

  const copyText = (text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => notify({ text: 'Copied' }),
      () => notify({ text: "Couldn't copy. Select the text and copy it.", error: true }),
    );
  const copy = (item: Item) => (item.canSetStatus && item.status !== 'DONE' ? p.onCopyForClient(item) : copyText(plainMentions(item.body, item.mentions)));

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
  const askSent = !!toSend && !order.sent && !view.archived;
  if (toSend && askSent) slots.push({ itemId: toSend.id, node: <DeliveryBox key={toSend.id} order={order} onDone={p.onTurn} /> });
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
        void qc.invalidateQueries({ queryKey: MESSAGES_KEY });
        notify({ text: archived ? 'Back in your list' : 'Archived for you' });
      },
      (e: unknown) => notify({ text: sayError(e), error: true }),
    );
  const sheetUrl = order.details.instructionUrl;
  const writes = !!side && !view.archived;
  // The Operation Manager of the order's team raises issues as Sales does (same flow after it).
  const managerIssue = writes && side === 'OPERATION' && !order.bdt && !!order.team && !!order.can.assignTeam && !view.adminActs;
  const closed = order.status === 'delivered' || order.status === 'cancelled';
  const needsTeam = !!inbox && !order.team && !order.bdt && !closed;
  const menu: MenuItem[] = [
    ...(order.can.checkQc && order.status === 'inQc' ? [{ label: 'Check this delivery', onSelect: () => setDialog('qc') }] : []),
    ...(order.can.editBdt ? [{ label: 'Edit order', onSelect: () => setDialog('edit') }] : []),
    ...(order.can.assignMember ? [{ label: assigneesOf(order).length ? 'Change members' : 'Give to members', onSelect: () => setDialog('member') }] : []),
    ...(order.can.assignTeam
      ? [{ label: order.team ? 'Change team' : 'Give to a team', onSelect: () => setDialog('team') }]
      : view.canChangeTeam
        ? [{ label: 'Change team', onSelect: p.onTeam }]
        : []),
    ...(order.can.assignMember ? [{ label: 'Helpers', onSelect: () => setDialog('helpers') }] : []),
    ...(writes && !order.bdt ? [{ label: 'Schedule a meeting', onSelect: p.onMeeting }] : []),
    ...(managerIssue ? [{ label: 'Raise an issue', onSelect: p.onIssue }] : []),
    ...(writes && side === 'SALES' && !order.bdt
      ? [
          { label: 'Raise an issue', onSelect: p.onIssue },
          // These two open in the message box, which only the chat has.
          ...(inbox ? [{ label: 'Add a client message', onSelect: () => p.onSeed('CLIENT_MESSAGE', '') }] : []),
          { label: 'Client wants an update', onSelect: () => void (p.busy || p.onAskUpdate()) },
        ]
      : []),
    ...(inbox && writes && side === 'OPERATION' && dailyLog && !order.bdt ? [{ label: 'Add a daily log', onSelect: () => p.onSeed('DAILY_LOG', '') }] : []),
    ...(sheetUrl && /^https?:\/\//i.test(sheetUrl) ? [{ label: order.bdt ? 'Special order document' : 'Instruction sheet', onSelect: () => void window.open(sheetUrl, '_blank', 'noopener') }] : []),
    // The order page has the log under Activity.
    ...(inbox ? [{ label: log ? 'Back to messages' : 'Full log', onSelect: () => p.onLog(!log) }] : []),
    ...p.menu,
    { label: archived ? 'Take out of archive' : 'Archive for me', onSelect: archive },
    ...(order.can.assignMember && !closed
      ? [
          { label: 'Escalate to Sales Lead', onSelect: () => call('escalate-sales', 'Sent to the Sales Lead.') },
          ...(order.can.escalateToManager ? [{ label: 'Escalate to Operations Manager', onSelect: () => call('escalate', 'Escalated to the Operations Manager.') }] : []),
        ]
      : []),
  ];

  // ADR 0104: a BDT chat is headed by the client, profile, amount and delivery date; the Order ID is BDT's own, not sent to Sales.
  const amount = order.bdt && order.valueCents ? formatMoney(order.valueCents) : null;
  const facts = [order.orderNumber ?? (!order.bdt ? 'No order number' : side === 'SALES' ? null : 'No Order ID yet'), order.profile, amount, order.service, order.phase, order.teams?.length ? order.teams.map((t) => t.name).join(' + ') : (order.team?.name ?? 'No team yet'), order.salesPerson && `Sales: ${order.salesPerson}`].filter(Boolean);
  const issue = order.openIssues[0];
  const manyIssues = order.openIssues.length > 1;
  const issueHref = issue && `/issues?projectId=${encodeURIComponent(projectId)}${manyIssues ? '' : `&issue=${encodeURIComponent(issue.issueId)}`}`;
  const orderNumbers = useMemo(() => [...order.siblings.map((s) => s.orderNumber), order.orderNumber].filter((n): n is string => !!n), [order.siblings, order.orderNumber]);
  const saved = (text: string) => {
    setDialog(null);
    notify({ text });
    p.onTurn();
  };

  /** Something to do on the order page itself; without it the tracker and files take the whole width. */
  const hasWork = !!pending || !!toSend || order.can.confirmChecklist;

  return (
    <>
      <header data-order-header className="shrink-0 border-b border-line bg-paper px-5 py-2.5 max-[700px]:px-4">
        <div className="flex items-center gap-x-3 max-[700px]:has-[[data-holder-pill]]:flex-wrap">
          <Link href={inbox ? '/messages' : '/orders'} className={cn(HEAD_BTN, '-ml-2 shrink-0 text-link', inbox && 'min-[1100px]:hidden')}>
            <ArrowLeft aria-hidden className="h-4 w-4" />
            <span className="max-[700px]:sr-only">{inbox ? 'Chats' : 'Orders'}</span>
          </Link>
          <div className={cn('flex min-w-0 items-center gap-x-3 max-[700px]:flex-1', inbox && order.bdt && 'flex-wrap')}>
            <h1 title={order.client} className="min-w-0 truncate text-xl leading-tight font-semibold">
              {order.client}
            </h1>
            {/* The order's profile after the client, light, so everyone sees whose order it is. Shown only, no copy. */}
            {inbox && !order.bdt && profileLabel(order.profile) && (
              <span title={order.profile ?? undefined} className="shrink-0 text-base whitespace-nowrap text-ink-3 max-[700px]:min-w-0 max-[700px]:shrink max-[700px]:truncate">
                – {profileLabel(order.profile)}
              </span>
            )}
            {inbox && order.bdt && (
              <p data-bdt-facts className="min-w-0 text-[13px] text-ink-2 [overflow-wrap:anywhere]">
                <span className="font-medium text-ink">{[order.profile, amount, order.dueAt && `Delivery ${niceDay(order.dueAt)}`].filter(Boolean).join(' · ')}</span>
                {order.orderNumber && ` · ${order.orderNumber}`}
              </p>
            )}
          </div>
          {inbox && order.bdt ? null : inbox ? (
            order.orderNumber &&
            order.orderNumber !== order.client && (
              <span className="flex min-w-0 items-center max-[700px]:hidden">
                <small className="f-small truncate">{order.orderNumber}</small>
                <CopyIcon label="Copy order ID" onCopy={() => copyText(order.orderNumber ?? '')} className="mr-0 shrink-0 p-1.5" />
              </span>
            )
          ) : (
            <StatusChip status={order.status} sent={order.sent} />
          )}
          {p.muted && <BellOff role="img" aria-label="Notifications muted" className="h-4 w-4 shrink-0 text-ink-3" />}
          {/* The chat shows the holder here, to both sides (Operation sees it read-only); the order page has the line under its header. */}
          {inbox && <HolderPill projectId={projectId} initial={view.holding} notify={notify} />}
          <div className="ml-auto flex shrink-0 items-center gap-1 min-[700px]:[[data-holder-pill]+&]:ml-0">
            {log && (
              <button type="button" className={HEAD_BTN} onClick={() => p.onLog(false)}>
                Back to messages
              </button>
            )}
            {inbox ? (
              <>
                <Link href={orderPath(projectId, { order: order.orderId })} className={cn(HEAD_BTN, 'text-link')}>
                  Open order
                </Link>
                <ShareOrder order={order} notify={notify} />
                <PanelToggle panel={panel} />
              </>
            ) : (
              <>
                <Button asChild size="sm">
                  <Link href={chatPath(projectId, { order: order.orderId })}>
                    <MessageSquare aria-hidden className="h-4 w-4" />
                    <span className="max-[700px]:sr-only">{writes ? 'Send message' : 'Messages'}</span>
                  </Link>
                </Button>
                <ShareOrder order={order} notify={notify} />
              </>
            )}
            {order.canDelete && <DeleteThread thread={order} onDone={() => router.replace(inbox ? '/messages' : '/orders')} />}
            <RowMenu label="More actions" items={menu} />
          </div>
        </div>
        {!inbox && <p className="mb-1.5 truncate text-[13px] text-ink-2 max-[700px]:whitespace-normal">
          <span className={cn(order.overdue && 'font-semibold text-late')}>{order.dueAt ? `Due ${niceDay(order.dueAt)}${order.overdue ? ', overdue' : ''}` : 'No due date'}</span>
          {facts.map((f, i) => (
            <span key={i}> · {f}</span>
          ))}
        </p>}
        {!inbox && <StepRail rail={order.rail} compact />}
        {!inbox && <div className="flex flex-wrap gap-x-2 [&_.f-now]:mt-1.5 [&_.f-now]:min-w-[min(260px,100%)] [&_.f-now]:flex-1 [&_.f-now]:py-1.5 [&_.f-now]:text-sm">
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
        </div>}
        {side && !inbox && <ThreadTurnLine projectId={projectId} onJump={(id) => router.push(chatPath(projectId, id ? { item: id } : {}))} />}
      </header>
      {/* ADR 0106: until it has a team, the Managers of its service line and Sales write here. */}
      {needsTeam && (
        <div role="status" data-needs-team className="flex shrink-0 items-center gap-3 border-b border-line bg-[var(--note-amber)] px-5 py-2 text-sm text-[var(--note-amber-ink)] max-[700px]:px-4">
          <b className="font-semibold">Needs a team</b>
          {order.can.assignTeam && (
            <Button type="button" size="sm" className="ml-auto" onClick={() => setDialog('team')}>
              Give to a team
            </Button>
          )}
        </div>
      )}
      {side === 'SALES' && !inbox && <HeldByLine projectId={projectId} initial={view.holding} notify={notify} />}

      {inbox ? (
        <div className="flex min-h-0 min-w-0 flex-1">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <OpsName.Provider value={order.bdt ? 'BDT' : 'Operation'}>
            <ReplyContext.Provider value={{ start: writes && side ? setReplyTo : null }}>
              <TurnSlot.Provider value={slots}>{p.conversation}</TurnSlot.Provider>
            </ReplyContext.Provider>
          </OpsName.Provider>
          {side && view.archived && (
            <p role="status" className="shrink-0 border-t border-line bg-paper px-4 py-3 text-center text-sm text-ink-2">
              {order.bdt ? 'This order is delivered, so its messages are closed.' : 'This thread is read-only. The project was delivered more than 14 days ago.'}
            </p>
          )}
          {writes && side && (
            <div className="shrink-0 border-t border-line bg-paper px-5 py-2.5 max-[700px]:px-3">
              {answers && !underMessage && <div className="mb-2">{answers}</div>}
              <OrderComposer
                key={order.orderId}
                side={side}
                bdt={order.bdt}
                admin={!!view.adminActs}
                issue={managerIssue}
                lead={!!stage?.canQc}
                orderId={order.orderId}
                projectId={projectId}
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
                replyTo={replyTo}
                onCancelReply={() => setReplyTo(null)}
              />
            </div>
          )}
          </div>
          <InboxPanel panel={panel} order={order}>
            <SidePanel fill order={order} view={view} orders={p.orders} stage={stage} syncNote={p.syncNote} notify={notify} />
          </InboxPanel>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 max-[1080px]:flex-col max-[1080px]:overflow-y-auto">
          {hasWork && (
            <div className="min-w-0 flex-1 bg-paper px-5 py-4 max-[1080px]:flex-none max-[700px]:px-4 min-[1081px]:overflow-y-auto">
              {pending && (
                <section aria-label="Delivery to check" className="mb-4 rounded-lg border border-line p-3">
                  <p className="mb-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{pending.body}</p>
                  <DeliveryFiles item={pending} />
                  <Button type="button" size="sm" onClick={() => setDialog('qc')}>
                    Check this delivery
                  </Button>
                </section>
              )}
              {toSend && (
                <section aria-label="Delivery to send" className="mb-4">
                  <p className="mb-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{toSend.body}</p>
                  <DeliveryFiles item={toSend} />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button type="button" size="sm" variant="ghost" onClick={() => copy(toSend)}>
                      Copy
                    </Button>
                    {askSent && <DeliveryBox key={toSend.id} order={order} onDone={p.onTurn} />}
                    {order.sent && <span className="f-chip G">Sent</span>}
                  </div>
                </section>
              )}
              {order.can.confirmChecklist && (
                <section aria-label="Checklist to confirm">
                  <button type="button" aria-expanded={checklistOpen} onClick={() => setChecklistOpen(!checklistOpen)} className="flex w-full items-center justify-between gap-3 text-left font-semibold">
                    Add the tasks to start work
                    <ChevronDown aria-hidden className={cn('h-4 w-4 text-ink-2', checklistOpen && 'rotate-180')} />
                  </button>
                  {/* Hidden, not removed: rows already changed stay as they are. */}
                  <div hidden={!checklistOpen} className="mt-2 p-[3px]">
                    <ChecklistEditor orderId={order.orderId} dueAt={order.dueAt} onDone={() => saved('Checklist confirmed. Work has started.')} />
                  </div>
                </section>
              )}
            </div>
          )}
          <SidePanel fill={!hasWork} order={order} view={view} orders={p.orders} stage={stage} syncNote={p.syncNote} notify={notify} />
        </div>
      )}

      {dialog === 'member' && (
        <AssignDialog
          order={{ orderId: order.orderId, projectId, client: order.client, title: order.service }}
          reassign={assigneesOf(order).length > 0}
          noPastDate
          client={api}
          onClose={() => setDialog(null)}
          onDone={saved}
        />
      )}
      {dialog === 'team' && (
        <TeamDialog
          order={order}
          onClose={() => setDialog(null)}
          onDone={(text, to, sees) => {
            saved(text);
            // Given to a team of another Manager: the caller has no more part in it.
            if (sees === false) return router.replace(inbox ? '/messages' : '/orders');
            // ADR 0106: the team may have a thread with this client already; the order is in that one now.
            if (to && to !== projectId) router.replace(inbox ? chatPath(to) : orderPath(to));
          }}
        />
      )}
      {dialog === 'helpers' && <HelperDialog projectId={projectId} clientName={order.client} client={api} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <EditOrderDialog orderId={order.orderId} onClose={() => setDialog(null)} onSaved={() => saved('Order saved')} />}
      {dialog === 'qc' && <QcDialog client={order.client} message={pending?.body ?? null} onAction={p.onQc} onClose={() => setDialog(null)} />}
    </>
  );
}
