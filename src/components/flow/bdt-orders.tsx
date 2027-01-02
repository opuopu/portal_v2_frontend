'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DateRangeFilter } from '@/components/work/project-date-filters';
import { Select } from '@/components/ui/controls';
import { Input } from '@/components/ui/input';
import { useBdtProfiles, type BdtFilter } from '@/lib/flow/api';
import type { OrderRow } from '@/lib/flow/types';
import { niceDay } from '@/lib/when';
import { orderHref, PersonCell, StatusChip } from './parts';
import { assigneesOf } from '@/lib/assignees';

/** ADR 0104: BDT orders are searched by Order ID or name, and narrowed by profile and day: BDT's Orders and the Super Admin's BDT log. */
export function BdtFilters({ query, onChange }: { query: BdtFilter; onChange: (patch: BdtFilter) => void }) {
  const profiles = useBdtProfiles();
  const current = query.q ?? '';
  const [text, setText] = useState(current);
  useEffect(() => {
    const next = text.trim();
    if (next === current) return;
    const t = setTimeout(() => onChange({ q: next || undefined }), 300);
    return () => clearTimeout(t);
  }, [text, current, onChange]);
  const on = !!(query.q || query.profileId || query.from || query.to);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3">
      {/* First in the row, so its calendar has room to open to the right. */}
      <DateRangeFilter from={query.from ?? ''} to={query.to ?? ''} onChange={(from, to) => onChange({ from: from || undefined, to: to || undefined })} />
      <Input type="search" aria-label="Search by Order ID or name" placeholder="Search Order ID or name" maxLength={100} className="w-72 max-w-full" value={text} onChange={(e) => setText(e.target.value)} />
      <Select aria-label="Filter by profile" className="w-56 max-w-full" value={query.profileId ?? ''} onChange={(e) => onChange({ profileId: e.target.value || undefined })}>
        <option value="">All profiles</option>
        {(profiles.data ?? []).map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </Select>
      {on && (
        <button
          type="button"
          className="f-link text-sm"
          onClick={() => {
            setText('');
            onChange({ q: undefined, profileId: undefined, from: undefined, to: undefined });
          }}
        >
          Clear filters
        </button>
      )}
    </div>
  );
}

/** The orders of BDT, one a row. An order is WIP until it is delivered. */
export function BdtOrdersTable({ rows, onEdit }: { rows: OrderRow[]; onEdit: (o: OrderRow) => void }) {
  const router = useRouter();
  return (
    <div className="f-scroll">
      <table aria-label="Orders" className="f-table f-orders">
        <thead>
          <tr>
            {['Client', 'Profile', 'Order date', 'Added by', 'Status'].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
            <th scope="col">
              <span className="sr-only">Edit</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr
              key={o.orderId}
              className="go"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest('a, button') || window.getSelection()?.toString()) return;
                router.push(orderHref(o));
              }}
            >
              <td>
                <Link href={orderHref(o)} className="f-name">
                  {o.client}
                </Link>
                <small className="f-small">{o.orderNumber ?? 'No Order ID yet'}</small>
              </td>
              <td>{o.profile}</td>
              <td>{o.orderDate ? niceDay(o.orderDate) : 'No date'}</td>
              <td>
                <PersonCell person={assigneesOf(o)[0] ?? null} more={assigneesOf(o).length - 1} />
              </td>
              <td>{o.status === 'delivered' ? <StatusChip status={o.status} /> : <span className="f-chip Y">WIP</span>}</td>
              <td className="text-right">
                <button
                  type="button"
                  aria-label={`Edit order of ${o.client}`}
                  title="Edit order"
                  onClick={() => onEdit(o)}
                  className="inline-grid h-9 w-9 place-items-center rounded-md text-ink-2 hover:bg-subtle hover:text-ink focus-visible:outline-[3px] focus-visible:outline-amber"
                >
                  <Pencil aria-hidden className="h-[17px] w-[17px]" strokeWidth={1.8} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
