'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import { Paged } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { useSession } from '@/lib/auth/session';
import { useOverview } from '@/lib/flow/api';
import { orderPath } from '@/lib/flow/old-links';
import { useFlowRole } from '@/lib/flow/role';
import type { GroupRow, NotInTabRow, OrderRow } from '@/lib/flow/types';
import { PageError, PageLoading } from './admin/states';
import { useToast } from './admin/toast';
import { mayStartOrder, StartOrderDialogs } from './new-order';
import { Box, DueCell, EmptyState, FlowCard, PageHead, PersonCell, orderHref } from './parts';

const hello = (now = new Date()) => (now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening');

/** The orders of one service line that match one column. */
const lineHref = (id: string, extra = ''): string => `/orders?serviceLineId=${encodeURIComponent(id)}${extra}`;
const COLUMNS: { label: string; key: keyof GroupRow & ('open' | 'inProgress' | 'issues' | 'overdue' | 'inQc' | 'delivered'); extra: string }[] = [
  { label: 'Open', key: 'open', extra: '' },
  { label: 'In progress', key: 'inProgress', extra: '&status=inProgress' },
  { label: 'Issues', key: 'issues', extra: '&tab=issues' },
  { label: 'Overdue', key: 'overdue', extra: '&tab=overdue' },
  { label: 'In QC', key: 'inQc', extra: '&status=inQc' },
  { label: 'Delivered', key: 'delivered', extra: '&tab=delivered&status=delivered' },
];

function WhoHasTheWork({ rows, total }: { rows: OrderRow[]; total: number }) {
  return (
    <Box
      title="Who has the work"
      action={
        <Link href="/orders" className="f-link">
          See all {total}
        </Link>
      }
    >
      {rows.length === 0 ? (
        <EmptyState title="No open orders" text="Every order is delivered." />
      ) : (
        <div className="f-scroll">
          <table aria-label="Who has the work" className="f-table">
            <thead>
              <tr>
                {['Order', 'With', 'Next step', 'Due'].map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.orderId}>
                  <td>
                    <Link href={orderHref(o)} className="f-name">
                      {o.client}
                    </Link>
                    <small className="f-small">{o.orderNumber ?? 'No order number'}</small>
                  </td>
                  <td>
                    <PersonCell person={o.withPerson} />
                  </td>
                  <td>{o.nextStep}</td>
                  <td>
                    <DueCell dueAt={o.dueAt} overdue={o.overdue} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Box>
  );
}

function ByServiceLine({ lines }: { lines: GroupRow[] }) {
  return (
    <Box title="By service line">
      {lines.length === 0 ? (
        <EmptyState title="No service lines yet" />
      ) : (
        <Paged rows={lines} label="Pages of service lines">
          {(shown) => (
        <div className="f-scroll">
          <table aria-label="By service line" className="f-table">
            <thead>
              <tr>
                <th scope="col">Service line</th>
                <th scope="col">Manager</th>
                {COLUMNS.map((c) => (
                  <th key={c.key} scope="col">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l.id}>
                  <td>
                    <Link href={lineHref(l.id)} className="f-name">
                      {l.name}
                    </Link>
                  </td>
                  <td>
                    <PersonCell person={l.lead} none="No manager" />
                  </td>
                  {COLUMNS.map((c) => (
                    <td key={c.key}>
                      {l[c.key] === 0 ? (
                        <span className="text-ink-3">0</span>
                      ) : (
                        <Link href={lineHref(l.id, c.extra)} className={c.key === 'overdue' ? 'font-semibold text-late' : 'f-link'}>
                          {l[c.key]}
                        </Link>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          )}
        </Paged>
      )}
    </Box>
  );
}

const monthName = (ym: string | null): string => {
  if (!ym) return 'Unknown';
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

/** ADR 0147: open orders the current KAM tab does not have, so KAM can add them. Shown only when there are some. */
function NotInTab({ rows, total }: { rows: NotInTabRow[]; total: number }) {
  return (
    <Box title={`Open, but not in this month's tab · ${total}`}>
      <p className="f-small mb-3">Lists and counts show only this month&rsquo;s tab. Add these orders to it in the KAM sheet.</p>
      <Paged rows={rows} label="Pages of orders not in this month's tab">
        {(shown) => (
          <div className="f-scroll">
            <table aria-label="Open, but not in this month's tab" className="f-table">
              <thead>
                <tr>
                  {['Client', 'Order', 'Team', 'Last month'].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.orderId}>
                    <td>
                      <Link href={orderPath(r.projectId, { order: r.orderId })} className="f-name">
                        {r.client}
                      </Link>
                    </td>
                    <td>{r.orderNumber ?? 'No order number'}</td>
                    <td>{r.team ?? <span className="text-ink-3">No team</span>}</td>
                    <td>{monthName(r.lastMonth)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Paged>
      {total > rows.length && <p className="f-small mt-3">Showing the {rows.length} newest of {total}.</p>}
    </Box>
  );
}

/** /dashboard for the Super Admin and the Viewer. Read only: every number opens its orders. */
export function AdminDashboard() {
  const { user } = useSession();
  const q = useOverview();
  const { role } = useFlowRole();
  const router = useRouter();
  const toast = useToast();
  const [importing, setImporting] = useState(false);
  const first = user?.name?.trim().split(/\s+/)[0];
  // ADR 0126: the Super Admin adds orders exactly as Sales does: the same New order button and dialogs. The Viewer does not.
  const head = (
    <>
      <PageHead title={first ? `${hello()}, ${first}` : hello()} sub="Where every order stands right now.">
        {mayStartOrder(role) && (
          <Button type="button" onClick={() => setImporting(true)}>
            <Plus aria-hidden className="h-4 w-4" />
            New order
          </Button>
        )}
      </PageHead>
      {importing && <StartOrderDialogs role={role} onClose={() => setImporting(false)} onOpen={(id) => router.push(orderPath(id))} onToast={toast.show} />}
      {toast.node}
    </>
  );
  if (q.isPending) return <PageLoading />;
  if (q.isError || !q.data) {
    return (
      <>
        {head}
        <PageError text="The dashboard could not be loaded." onRetry={() => void q.refetch()} />
      </>
    );
  }
  const o = q.data;
  return (
    <>
      {head}
      <FlowCard counts={o.counts} overdue={o.overdue} dueSoon={o.dueSoon} openIssues={o.openIssues} />
      <WhoHasTheWork rows={o.whoHasWork} total={o.openTotal} />
      <ByServiceLine lines={o.serviceLines} />
      {o.notInTab && o.notInTab.total > 0 && <NotInTab rows={o.notInTab.rows} total={o.notInTab.total} />}
    </>
  );
}
