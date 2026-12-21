'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Clock } from 'lucide-react';
import { Paged } from '@/components/pager';
import { useGreeting } from '@/components/dashboard/greeting';
import { Button } from '@/components/ui/button';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { useSalesOverview } from '@/lib/flow/api';
import { useFlowRole } from '@/lib/flow/role';
import type { OrderRow, SalesOverview } from '@/lib/flow/types';
import { plural } from '@/lib/shifts';
import { niceWhen } from '@/lib/when';
import { Box, DueCell, EmptyState, Figures, orderHref, OrdersTable, PageHead, PersonCell } from './parts';
import { GiveProfile } from './sales/give-profile';

// ADR 0102: the Sales dashboard, from GET /flow/sales-overview. A member sees the orders of the profiles they hold,
// a Leader those of the team.


export function SalesDashboard() {
  const { role } = useFlowRole();
  const greeting = useGreeting();
  const { data, isPending, refetch } = useSalesOverview();

  if (isPending) {
    return (
      <div aria-busy="true" className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!data) {
    return (
      <>
        <PageHead title={greeting} />
        <ErrorState text="Could not load your dashboard." onRetry={() => void refetch()} />
      </>
    );
  }
  return role === 'SALES_LEADER' ? <LeaderView data={data} greeting={greeting} /> : <MemberView data={data} greeting={greeting} />;
}

function MemberView({ data, greeting }: { data: SalesOverview; greeting: string }) {
  if (!data.shift) {
    return (
      <>
        <PageHead title={greeting} />
        <EmptyState page icon={Clock} title="You are not on shift" text="Add the profiles you are working on today, then start your shift.">
          <Button asChild>
            <Link href="/my-shift">Set up my shift</Link>
          </Button>
        </EmptyState>
      </>
    );
  }
  return (
    <>
      <PageHead title={greeting} sub={`${data.shift.name} shift, ${plural(data.profilesHeld, 'profile')}`}>
        <Button asChild variant="outline">
          <Link href="/my-shift">Manage shift</Link>
        </Button>
      </PageHead>
      <SalesFigures data={data} waiting="Waiting for me" />
      <ReadyToSend rows={data.readyToSendList} />
      <Box title="Waiting for me" count={data.waitingList.length}>
        {data.waitingList.length === 0 ? (
          <EmptyState title="No client is waiting" />
        ) : (
          <Paged rows={data.waitingList} label="Pages of waiting for me">
            {(shown) => (
          <Lines label="Waiting for me">
            {shown.map((o) => (
              <OrderLine key={o.orderId} order={o} text={o.preview} side={<span className="whitespace-nowrap text-ink-2">{niceWhen(o.since)}</span>} />
            ))}
          </Lines>
            )}
          </Paged>
        )}
      </Box>
      <Box
        title="My orders"
        action={
          <Link href="/orders" className="f-link">
            See all
          </Link>
        }
      >
        {data.myOrders.length === 0 ? <EmptyState title="No open orders" /> : <Paged rows={data.myOrders} label="Pages of my orders">{(shown) => <OrdersTable rows={shown} label="My orders" />}</Paged>}
      </Box>
    </>
  );
}

function LeaderView({ data, greeting }: { data: SalesOverview; greeting: string }) {
  const [giving, setGiving] = useState<{ id: string; name: string } | null>(null);
  // The profiles with clients waiting come first.
  const free = [...data.freeProfiles].sort((a, b) => b.waiting - a.waiting);
  return (
    <>
      <PageHead title={greeting} />
      <SalesFigures data={data} waiting="Waiting for Sales" />
      <ReadyToSend rows={data.readyToSendList} />
      <Box title="Members">
        {data.members.length === 0 ? (
          <EmptyState title="No members yet" />
        ) : (
          <Paged rows={data.members} label="Pages of members">
            {(shown) => (
          <div className="f-scroll">
            <table aria-label="Members" className="f-table">
              <thead>
                <tr>
                  {['Member', 'Shift', 'Profiles', 'Waiting', 'Ready to send', 'Open issues'].map((h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <PersonCell person={m} />
                    </td>
                    <td>{m.onShift ?? <span className="text-ink-3">Not on shift</span>}</td>
                    <td>{m.profiles}</td>
                    <td>{m.waiting}</td>
                    <td>{m.readyToSend}</td>
                    <td>{m.openIssues}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            )}
          </Paged>
        )}
      </Box>
      <Box title="Profiles nobody holds" count={free.length}>
        {free.length === 0 ? (
          <EmptyState title="Every profile has someone" />
        ) : (
          <Paged rows={free} label="Pages of free profiles">
            {(shown) => (
            <Lines label="Profiles nobody holds">
              {shown.map((p) => (
                <li key={p.id} className="flex items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <b className="block font-medium [overflow-wrap:anywhere]">{p.name}</b>
                    <small className="f-small">{p.waiting} waiting</small>
                  </span>
                  <Button type="button" variant="outline" size="sm" aria-label={`Give ${p.name} to`} onClick={() => setGiving(p)}>
                    Give to
                  </Button>
                </li>
              ))}
            </Lines>
            )}
          </Paged>
        )}
      </Box>
      {giving && <GiveProfile profile={giving} onClose={() => setGiving(null)} />}
    </>
  );
}

const SalesFigures = ({ data, waiting }: { data: SalesOverview; waiting: string }) => (
  <Figures
    items={[
      { label: 'Open issues', value: data.openIssues, tone: 'R', href: '/issues' },
      { label: waiting, value: data.waitingForMe, tone: 'Y' },
      { label: 'Ready to send', value: data.readyToSend, tone: 'G', href: '/orders?status=readyToSend' },
      { label: 'Meetings today', value: data.meetingsToday, href: '/meetings' },
    ]}
  />
);

function ReadyToSend({ rows }: { rows: OrderRow[] }) {
  return (
    <Box title="Ready to send" count={rows.length}>
      {rows.length === 0 ? (
        <EmptyState title="Nothing to send" />
      ) : (
        <Paged rows={rows} label="Pages of ready to send">
          {(shown) => (
        <Lines label="Ready to send">
          {shown.map((o) => (
            <OrderLine key={o.orderId} order={o} text={o.service} side={<DueCell dueAt={o.dueAt} overdue={o.overdue} />} />
          ))}
        </Lines>
          )}
        </Paged>
      )}
    </Box>
  );
}

const Lines = ({ label, children }: { label: string; children: ReactNode }) => (
  <ul aria-label={label} className="divide-y divide-line">
    {children}
  </ul>
);

/** One order in a short list: the client and the order number, one line of text, and a date on the right. */
function OrderLine({ order, text, side }: { order: OrderRow; text: string; side: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-4 py-2.5">
      <span className="min-w-0">
        <Link href={orderHref(order)} className="f-name">
          {order.client}
        </Link>
        <small className="f-small">{[order.orderNumber ?? (order.bdt ? 'BDT' : 'No order number'), order.phase, order.profile].filter(Boolean).join(' · ')}</small>
        {text && <span className="line-clamp-2 [overflow-wrap:anywhere]">{text}</span>}
      </span>
      <span className="shrink-0 text-right">{side}</span>
    </li>
  );
}
