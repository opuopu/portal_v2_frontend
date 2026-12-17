'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAccess } from '@/lib/auth/access';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { EmptyCard } from '@/components/ui/feedback';
import { niceDay } from '@/lib/when';
import { SyncTitle } from './sync-tabs';
import { Button } from '@/components/ui/button';
import { Pager } from '@/components/pager';
import { allInstructions, instructionFor, ownerLabel } from '@/lib/sync/instructions';
import { MAIN_REASONS, reasonLabel, type PageMeta, type SheetSource, type SyncIssue } from '@/lib/sync/types';
import { cn } from '@/lib/utils';

const when = (iso: string) => niceDay(iso);

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        });
      }}
    >
      {done ? 'Copied' : label}
    </Button>
  );
}

/** Rows the sync could not import, each with what to change in the sheet. For Heads who tell the sheet's owners. */
export function SheetProblems() {
  const access = useAccess();
  const caps = access.data?.capabilities;
  const allowed = !!(caps?.canRegisterSheet || caps?.canMapTeamNames);
  const [reason, setReason] = useState('');
  const [page, setPage] = useState(1);

  const issues = useQuery({
    queryKey: ['sync', 'problems', reason, page],
    queryFn: () => api.requestFull<SyncIssue[], PageMeta>(`/sync-issues?page=${page}&limit=50${reason === 'OTHER' ? '&scope=other' : reason ? `&reason=${reason}` : '&scope=main'}`),
    enabled: allowed,
  });
  const sources = useQuery({
    queryKey: ['sync', 'sources'],
    queryFn: () => api.request<SheetSource[]>('/sheet-sources?limit=12'),
    enabled: !!caps?.canRegisterSheet,
  });
  const current = (sources.data ?? []).find((s) => s.isCurrent);

  if (access.isLoading) return <p className="text-muted-foreground">Loading…</p>;
  if (!allowed) return <p className="text-muted-foreground">You cannot open the sheet problems. Ask Super Admin or your Head if you need it.</p>;

  const rows = issues.data?.data ?? [];
  const total = issues.data?.meta?.total ?? 0;
  return (
    <section className="space-y-5">
      <SyncTitle
        title="Sheet problems"
        subtitle="Rows from the KAM sheet that did not import, and what to change in the sheet."
        actions={
          <>
          {current && (
            <Button asChild size="sm" variant="outline">
              <a href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(current.spreadsheetId)}/edit`} target="_blank" rel="noopener noreferrer">
                Open the sheet
              </a>
            </Button>
          )}
          {rows.length > 0 && <CopyButton text={allInstructions(rows)} label="Copy all instructions" />}
          </>
        }
      />

      <div role="group" aria-label="Filter by reason" className="flex flex-wrap gap-2">
        {(['', ...MAIN_REASONS, 'OTHER'] as const).map((key) => [key, key === '' ? 'All' : key === 'OTHER' ? 'Other problems' : reasonLabel(key)] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={reason === key}
            className={cn('h-10 rounded-md border px-3.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35', reason === key ? 'border-transparent bg-brand-soft text-brand-2' : 'border-input bg-paper text-ink hover:bg-surface')}
            onClick={() => (setReason(key), setPage(1))}
          >
            {label}
          </button>
        ))}
      </div>

      {issues.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {issues.isError && (
        <p role="alert" className="text-late-text">
          The list could not be loaded.
        </p>
      )}
      {issues.data && rows.length === 0 && <EmptyCard text="Nothing is waiting. Every row imported." />}
      {total > 0 && (
        <p className="text-sm text-muted-foreground">
          {total} {total === 1 ? 'row' : 'rows'} waiting
        </p>
      )}

      {rows.length > 0 && (
        <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
          <Table stack>
            <thead>
              <tr>
                <Th>Problem</Th>
                <Th>Row</Th>
                <Th>Since</Th>
                <Th>What to do</Th>
                <Th className="w-20" />
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <Tr key={i.id} className="h-auto align-top">
                  <Td data-full className="py-2.5 font-semibold max-md:pr-20">{reasonLabel(i.reason)}</Td>
                  <Td className="py-2.5 tabular-nums whitespace-nowrap">
                    Row {i.sheetRow}
                    {i.orderNumber && <span className="block text-xs text-ink-2">#{i.orderNumber}</span>}
                  </Td>
                  <Td className="py-2.5 whitespace-nowrap">
                    {when(i.firstSeenAt)}
                    {i.owner && <span className="block text-xs text-ink-2">Owner: {ownerLabel(i.owner)}</span>}
                  </Td>
                  <Td data-full className="py-2.5 text-ink-2 md:min-w-[280px]">{instructionFor(i)}</Td>
                  <Td data-end className="py-2.5 text-right">
                    <CopyButton text={`${instructionFor(i)}${i.owner ? ` Owner: ${ownerLabel(i.owner)}.` : ''}`} label="Copy" />
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </div>
      )}
      <Pager meta={issues.data?.meta} onPage={setPage} />
      <p className="text-sm text-muted-foreground">The portal only reads the sheet. After the sheet is fixed, the next sync (every 2 minutes) imports the row and it leaves this list.</p>
    </section>
  );
}
