import { RefreshCw } from 'lucide-react';
import { Paged } from '@/components/pager';
import { cn } from '@/lib/utils';
import { Chip } from '@/components/ui/display';
import { niceWhen } from '@/lib/when';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { RowMenu } from '@/components/ui/menu';
import { Button } from '@/components/ui/button';
import { KAM_TEXT } from '@/lib/work/kam-import';
import { monthLabel, reasonHelp, reasonLabel, type Alias, type SheetSource, type SyncIssue, type SyncStatus, type Unmapped } from '@/lib/sync/types';

const when = (iso: string | null) => (iso ? niceWhen(iso) : 'Never');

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
    <div className="space-y-4 rounded-xl bg-paper p-5 shadow-card">
      {status.registered ? (
        <dl className="grid gap-3 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-muted-foreground">Month</dt>
            <dd className="text-sm font-semibold">{status.month ? monthLabel(status.month) : 'Not set'}</dd>
          </div>
          {status.tabName && (
            <div>
              <dt className="text-sm text-muted-foreground">Tab</dt>
              <dd className="text-sm font-semibold">{status.tabName}</dd>
            </div>
          )}
          <div>
            <dt className="text-sm text-muted-foreground">Last synced</dt>
            <dd className={cn('text-sm font-semibold', status.stale && 'text-due-text')}>
              {when(status.lastSyncAt)}
              {status.stale && ' (out of date)'}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-sm">No sheet is registered for this month yet.</p>
      )}
      {status.lastError && (
        <p role="alert" className="rounded-md bg-late-bg px-3 py-2 text-sm text-late-text">
          The last sync stopped: {status.lastError.replace(/\.$/, '')}. Projects keep their last good data until this is fixed.
        </p>
      )}
      {status.serviceAccountEmail && (
        <p className="text-sm text-ink-2">
          Share the KAM sheet as Viewer with{' '}
          <span className="select-all break-all font-semibold text-foreground">{status.serviceAccountEmail}</span> so the portal can read it.
        </p>
      )}
      {status.canSyncStatus && status.registered && (
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={onSyncStatus} disabled={busy}>
            <RefreshCw aria-hidden className={cn('h-4 w-4', busy && 'animate-spin')} />
            {busy ? 'Updating…' : KAM_TEXT.statusButton}
          </Button>
          {message && <span role="status" className="text-sm text-ink-2">{message}</span>}
          <p className="basis-full text-sm text-ink-2">
            This only updates projects that are already in the portal. To bring in a new project, open Orders and choose New order.
          </p>
        </div>
      )}
    </div>
  );
}

export function SourceList({ sources }: { sources: SheetSource[] }) {
  if (sources.length === 0) return <p className="text-sm text-muted-foreground">No sheet has been registered yet.</p>;
  return (
    <Paged rows={sources}>
      {(shown) => (
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
      <Table>
        <thead>
          <tr>
            <Th>Sheet</Th>
            <Th>Last sync</Th>
          </tr>
        </thead>
        <tbody>
          {shown.map((s) => (
            <Tr key={s.id}>
              <Td>
                <span className="font-semibold">{monthLabel(s.month)}</span>, tab {s.tabName}
              </Td>
              <Td className="text-sm text-ink-2">
                {s.isCurrent && (
                  <Chip tone="done" className="mr-2">
                    Current
                  </Chip>
                )}
                {s.lastSyncAt ? `Synced ${when(s.lastSyncAt)}` : 'Never synced'}
              </Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
      )}
    </Paged>
  );
}

/** Each Delivered By text of the sheet that is no team in the portal, with its number of rows, and a way to map it. */
export function UnmappedList({ items, renderAction }: { items: Unmapped[]; renderAction: (text: string) => React.ReactNode }) {
  if (items.length === 0) return <p className="text-sm text-muted-foreground">Every team name in this month&apos;s sheet is in the portal.</p>;
  return (
    <Paged rows={items}>
      {(shown) => (
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
      <Table>
        <thead>
          <tr>
            <Th>Sheet text</Th>
            <Th>In the sheet</Th>
            <Th>
              Map to a team
            </Th>
          </tr>
        </thead>
        <tbody>
          {shown.map((u) => (
            <Tr key={u.text}>
              <Td className="font-semibold">{u.text || '(empty)'}</Td>
              <Td>
                <Chip tone="warn">{`${u.rowCount} ${u.rowCount === 1 ? 'row' : 'rows'}`}</Chip>
              </Td>
              <Td>{renderAction(u.text)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
      )}
    </Paged>
  );
}

export function IssueRows({ issues }: { issues: SyncIssue[] }) {
  if (issues.length === 0) return <p className="text-sm text-muted-foreground">Nothing is waiting. Every row imported.</p>;
  return (
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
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
              <Td className="py-2.5 tabular-nums text-sm whitespace-nowrap text-ink-2">
                row {i.sheetRow}
                {i.orderNumber ? ` · #${i.orderNumber}` : ''}
              </Td>
              <Td className="py-2.5 text-sm text-ink-2">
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
    <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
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
              <Td className="font-semibold">{a.text}</Td>
              <Td className="text-ink-2">
                Goes to <span className="text-ink">{a.team.name}</span>
              </Td>
              <Td className="text-right">{!busy && <RowMenu label={`Actions for ${a.text}`} items={[{ label: 'Remove', danger: true, onSelect: () => onRemove(a.id) }]} />}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}
