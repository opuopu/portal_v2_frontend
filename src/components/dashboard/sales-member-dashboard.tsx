'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { HandoverNote } from '@/components/ai/handover-note';
import { StartShiftCard, type StartWithProfilesResult } from '@/components/shifts/start-shift-screen';
import { Button } from '@/components/ui/button';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { KamImportDialog } from '@/components/work/kam-import';
import { useFeatures } from '@/lib/auth/features';
import { ApiError } from '@/lib/api';
import { showShiftNotice, useShiftGate, type ShiftSession } from '@/lib/shifts';
import { cn } from '@/lib/utils';
import { fetchSalesBoard, salesBoardKey, type SalesBoard } from '@/lib/work/sales-board';
import { deskRowHref, isNotSales } from '@/lib/work/sales-desk';
import { useGreeting } from './greeting';
import { SalesBoardView } from './sales-board';
import { heading, LOAD_FAILED, ring } from './sales-desk-rows';

// T-324, T-331, T-348 (ADR 0069 §4, ADR 0087): My dashboard of a Sales member.
// Off shift: one Start your shift card (shift, the profiles they may hold, Start takes them in one step).
// On shift: the handover note (can be closed), + New order, then the one Sales design (sales-board.tsx): the six cards
// over the profiles they hold and one table of the projects on those profiles. Data: GET /work/sales-board.

type Session = ShiftSession & { handoverText?: string };

export function SalesMemberDashboard({ box = null }: { /** `?box=`: the list this page shows; none shows the summary (T-380). */ box?: string | null }) {
  const router = useRouter();
  const greeting = useGreeting();
  const gate = useShiftGate();
  const [report, setReport] = useState<StartWithProfilesResult | null>(null);
  const q = useQuery({
    queryKey: salesBoardKey(null),
    queryFn: () => fetchSalesBoard(null),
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
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4" aria-busy="true">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }
  if (offShift && gate.data) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6" data-shift="off">
        <PageHeader title={greeting} subtitle="Start your shift to see your work." />
        <StartShiftCard data={gate.data} onStarted={setReport} />
      </div>
    );
  }
  return <OnShift session={session} report={report} onCloseReport={() => setReport(null)} desk={q} box={box} />;
}

function OnShift({
  session,
  report,
  onCloseReport,
  desk,
  box,
}: {
  session: Session | null;
  report: StartWithProfilesResult | null;
  onCloseReport: () => void;
  desk: { data: SalesBoard | undefined; isError: boolean; refetch: () => unknown };
  box: string | null;
}) {
  const router = useRouter();
  const greeting = useGreeting();
  // T-337: FEATURE_AI off hides the handover note.
  const features = useFeatures();
  const [importing, setImporting] = useState(false);
  const data = desk.data;

  const opened = (text: string, project: { id: string }, visible = true) => {
    setImporting(false);
    showShiftNotice(text);
    if (visible) router.push(deskRowHref(project.id));
  };

  return (
    <div className="flex w-full flex-col gap-6" data-shift="on">
      {(!box || !data) && (<PageHeader
        title={greeting}
        subtitle="The profiles you hold now."
        actions={
          <Button type="button" onClick={() => setImporting(true)}>
            <Plus aria-hidden className="h-4 w-4" />
            New order
          </Button>
        }
      />)}

      {report && report.failed.length > 0 && (
        <div role="alert" className="rounded-xl bg-chip-danger-bg px-4 py-3 text-sm text-chip-danger-ink">
          <div className="flex items-start justify-between gap-3">
            <p className="font-medium">Your shift started, but some profiles were not taken:</p>
            <button type="button" className={cn('shrink-0 rounded text-sm underline underline-offset-4', ring)} onClick={onCloseReport}>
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

      {!box && session && features.ai && <HandoverBlock session={session} />}

      {desk.isError && !data ? (
        <ErrorState text={LOAD_FAILED} onRetry={() => void desk.refetch()} />
      ) : !data ? (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6" role="status" aria-label="Loading…" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-[120px] rounded-2xl" />
          ))}
        </div>
      ) : (
        <SalesBoardView data={data} box={box} />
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
        <button type="button" className={cn('rounded text-sm font-medium text-brand underline-offset-4 hover:underline', ring)} onClick={close} aria-label="Close the handover note">
          Close
        </button>
      </div>
      {session.handoverNote ? <HandoverNote note={session.handoverNote} fallback={fallback} /> : <p className="text-sm whitespace-pre-line text-ink">{fallback}</p>}
    </section>
  );
}
