import { OTHER_TEAM_NOTE } from '@/lib/ops/desk';

/** ADR 0157: another Manager's team on the same order: its header and one line, no checkboxes. */
export function LockedTeamCard({ name, members }: { name: string; members?: string }) {
  return (
    <div role="group" aria-label={name} className="shrink-0 overflow-hidden rounded-[9px] border border-line">
      <div className="flex flex-col gap-1 bg-surface-2 px-3 py-2.5">
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-leaf" />
          <span className="min-w-0 break-words">{name}</span>
        </span>
        <span className="f-small">{OTHER_TEAM_NOTE}</span>
        {members && <span className="f-small break-words">Members: {members}</span>}
      </div>
    </div>
  );
}
