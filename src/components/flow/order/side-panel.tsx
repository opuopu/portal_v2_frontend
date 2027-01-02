'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock } from 'lucide-react';
import { MeetingRecordingPanel } from '@/components/ai/meeting-recording';
import { MeetingSummaryPopup, PastMeeting } from '@/components/ai/meeting-summary';
import { Tabs } from '@/components/flow/parts';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { HolderChip } from '@/components/work/search-groups';
import { ZoomLogo } from '@/components/ui/zoom-logo';
import { CancelMeetingDialog, MeetingForm } from '@/components/work/work-dialogs';
import { FullLog } from '@/components/work/work-history';
import { OrdersSection } from '@/components/work/work-orders';
import { AI_UI_ON } from '@/lib/ai/ai-ui';
import { api } from '@/lib/api';
import type { OrderPage } from '@/lib/flow/types';
import type { PageMeta } from '@/lib/ops/types';
import { cn } from '@/lib/utils';
import { niceDay, niceWhen } from '@/lib/when';
import { waitingText, type OrdersView } from '@/lib/work/orders';
import type { ProjectWorkStage } from '@/lib/work/sales-desk';
import { COUNTS_KEY, type MeetingList, type MeetingRow, type ProjectView } from '@/lib/work/v2';
import { OrderFileList } from './order-files';
import { Tracker } from './tracker';
import { assigneeNames } from '@/lib/assignees';

const TABS = [
  { value: 'tracker', label: 'Tracker' },
  { value: 'files', label: 'Files' },
  { value: 'meetings', label: 'Meetings' },
  { value: 'details', label: 'Details' },
  { value: 'activity', label: 'Activity' },
] as const;
type Tab = (typeof TABS)[number]['value'];
/** ADR 0104: a BDT order has no checklist, required files or meetings. */
const BDT_TABS = TABS.filter((t) => t.value === 'details' || t.value === 'activity');

export type SidePanelProps = {
  order: OrderPage;
  view: ProjectView;
  orders: OrdersView | undefined;
  stage: ProjectWorkStage | undefined;
  syncNote: string | null;
  notify: (t: { text: string; error?: boolean }) => void;
};

/** Beside the checklist, or with `fill` the whole page under the header. */
export function SidePanel({ fill, ...p }: SidePanelProps & { fill: boolean }) {
  const [tab, setTab] = useState<Tab>(p.order.bdt ? 'details' : 'tracker');
  const { order, view } = p;
  // The summary popup opens from a meeting row, or from a notification with ?meetingSummary=<meetingId>.
  const linked = useSearchParams()?.get('meetingSummary') ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const summaryId = picked ?? linked;
  const closeSummary = () => {
    setPicked(null);
    if (!linked) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('meetingSummary');
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  };
  return (
    <aside
      aria-label="Order panel"
      className={cn('flex min-h-0 flex-col bg-paper', fill ? 'min-w-0 flex-1' : 'w-[380px] shrink-0 border-l border-line max-[1080px]:w-full max-[1080px]:border-t max-[1080px]:border-l-0')}
    >
      <div className="px-5 pt-3 max-[700px]:px-4 [&_.f-tabs]:mb-0 [&_.f-tabs]:gap-4 [&_.f-tabs_button]:text-[13px]">
        <Tabs label="Order panel" options={order.bdt ? BDT_TABS : [...TABS]} value={tab} onChange={setTab} />
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.value === tab)?.label} className="min-h-0 flex-1 overflow-y-auto px-5 py-4 max-[700px]:px-4">
        {tab === 'tracker' && <Tracker key={order.orderId} order={order} waiting={view.mySide === 'SALES' ? (p.orders?.waiting ?? []).map(waitingText) : []} />}
        {tab === 'files' && <OrderFileList orderId={order.orderId} />}
        {tab === 'meetings' && <ProjectMeetings projectId={order.projectId} notify={p.notify} onSummary={setPicked} />}
        {tab === 'details' && <Details {...p} />}
        {tab === 'activity' && <FullLog projectId={order.projectId} lastEventId={view.lastEventId} />}
      </div>
      {AI_UI_ON && summaryId && <MeetingSummaryPopup key={summaryId} meetingId={summaryId} onClose={closeSummary} />}
    </aside>
  );
}

const isUrl = (u: string | null | undefined): u is string => !!u && /^https?:\/\//i.test(u);

function Details({ order, view, orders, stage, syncNote }: SidePanelProps) {
  const d = order.details;
  const s = stage?.workStage;
  const inner = s?.internalDeadlineAt ?? null;
  const link = (url: string | null, text: string) =>
    isUrl(url) ? (
      <a href={url} target="_blank" rel="noopener noreferrer" className="f-link">
        {text}
      </a>
    ) : null;
  const rows: [string, React.ReactNode][] = [
    ['Service', order.bdt ? null : d.service],
    ['Sheet status', order.bdt ? null : d.sheetStatus],
    ['Service line', order.serviceLine?.name],
    ['Team', order.team?.name ?? 'No team yet'],
    ['Team Lead', s?.lead?.name],
    [order.bdt ? 'Added by' : 'Assigned to', assigneeNames(order) ?? 'Nobody yet'],
    ['Sales person', order.salesPerson],
    ['Profile', view.holding ? (
        <span key="holder" className="flex flex-wrap items-center gap-2">
          {order.profile}
          <HolderChip projectId={order.projectId} initial={view.holding} />
        </span>
      ) : (
        order.profile
      )],
    ['Started', order.startedAt && niceDay(order.startedAt)],
    ['Due', order.dueAt ? niceDay(order.dueAt) : order.bdt ? null : 'No due date'],
    ['Internal date', inner && niceDay(inner)],
    [order.bdt ? 'Special order document' : 'Instruction sheet', link(d.instructionUrl, order.bdt ? 'Open the document' : 'Open the sheet') || d.instructionUrl || <span className="text-ink-2">{order.bdt ? 'Not added' : 'Not found yet'}</span>],
    ['Order link', link(d.orderLink, 'Open the order')],
    ['Last synced', order.bdt ? null : syncNote ?? (d.lastSyncedAt && niceWhen(d.lastSyncedAt))],
  ];
  return (
    <div>
      <dl>
        {rows
          .filter(([, v]) => !!v)
          .map(([k, v]) => (
            <div key={k} className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 border-b border-[var(--row-line)] py-2 text-sm">
              <dt className="text-ink-2">{k}</dt>
              <dd className="[overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
      </dl>
      {orders && (
        <div className="mt-3">
          <OrdersSection data={orders} />
        </div>
      )}
    </div>
  );
}

const MEETINGS_SHOWN = 5;

function ProjectMeetings({ projectId, notify, onSummary }: { projectId: string; notify: SidePanelProps['notify']; onSummary: (meetingId: string) => void }) {
  const qc = useQueryClient();
  const [changing, setChanging] = useState<{ id: string; how: 'move' | 'cancel' } | null>(null);
  const [pages, setPages] = useState({ upcoming: 1, past: 1 });
  const list = (when: 'upcoming' | 'past') => `/work/meetings?when=${when}&projectId=${encodeURIComponent(projectId)}&page=${pages[when]}&limit=${MEETINGS_SHOWN}`;
  const q = useQuery({
    queryKey: ['work', 'meetings', 'project', projectId, pages.upcoming, pages.past],
    queryFn: async () => {
      const [next, past] = await Promise.all([api.requestFull<MeetingList, PageMeta>(list('upcoming')), api.requestFull<MeetingList, PageMeta>(list('past'))]);
      return { next: next.data.items, nextMeta: next.meta, past: past.data.items, pastMeta: past.meta };
    },
    placeholderData: keepPreviousData,
  });
  if (!q.data)
    return q.isError ? (
      <p role="alert" className="text-sm text-ink-2">
        The meetings could not be loaded.{' '}
        <button type="button" className="f-link" onClick={() => void q.refetch()}>
          Try again
        </button>
      </p>
    ) : (
      <p className="text-sm text-ink-2">Loading…</p>
    );
  const { next, past } = q.data;
  if (!next.length && !past.length) return <p className="text-sm text-ink-2">No meetings yet. Plan one with Schedule a meeting in the ⋯ menu.</p>;
  const done = (text: string) => {
    setChanging(null);
    notify({ text });
    void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  };
  const pager = (when: 'upcoming' | 'past', meta: PageMeta | null | undefined) =>
    meta && meta.totalPage > 1 && <Pager compact label={when === 'past' ? 'Pages of completed meetings' : 'Pages of upcoming meetings'} meta={meta} onPage={(n) => setPages((p) => ({ ...p, [when]: n }))} />;
  const row = (m: MeetingRow, upcoming: boolean) => (
    <li key={m.id} className="border-b border-[var(--row-line)] py-3 text-sm last:border-0">
      <p className="flex items-center gap-2 font-medium text-ink">
        <ZoomLogo className="h-6 w-6" />
        {niceWhen(m.scheduledAt)}
      </p>
      {m.note && <p className="mt-0.5 [overflow-wrap:anywhere]">{m.note}</p>}
      <small className="f-small">{m.joins?.length ? `With ${m.joins.map((j) => j.fullName).join(', ')}` : `Planned by ${m.scheduledBy.fullName}`}</small>
      {upcoming && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {isUrl(m.link) && (
            <Button asChild size="sm">
              <a href={m.link} target="_blank" rel="noopener noreferrer">
                Join
              </a>
            </Button>
          )}
          {m.canChange && (
            <>
              <Button type="button" size="sm" variant="outline" aria-label="Change time" title="Change time" className="w-[34px] px-0 max-[700px]:h-10 max-[700px]:w-10" onClick={() => setChanging({ id: m.id, how: 'move' })}>
                <Clock aria-hidden className="h-[15px] w-[15px]" />
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setChanging({ id: m.id, how: 'cancel' })}>
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
      {!upcoming &&
        (AI_UI_ON ? (
          <PastMeeting meeting={m} onSummary={onSummary} />
        ) : (
          <div className="[&>div]:mt-2">
            <MeetingRecordingPanel meetingId={m.id} recordingLink={m.recordingLink} canSetRecordingLink={m.canSetRecordingLink} />
          </div>
        ))}
    </li>
  );
  return (
    <div className="grid gap-5">
      {next.length > 0 && (
        <section aria-label="Upcoming">
          <h3 className="text-sm font-semibold">Upcoming</h3>
          <ul>{next.map((m) => row(m, true))}</ul>
          {pager('upcoming', q.data.nextMeta)}
        </section>
      )}
      {past.length > 0 && (
        <section aria-label="Completed">
          <h3 className="text-sm font-semibold">Completed</h3>
          <ul>{past.map((m) => row(m, false))}</ul>
          {pager('past', q.data.pastMeta)}
        </section>
      )}
      {changing?.how === 'move' && <MeetingForm meetingId={changing.id} onClose={() => setChanging(null)} onDone={() => done('Meeting time changed')} />}
      {changing?.how === 'cancel' && <CancelMeetingDialog meetingId={changing.id} onClose={() => setChanging(null)} onDone={() => done('Meeting cancelled')} />}
    </div>
  );
}
