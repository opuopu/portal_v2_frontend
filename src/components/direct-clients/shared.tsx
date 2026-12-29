'use client';

import type { ReactNode } from 'react';
import { PageLoading } from '@/components/flow/admin/states';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Dialog } from '@/components/ui/dialog';
import { Chip, type ChipTone } from '@/components/ui/display';
import { ErrorState } from '@/components/ui/feedback';
import { useDcMe, type DcMe, type PageMeta } from '@/lib/direct-clients/admin-api';
import type { DcBadge, WaTemplate } from '@/lib/direct-clients/types';

const BADGE: Record<DcBadge, { label: string; tone: ChipTone }> = {
  ARCHIVED: { label: 'Archived', tone: 'neutral' },
  OPTED_OUT: { label: 'Opted out', tone: 'danger' },
  NOT_REACHABLE: { label: 'Not reachable', tone: 'danger' },
  UNASSIGNED: { label: 'Unassigned', tone: 'warn' },
  NEEDS_OPS_MANAGER: { label: 'Needs an Ops Manager', tone: 'warn' },
  NEEDS_TEAM: { label: 'Needs a team', tone: 'warn' },
  WINDOW_CLOSED: { label: '24 h window closed', tone: 'neutral' },
  ACTIVE: { label: 'Active', tone: 'done' },
};

export function StatusBadge({ badge }: { badge: DcBadge }) {
  return <Chip tone={BADGE[badge].tone}>{BADGE[badge].label}</Chip>;
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong. Try again.');

/** Loads /direct-clients/me and draws the page only for people who may open it. */
export function DcGate({ allow, children }: { allow: (me: DcMe) => boolean; children: (me: DcMe) => ReactNode }) {
  const me = useDcMe();
  if (me.data) {
    return allow(me.data) ? <>{children(me.data)}</> : <p className="rounded-xl bg-paper px-4 py-6 text-center text-sm text-ink-2 shadow-card">You do not have access to this page. Ask the Super Admin.</p>;
  }
  if (me.isError) return <ErrorState text="Could not load this page." onRetry={() => void me.refetch()} />;
  return <PageLoading />;
}

export function ConfirmDialog({ title, text, confirm, danger = false, busy = false, onConfirm, onClose }: { title: string; text: string; confirm: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="text-sm text-ink-2">{text}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" variant={danger ? 'destructive' : 'default'} disabled={busy} onClick={onConfirm}>
          {confirm}
        </Button>
      </div>
    </Dialog>
  );
}

/** The foot of a table: what is shown, rows per page, Previous and Next. */
export function TablePager({ meta, limit, onPage, onLimit }: { meta: PageMeta; limit: number; onPage: (page: number) => void; onLimit: (limit: number) => void }) {
  const from = meta.total ? (meta.page - 1) * meta.limit + 1 : 0;
  const to = Math.min(meta.total, meta.page * meta.limit);
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-ink-2">
      <span>
        Showing {from}–{to} of {meta.total}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          Rows
          <Select aria-label="Rows" value={limit} onChange={(e) => onLimit(Number(e.target.value))}>
            {[25, 50, 100].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
        </label>
        <Button type="button" variant="outline" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)}>
          Previous
        </Button>
        <Button type="button" variant="outline" disabled={meta.page >= meta.totalPage} onClick={() => onPage(meta.page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  );
}

export function Field({ label, required, optional, help, error, htmlFor, children }: { label: string; required?: boolean; optional?: boolean; help?: ReactNode; error?: ReactNode; htmlFor: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-ink">
        {label}
        {required && (
          <span aria-hidden className="text-chip-danger-ink">
            {' '}
            *
          </span>
        )}
        {optional && <span className="font-normal text-ink-2"> (optional)</span>}
      </label>
      {children}
      {error && (
        <p role="alert" className="text-xs text-chip-danger-ink">
          {error}
        </p>
      )}
      {help && <p className="text-xs text-ink-2">{help}</p>}
    </div>
  );
}

const isNameVar = (v: string, i: number): boolean => v === '1' || (/name|client/i.test(v) && !/project/i.test(v)) || (i === 0 && v === '');
/** The template values the form already knows: the client's name and the project name. */
export function knownVariable(v: string, i: number, name: string, project: string): string | null {
  if (/project/i.test(v)) return project;
  return isNameVar(v, i) ? name : null;
}

/** The message with its placeholders ({{name}} or {{1}}) filled; an empty value stays as [name]. */
export function fillTemplate(t: WaTemplate, values: Record<string, string>): string {
  return t.body.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, key: string) => {
    const v = t.variables.includes(key) ? key : (t.variables[Number(key) - 1] ?? key);
    return values[v]?.trim() || `[${v}]`;
  });
}
