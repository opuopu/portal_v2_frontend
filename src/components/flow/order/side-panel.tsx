'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { MeetingRecordingPanel } from '@/components/ai/meeting-recording';
import { Tabs } from '@/components/flow/parts';
import { Button } from '@/components/ui/button';
import { HolderChip } from '@/components/work/search-groups';
import { ZoomLogo } from '@/components/ui/zoom-logo';
import { CancelMeetingDialog, MeetingForm } from '@/components/work/work-dialogs';
import { FullLog } from '@/components/work/work-history';
import { OrdersSection } from '@/components/work/work-orders';
import { api } from '@/lib/api';
import type { OrderPage } from '@/lib/flow/types';
import { cn } from '@/lib/utils';
import { niceDay, niceWhen } from '@/lib/when';
import { waitingText, type OrdersView } from '@/lib/work/orders';
import type { ProjectWorkStage } from '@/lib/work/sales-desk';
import { COUNTS_KEY, type MeetingList, type MeetingRow, type ProjectView } from '@/lib/work/v2';
import { OrderFileList } from './order-files';
import { Tracker } from './tracker';

export const PANEL_KEY = 'order.panel';
const NARROW = '(max-width: 1080px)';

const subscribe = (change: () => void) => {
  const m = typeof window.matchMedia === 'function' ? window.matchMedia(NARROW) : null;
  m?.addEventListener?.('change', change);
  return () => m?.removeEventListener?.('change', change);
};
const isNarrow = () => typeof window.matchMedia === 'function' && !!window.matchMedia(NARROW)?.matches;

/** Beside the conversation the choice is kept in this browser. On a small screen it is a sheet that starts closed. */
export function useSidePanel() {
  const sheet = useSyncExternalStore(subscribe, isNarrow, () => false);
  const [kept, setKept] = useState(() => {
    try {
      return window.localStorage.getItem(PANEL_KEY) !== 'closed';
    } catch {
      return true;
    }
  });
  const [over, setOver] = useState(false);
  const set = useCallback(
    (open: boolean) => {
      if (sheet) return setOver(open);
      setKept(open);
      try {
        window.localStorage.setItem(PANEL_KEY, open ? 'open' : 'closed');
      } catch {
        // Private mode: the choice lasts until the page closes.
      }
    },
    [sheet],
  );
  return { sheet, open: sheet ? over : kept, set };
}

const TABS = [
  { value: 'tracker', label: 'Tracker' },
  { value: 'files', label: 'Files' },
  { value: 'meetings', label: 'Meetings' },
  { value: 'details', label: 'Details' },
  { value: 'activity', label: 'Activity' },
] as const;
type Tab = (typeof TABS)[number]['value'];

export type SidePanelProps = {
  order: OrderPage;
  view: ProjectView;
  orders: OrdersView | undefined;
  stage: ProjectWorkStage | undefined;
  syncNote: string | null;
  notify: (t: { text: string; error?: boolean }) => void;
};

export function SidePanel({ sheet, onClose, ...p }: SidePanelProps & { sheet: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('tracker');
  useEffect(() => {
    if (!sheet) return;
    // A dialog over the sheet takes the first Escape.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [sheet, onClose]);
  const { order, view } = p;
  const panel = (
    <aside
      aria-label="Order panel"
      className={cn('flex min-h-0 flex-col border-l border-line bg-paper', sheet ? 'fixed inset-y-0 right-0 z-30 w-[min(400px,100vw)]' : 'w-[344px] shrink-0')}
    >
      <div className="flex items-start gap-1 px-4 pt-3">
        <div className="min-w-0 flex-1 [&_.f-tabs]:mb-0 [&_.f-tabs]:gap-3 [&_.f-tabs_button]:text-[13px]">
          <Tabs label="Order panel" options={[...TABS]} value={tab} onChange={setTab} />
        </div>
        <button
          type="button"
          aria-label="Close panel"
          onClick={onClose}
          className="-mt-1 -mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <div role="tabpanel" aria-label={TABS.find((t) => t.value === tab)?.label} className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === 'tracker' && <Tracker key={order.orderId} order={order} waiting={view.mySide === 'SALES' ? (p.orders?.waiting ?? []).map(waitingText) : []} />}
        {tab === 'files' && <OrderFileList orderId={order.orderId} />}
        {tab === 'meetings' && <ProjectMeetings projectId={order.projectId} notify={p.notify} />}
        {tab === 'details' && <Details {...p} />}
        {tab === 'activity' && <FullLog projectId={order.projectId} lastEventId={view.lastEventId} />}
      </div>
    </aside>
  );
  if (!sheet) return panel;
  return (
    <>
      <div aria-hidden className="fixed inset-0 z-30 bg-veil" onClick={onClose} />
      {panel}
    </>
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
    ['Service', d.service],
    ['Sheet status', d.sheetStatus],
    ['Service line', order.serviceLine?.name],
    ['Team', order.team?.name ?? 'No team yet'],
    ['Team Lead', s?.lead?.name],
    ['Assigned to', order.assignee?.name ?? 'Nobody yet'],
    ['Sales person', order.salesPerson],
    ['Profile', view.holding ? <HolderChip key="holder" projectId={order.projectId} initial={view.holding} /> : order.profile],
    ['Started', order.startedAt && niceDay(order.startedAt)],
    ['Due', order.dueAt ? niceDay(order.dueAt) : 'No due date'],
    ['Internal date', inner && niceDay(inner)],
    ['Instruction sheet', link(d.instructionUrl, 'Open the sheet') ?? 'Not added'],
    ['Order link', link(d.orderLink, 'Open the order')],
    ['Last synced', syncNote ?? (d.lastSyncedAt && niceWhen(d.lastSyncedAt))],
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

function ProjectMeetings({ projectId, notify }: { projectId: string; notify: SidePanelProps['notify'] }) {
  const qc = useQueryClient();
  const [changing, setChanging] = useState<{ id: string; how: 'move' | 'cancel' } | null>(null);
  const list = (when: 'upcoming' | 'past') => `/work/meetings?when=${when}&projectId=${encodeURIComponent(projectId)}&page=1&limit=20`;
  const q = useQuery({
    queryKey: ['work', 'meetings', 'project', projectId],
    queryFn: async () => {
      const [next, past] = await Promise.all([api.request<MeetingList>(list('upcoming')), api.request<MeetingList>(list('past'))]);
      return { next: next.items, past: past.items };
    },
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
  if (!next.length && !past.length) return <p className="text-sm text-ink-2">No meetings yet. Use Meeting above the message box to plan one.</p>;
  const done = (text: string) => {
    setChanging(null);
    notify({ text });
    void qc.invalidateQueries({ queryKey: ['work', 'meetings'] });
    void qc.invalidateQueries({ queryKey: COUNTS_KEY });
  };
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
              <Button type="button" size="sm" variant="outline" onClick={() => setChanging({ id: m.id, how: 'move' })}>
                Change time
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setChanging({ id: m.id, how: 'cancel' })}>
                Cancel
              </Button>
            </>
          )}
        </div>
      )}
      {!upcoming && (
        <div className="[&>div]:mt-2">
          <MeetingRecordingPanel meetingId={m.id} recordingLink={m.recordingLink} canSetRecordingLink={m.canSetRecordingLink} />
        </div>
      )}
    </li>
  );
  return (
    <div className="grid gap-5">
      {next.length > 0 && (
        <section aria-label="Upcoming">
          <h3 className="text-sm font-semibold">Upcoming</h3>
          <ul>{next.map((m) => row(m, true))}</ul>
        </section>
      )}
      {past.length > 0 && (
        <section aria-label="Completed">
          <h3 className="text-sm font-semibold">Completed</h3>
          <ul>{past.map((m) => row(m, false))}</ul>
        </section>
      )}
      {changing?.how === 'move' && <MeetingForm meetingId={changing.id} onClose={() => setChanging(null)} onDone={() => done('Meeting time changed')} />}
      {changing?.how === 'cancel' && <CancelMeetingDialog meetingId={changing.id} onClose={() => setChanging(null)} onDone={() => done('Meeting cancelled')} />}
    </div>
  );
}
