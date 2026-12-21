'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FileAttachment } from '@/components/work/work-history';
import { Pager } from '@/components/pager';
import { SearchInput, Segmented } from '@/components/ui/controls';
import { EmptyCard, ErrorState, Skeleton } from '@/components/ui/feedback';
import { PageHeader } from '@/components/ui/page';
import { useProofLog, type IssueRow, type Person, type ProofKind, type SentRow } from '@/lib/flow/proof-log';
import type { ProofFile } from '@/lib/work/proof';
import { niceWhen } from '@/lib/when';

// ADR 0103: one page where the Super Admin checks the record behind every claim. Read only.

const when = (iso: string | null | undefined) => (iso ? niceWhen(iso) : '');
const who = (p: Person | null | undefined) => p?.fullName ?? 'Someone';

function Files({ files, label }: { files: ProofFile[]; label: string }) {
  if (files.length === 0) return null;
  return (
    <div className="mt-2">
      <p className="mb-1 text-xs font-medium text-ink-2">{label}</p>
      <div className="flex flex-wrap gap-2">
        {files.map((f) => (
          <FileAttachment key={f.key} a={{ id: f.key, ...f }} />
        ))}
      </div>
    </div>
  );
}

/** One record: what happened on the left, the proof on the right. */
function Row({ title, chip, tone = 'G', lines, href, evidence }: { title: string; chip: string; tone?: 'G' | 'Y' | 'R' | 'B' | ''; lines: string[]; href: string | null; evidence: React.ReactNode }) {
  return (
    <li className="grid gap-4 rounded-xl border border-line bg-paper p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <span className={`f-chip ${tone} mb-1.5`}>{chip}</span>
        <p className="font-semibold text-ink [overflow-wrap:anywhere]">{href ? <Link href={href} className="hover:underline">{title}</Link> : title}</p>
        {lines.map((l) => (
          <p key={l} className="mt-0.5 text-sm text-ink-2 [overflow-wrap:anywhere]">
            {l}
          </p>
        ))}
      </div>
      <div className="min-w-0">{evidence}</div>
    </li>
  );
}

const sentRow = (r: SentRow) => (
  <Row
    key={r.id}
    chip={r.message?.delivery ? 'Delivery' : 'Client update'}
    tone={r.message?.delivery ? 'G' : 'B'}
    title={r.message?.body || 'Sent to client'}
    href={`/orders/${r.project.id}`}
    lines={[
      `${r.project.clientUserId}, ${r.project.profileName}${r.orderNumber ? `, ${r.orderNumber}` : ''}`,
      r.message ? `Written by ${who(r.message.writtenBy)}, ${when(r.message.writtenAt)}` : '',
      r.message?.qcBy ? `Passed QC by ${who(r.message.qcBy)}, ${when(r.message.qcAt)}` : '',
      `Sent by ${who(r.sentBy)}, ${when(r.sentAt)}`,
    ].filter(Boolean)}
    evidence={
      <>
        <Files files={r.message?.files ?? []} label="Attached by Operation" />
        <Files files={r.proof ? [r.proof] : []} label="Proof from Sales" />
      </>
    }
  />
);

const ISSUE_CHIP: Record<string, [string, 'G' | 'Y' | 'R' | 'B' | '']> = {
  OPEN: ['Issue open', 'R'],
  WIP: ['Issue in progress', 'B'],
  RESOLVED: ['Issue resolved', 'G'],
};

const issueRow = (r: IssueRow) => (
  <Row
    key={r.id}
    chip={ISSUE_CHIP[r.status]?.[0] ?? 'Issue'}
    tone={ISSUE_CHIP[r.status]?.[1] ?? ''}
    title={r.summary}
    href={r.project ? `/orders/${r.project.id}` : null}
    lines={[
      `${r.clientName}${r.profileName ? `, ${r.profileName}` : ''}, ${r.orderNumber}`,
      `Raised by ${who(r.raisedBy)}, ${when(r.raisedAt)}`,
      r.resolved ? `Resolved by ${who(r.resolved.by)}, ${when(r.resolved.at)}${r.resolved.note ? `: ${r.resolved.note}` : ''}` : r.status === 'RESOLVED' ? '' : 'Not resolved yet',
    ].filter(Boolean)}
    evidence={
      <>
        <Files files={r.raisedFiles} label="Raised with" />
        {r.screenshotUrl && /^https?:\/\//i.test(r.screenshotUrl) && (
          <a href={r.screenshotUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-sm text-link underline">
            Open the screenshot link
          </a>
        )}
        <Files files={r.resolved?.proof ?? []} label="Resolved with" />
      </>
    }
  />
);

export function ProofLogView() {
  const [kind, setKind] = useState<ProofKind>('sent');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const log = useProofLog(kind, q.trim(), page);
  // While another tab loads, the last answer stays on screen; draw each list only with its own rows.
  const items = log.data?.kind === kind ? log.data.items : [];
  const meta = log.data?.meta;
  return (
    <div className="space-y-5">
      <PageHeader title="Proof log" subtitle="Every message sent to a client and every issue, with the files and proof behind it." />
      <Segmented
        label="What to show"
        value={kind}
        onChange={(k) => {
          setKind(k);
          setPage(1);
        }}
        options={[
          { value: 'sent', label: 'Updates and deliveries' },
          { value: 'issues', label: 'Issues' },
        ]}
      />
      <SearchInput
        aria-label="Search the Proof log"
        placeholder="Search by client, order, profile or text"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setPage(1);
        }}
        onClear={() => {
          setQ('');
          setPage(1);
        }}
      />
      {log.isPending || (log.isFetching && log.data?.kind !== kind) ? (
        <Skeleton className="h-40" />
      ) : log.isError ? (
        <ErrorState text="The Proof log did not load." onRetry={() => void log.refetch()} />
      ) : items.length === 0 ? (
        <EmptyCard text={q ? 'Nothing matches this search.' : kind === 'sent' ? 'Nothing has been sent with proof yet.' : 'No issues yet.'} />
      ) : (
        <ul className="grid gap-3" aria-label="Records">
          {kind === 'sent' ? (items as SentRow[]).map(sentRow) : (items as IssueRow[]).map(issueRow)}
        </ul>
      )}
      {!log.isPending && log.data?.kind === kind && <Pager meta={meta} onPage={setPage} />}
    </div>
  );
}
