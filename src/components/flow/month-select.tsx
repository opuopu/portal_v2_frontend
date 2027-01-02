'use client';

import { Select } from '@/components/ui/controls';
import { useKamMonths, type KamMonth } from '@/lib/flow/api';

// Month filter of the Orders page: the KAM months of Settings › KAM sheet, newest first; the current one is the default.

/** "December 2026" of "2026-12". */
export const monthLabel = (month: string): string => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The chosen earlier month, or null when the current one is shown. */
export const earlierMonth = (months: KamMonth[] | undefined, month: string | undefined): KamMonth | null => {
  const m = month ? months?.find((x) => x.month === month) : undefined;
  return m && !m.current ? m : null;
};

export function MonthSelect({ month, onChange }: { month?: string; onChange: (month: string | undefined) => void }) {
  const months = useKamMonths().data ?? [];
  if (months.length === 0) return null;
  const current = months.find((m) => m.current);
  return (
    <div className="mb-4">
    <Select aria-label="Month" className="w-64 max-w-full" value={month ?? current?.month ?? ''} onChange={(e) => onChange(e.target.value === current?.month ? undefined : e.target.value)}>
      {months.map((m) => (
        <option key={m.month} value={m.month}>
          {monthLabel(m.month)}
          {m.current ? ' (current)' : ''}
        </option>
      ))}
    </Select>
    </div>
  );
}
