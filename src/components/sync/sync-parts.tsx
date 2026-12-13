import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { RowMenu } from '@/components/ui/menu';
import { Button } from '@/components/ui/button';
import { monthLabel, reasonHelp, reasonLabel, type Alias, type SheetSource, type SyncIssue, type SyncStatus, type Unmapped } from '@/lib/sync/types';

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Never';

/** The current sheet, when it last synced, and the last error if there is one. */
export function StatusPanel({ status, onSyncStatus, busy, message }: {
  status: SyncStatus | undefined;
  /** ADR 0058: shown only when the status says canSyncStatus. */
  onSyncStatus: () => void;
  busy?: boolean;
  message?: string;
}) {
  if (!status) return null;
  return (
    <div className="space-y-3 rounded-xl border border-line p-4">
      {status.registered ? (
        <dl className="grid gap-3 sm:grid-cols-3">
          <div>
            <dt className="text-[13px] text-muted-foreground">Month</dt>
            <dd className="text-sm">{status.month ? monthLabel(status.month) : '—'}</dd>
          </div>
          {status.tabName && (
            <div>
              <dt className="text-[13px] text-muted-foreground">Tab</dt>
              <dd className="text-sm">{status.tabName}</dd>
            </div>
          )}
          <div>
            <dt className="text-[13px] text-muted-foreground">Last synced</dt>
            <dd className={status.stale ? 'text-sm text-due-text' : 'text-sm'}>
              {when(status.lastSyncAt)}
              {status.stale && ' (out of date)'}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm">No sheet is registered for this month yet.</p>
      )}
      {status.lastError && (
        <p role="alert" className="rounded-md bg-late-bg px-3 py-2 text-[13px] text-late-text">
          The last sync stopped: {status.lastError}. Projects keep their last good data until this is fixed.
        </p>
      )}
      {status.canSyncStatus && status.registered && (
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={onSyncStatus} disabled={busy}>
            <RefreshCw aria-hidden className={cn('h-4 w-4', busy && 'animate-spin')} />
            {busy ? 'Syncing…' : 'Sync status now'}
          </Button>
          {message && <span role="status" className="text-[13px] text-ink-2">{message}</span>}
        </div>
      )}
    </div>
  );
}

export function SourceList({ sources }: { sources: SheetSource[] }) {
  if (sources.length === 0) return <p className="text-sm text-muted-foreground">No sheet has been registered yet.</p>;
  return (
    <div className="overflow-auto rounded-xl bg-paper shadow-card">
      <Table>
        <thead>
          <tr>
            <Th>Sheet</Th>
            <Th>Last sync</Th>
          </tr>
        </thead>
        <tbody>
          {sources.map((s) => (
            <Tr key={s.id}>
              <Td>
                {monthLabel(s.month)} · {s.tabName}
              </Td>
              <Td className="text-[13px] text-ink-2">
                {s.isCurrent ? 'Current · ' : ''}Synced {when(s.lastSyncAt)}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

/** Each unmapped Delivered By text once, with the number of rows waiting on it, and a way to map it. */
export function UnmappedList({ items, renderAction }: { items: Unmapped[]; renderAction: (text: string) => React.ReactNode }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Every team name in the sheet is mapped.</p>;
  return (
    <div className="overflow-auto rounded-xl bg-paper shadow-card">
      <Table>
        <thead>
          <tr>
            <Th>Sheet text</Th>
            <Th>Waiting</Th>
            <Th>
              <span className="sr-only">Map to a team</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {items.map((u) => (
            <Tr key={u.text}>
              <Td>{u.text || '(empty)'}</Td>
              <Td className="text-[13px] text-ink-2">
                {u.rowCount} {u.rowCount === 1 ? 'row' : 'rows'} waiting
              </Td>
              <Td className="text-right">{renderAction(u.text)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

export function IssueRows({ issues }: { issues: SyncIssue[] }) {
  if (issues.length === 0) return <p className="text-sm text-muted-foreground">Nothing is waiting. Every row imported.</p>;
  return (
    <div className="overflow-auto rounded-xl bg-paper shadow-card">
      <Table>
        <thead>
          <tr>
            <Th>Problem</Th>
            <Th>Row</Th>
            <Th>What to do</Th>
          </tr>
        </thead>
        <tbody>
          {issues.map((i) => (
            <Tr key={i.id} className="h-auto align-top">
              <Td className="py-2.5 font-medium">{reasonLabel(i.reason)}</Td>
              <Td className="py-2.5 tabular-nums text-[13px] whitespace-nowrap text-ink-2">
                row {i.sheetRow}
                {i.orderNumber ? ` · #${i.orderNumber}` : ''}
              </Td>
              <Td className="py-2.5 text-[13px] text-ink-2">
                {i.detail && <p>{i.detail}</p>}
                {!i.resolvedAt && <p>{reasonHelp[i.reason]}</p>}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

export function AliasList({ aliases, onRemove, busy }: { aliases: Alias[]; onRemove: (id: string) => void; busy?: boolean }) {
  if (aliases.length === 0) return <p className="text-sm text-muted-foreground">No team names are mapped yet.</p>;
  return (
    <div className="overflow-auto rounded-xl bg-paper shadow-card">
      <Table>
        <thead>
          <tr>
            <Th>Sheet text</Th>
            <Th>Team</Th>
            <Th className="w-12">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {aliases.map((a) => (
            <Tr key={a.id}>
              <Td>{a.text}</Td>
              <Td className="text-ink-2">→ {a.team.name}</Td>
              <Td className="text-right">{!busy && <RowMenu label={`Actions for ${a.text}`} items={[{ label: 'Remove', danger: true, onSelect: () => onRemove(a.id) }]} />}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
