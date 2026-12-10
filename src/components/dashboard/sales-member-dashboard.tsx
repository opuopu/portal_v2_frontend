'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { HandoverNote } from '@/components/ai/handover-note';
import { useWorkCounts } from '@/components/notifications/unread';
import { StartShiftCard, type StartWithProfilesResult } from '@/components/shifts/start-shift-screen';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { ClientUpdatePanel } from '@/components/work/client-update-panel';
import { KamImportDialog } from '@/components/work/kam-import';
import { aiVisible, useAiStatus } from '@/lib/ai/ai';
import { useFeatures } from '@/lib/auth/features';
import { ApiError } from '@/lib/api';
import { showShiftNotice, useShiftGate, type ShiftSession } from '@/lib/shifts';
import { cn } from '@/lib/utils';
import { deskRowHref, fetchSalesDesk, isNotSales, salesDeskKey, type DeskTicket, type SalesDesk } from '@/lib/work/sales-desk';
import { BOX_PARAM, BOXES, heading, LOAD_FAILED, meetingRow, ring, RowItem, ticketRow, type Row, type SalesBoxKey } from './sales-desk-rows';
import { StatBody, statBoxClass } from './team-summary';

// T-324, T-330, T-331 (ADR 0069 §4): My dashboard of a Sales member.
// Off shift: one Start your shift card (shift, the profiles they may hold, Start takes them in one step).
// On shift: the handover note (can be closed), four boxes, one small Client issues line, + New order, then Requests
// from Ops (oldest first, Reply opens the message) and Client updates due (with the AI draft). The boxes read the
// same numbers as the sidebar badges (GET /work/counts `sales`); the lists come from GET /work/sales-desk.

type MoreKey = 'readyToDeliver' | 'meetingsToday' | 'clientIssues';
type Session = ShiftSession & { handoverText?: string };
const REQUESTS_ID = 'sales-requests-list';
const UPDATES_ID = 'sales-updates-list';
const MORE_ID = 'sales-more-list';
const oldestFirst = (a: DeskTicket, b: DeskTicket) => a.openedAt.localeCompare(b.openedAt);
const boxDef = (key: SalesBoxKey) => BOXES.find((b) => b.key === key)!;

export function SalesMemberDashboard({ box: firstBox = null }: { /** `?box=`: the list to open first. */ box?: string | null }) {
  const router = useRouter();
  const gate = useShiftGate();
  const [report, setReport] = useState<StartWithProfilesResult | null>(null);
  const q = useQuery({
    queryKey: salesDeskKey(null),
    queryFn: () => fetchSalesDesk(null),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry: (count, e) => !(e instanceof ApiError) && count < 1,
  });
  const refused = q.isError && isNotSales(q.error);
  // Not Sales at all: My Work.
  useEffect(() => {
    if (refused) router.replace('/my-work');
  }, [refused, router]);

  const session = (gate.data?.session ?? null) as Session | null;
  const offShift = !!gate.data && !session;

  if (refused) return <p className="text-sm text-ink-2">Going to My Work…</p>;
  if (gate.loading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (offShift && gate.data) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6" data-shift="off">
        <PageHeader title="My dashboard" subtitle="Start your shift to see your work." />
        <StartShiftCard data={gate.data} onStarted={setReport} />
      </div>
    );
  }
  return <OnShift session={session} report={report} onCloseReport={() => setReport(null)} desk={q} firstBox={firstBox} />;
}

function OnShift({
  session,
  report,
  onCloseReport,
  desk,
  firstBox,
}: {
  session: Session | null;
  report: StartWithProfilesResult | null;
  onCloseReport: () => void;
  desk: { data: SalesDesk | undefined; isError: boolean; refetch: () => unknown };
  firstBox: string | null;
}) {
  const router = useRouter();
  const counts = useWorkCounts();
  const ai = useAiStatus();
  const showAi = aiVisible(ai.data);
  // T-337: FEATURE_CLIENT_UPDATES off hides the Client updates due box and list; FEATURE_AI off hides the handover note.
  const features = useFeatures();
  const first = firstBox ? BOX_PARAM[firstBox] : undefined;
  const [more, setMore] = useState<MoreKey | null>(first === 'readyToDeliver' || first === 'meetingsToday' || first === 'clientIssues' ? first : null);
  const [draftFor, setDraftFor] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const data = desk.data;

  // Box = badge: the three ticket counts come from /work/counts; meetings today from the desk.
  const countOf = (k: SalesBoxKey): number => {
    if (k !== 'meetingsToday' && counts?.sales) return counts.sales[k];
    return data?.counts?.[k] ?? 0;
  };
  const requests: Row[] = [...(data?.requestsFromOps ?? [])].sort(oldestFirst).map((t) => ticketRow(t, { profile: false }));
  const updates = [...(data?.clientUpdatesDue ?? [])].sort(oldestFirst);
  const moreRows: Row[] = !data || !more ? [] : more === 'meetingsToday' ? (data.meetingsToday ?? []).map((m) => meetingRow(m, { profile: false })) : (data[more] ?? []).map((t) => ticketRow(t, { profile: false }));
  const moreDef = more ? boxDef(more) : null;

  const goTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const opened = (text: string, project: { id: string }, visible = true) => {
    setImporting(false);
    showShiftNotice(text);
    if (visible) router.push(deskRowHref(project.id));
  };

  const boxes: { key: SalesBoxKey; label: string; onClick: () => void; current: boolean }[] = [
    { key: 'requestsFromOps', label: 'Requests from Ops', onClick: () => goTo(REQUESTS_ID), current: false },
    ...(features.clientUpdates ? [{ key: 'clientUpdatesDue' as const, label: 'Client updates due', onClick: () => goTo(UPDATES_ID), current: false }] : []),
    { key: 'readyToDeliver', label: 'Ready to deliver', onClick: () => setMore((m) => (m === 'readyToDeliver' ? null : 'readyToDeliver')), current: more === 'readyToDeliver' },
    { key: 'meetingsToday', label: 'Meetings today', onClick: () => setMore((m) => (m === 'meetingsToday' ? null : 'meetingsToday')), current: more === 'meetingsToday' },
  ];
  const issues = countOf('clientIssues');
  // Three boxes sit in one row, four in two, so the grid has no gap.
  const grid = boxes.length === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2';

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6" data-shift="on">
      <PageHeader
        title="My dashboard"
        subtitle="Everything on the profiles you hold now."
        actions={
          <Button type="button" onClick={() => setImporting(true)}>
            <Plus aria-hidden className="h-4 w-4" />
            New order
          </Button>
        }
      />

      {report && report.failed.length > 0 && (
        <div role="alert" className="rounded-xl bg-chip-danger-bg px-4 py-3 text-sm text-chip-danger-ink">
          <div className="flex items-start justify-between gap-3">
            <p className="font-medium">Your shift started, but some profiles were not taken:</p>
            <button type="button" className={cn('shrink-0 rounded text-[13px] underline underline-offset-4', ring)} onClick={onCloseReport}>
              Close
            </button>
          </div>
          <ul className="mt-1 list-disc pl-5">
            {report.failed.map((f) => (
              <li key={f.profileId}>
                {f.name ?? 'A profile'}: {f.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {session && features.ai && <HandoverBlock session={session} />}

      {desk.isError && !data ? (
        <ErrorState text={LOAD_FAILED} onRetry={() => void desk.refetch()} />
      ) : !data ? (
        <div className={cn('grid gap-4', grid)} role="status" aria-label="Loading…" aria-busy="true">
          {boxes.map((b) => (
            <Skeleton key={b.key} className="h-[120px] rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <section aria-label="Summary" className="flex flex-col gap-2">
            <div className={cn('grid gap-4', grid)}>
              {boxes.map((b) => {
                const d = boxDef(b.key);
                const n = countOf(b.key);
                const tone = d.tone && n > 0 ? d.tone : null;
                return (
                  <button key={b.key} type="button" data-box={b.key} data-tone={tone ?? undefined} aria-pressed={b.current} aria-label={`${b.label}: ${n}`} onClick={b.onClick} className={statBoxClass({ link: true, current: b.current })}>
                    <StatBody value={n} label={b.label} hint={d.hint(false)} icon={d.icon} tint={d.tint} tone={tone} />
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-client-issues={issues}
              aria-pressed={more === 'clientIssues'}
              onClick={() => setMore((m) => (m === 'clientIssues' ? null : 'clientIssues'))}
              className={cn('self-start rounded px-1 text-[13px] underline-offset-4 hover:underline', issues > 0 ? 'text-chip-danger-ink' : 'text-ink-2', ring)}
            >
              Client issues with Ops: {issues}
            </button>
          </section>

          {more && moreDef && (
            <section id={MORE_ID} aria-labelledby={`${MORE_ID}-heading`} className="space-y-3">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id={`${MORE_ID}-heading`} className={heading}>
                  {more === 'clientIssues' ? 'Client issues with Ops' : boxes.find((b) => b.key === more)?.label} <span className="font-sans text-[13px] font-medium text-ink-2">{countOf(more)}</span>
                </h2>
                <button type="button" className={cn('rounded text-[13px] font-medium text-brand underline-offset-4 hover:underline', ring)} onClick={() => setMore(null)}>
                  Close
                </button>
              </div>
              <List rows={moreRows} empty={moreDef.empty} />
            </section>
          )}

          <section id={REQUESTS_ID} aria-labelledby={`${REQUESTS_ID}-heading`} className="scroll-mt-6 space-y-3">
            <h2 id={`${REQUESTS_ID}-heading`} className={heading}>
              Requests from Ops <span className="font-sans text-[13px] font-medium text-ink-2">{countOf('requestsFromOps')}</span>
            </h2>
            <List rows={requests} empty={boxDef('requestsFromOps').empty} action="Reply" />
          </section>

          {features.clientUpdates && (
          <section id={UPDATES_ID} aria-labelledby={`${UPDATES_ID}-heading`} className="scroll-mt-6 space-y-3">
            <h2 id={`${UPDATES_ID}-heading`} className={heading}>
              Client updates due <span className="font-sans text-[13px] font-medium text-ink-2">{countOf('clientUpdatesDue')}</span>
            </h2>
            {updates.length === 0 ? (
              <div className="rounded-xl bg-paper shadow-card">
                <EmptyState text={boxDef('clientUpdatesDue').empty} />
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {updates.map((t) => {
                  const row = ticketRow(t, { profile: false });
                  const open = draftFor === t.id;
                  return (
                    <RowItem
                      key={row.id}
                      row={row}
                      extra={
                        showAi ? (
                          <Button type="button" size="sm" variant="outline" aria-expanded={open} aria-label={`AI draft for ${row.title}`} onClick={() => setDraftFor(open ? null : t.id)}>
                            AI draft
                          </Button>
                        ) : null
                      }
                      below={open ? <ClientUpdatePanel projectId={t.projectId} /> : null}
                    />
                  );
                })}
              </ul>
            )}
          </section>
          )}
        </>
      )}

      {importing && (
        <KamImportDialog
          onClose={() => setImporting(false)}
          onOpen={(id) => {
            setImporting(false);
            router.push(deskRowHref(id));
          }}
          onCreated={(text, project, visible) => opened(text, project, visible)}
          canAddOrder
          onOrderAdded={(text, project) => opened(text, project)}
        />
      )}
    </div>
  );
}

function List({ rows, empty, action }: { rows: Row[]; empty: string; action?: string }) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl bg-paper shadow-card">
        <EmptyState text={empty} />
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <RowItem key={r.id} row={r} action={action} />
      ))}
    </ul>
  );
}

/** The handover note of this shift. Closing it is remembered for this shift only. */
function HandoverBlock({ session }: { session: Session }) {
  const key = `handover-closed:${session.id}`;
  const [closed, setClosed] = useState(true);
  // Read the remembered state when the shift changes (state adjusted during render, not in an effect).
  const [readFor, setReadFor] = useState<string | null>(null);
  if (readFor !== key) {
    setReadFor(key);
    setClosed(typeof window === 'undefined' || window.localStorage.getItem(key) === '1');
  }
  if (closed) return null;
  const fallback = session.handoverText || 'Nothing open on these profiles.';
  const close = () => {
    window.localStorage.setItem(key, '1');
    setClosed(true);
  };
  return (
    <section aria-labelledby="handover-heading" className="rounded-xl bg-paper shadow-card px-4 py-3">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 id="handover-heading" className={heading}>
          Handover note
        </h2>
        <button type="button" className={cn('rounded text-[13px] font-medium text-brand underline-offset-4 hover:underline', ring)} onClick={close} aria-label="Close the handover note">
          Close
        </button>
      </div>
      {session.handoverNote ? <HandoverNote note={session.handoverNote} fallback={fallback} /> : <p className="text-sm whitespace-pre-line text-ink">{fallback}</p>}
    </section>
  );
}
