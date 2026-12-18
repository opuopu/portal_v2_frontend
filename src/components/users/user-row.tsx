'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Avatar } from '@/components/ui/display';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { Td, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import { errorText, type OrgMe } from '@/lib/org/org';
import { TempPasswordDialog } from '@/components/team/team-members';
import { ToolPermissions } from './tool-permissions';

export type UserView = 'ACTIVE' | 'BLOCKED' | 'DELETED';
/** Exactly what the API returns: no email, phone or photo. */
export type ListedUser = {
  id: string;
  name: string;
  employeeId: string;
  designation: string | null;
  teamName: string | null;
  departmentName: string | null;
};

type Action = 'block' | 'unblock' | 'delete' | 'restore';

const COPY: Record<Action, { label: string; confirm: (n: string) => string; done: string }> = {
  block: { label: 'Block', confirm: (n) => `Block ${n}? They are logged out now and cannot log in until unblocked.`, done: 'Blocked' },
  unblock: { label: 'Unblock', confirm: (n) => `Unblock ${n}? They can log in again.`, done: 'Unblocked' },
  delete: { label: 'Delete', confirm: (n) => `Delete ${n}? Their name stays in history. A Super Admin can restore them for 90 days.`, done: 'Deleted' },
  restore: { label: 'Restore', confirm: (n) => `Restore ${n}? They can log in again.`, done: 'Restored' },
};

/** Which actions the caller sees for a person in this view. Hidden, never greyed. */
export const actionsFor = (view: UserView, me: OrgMe): Action[] => {
  if (view === 'DELETED') return me.canRestore ? ['restore'] : [];
  if (!me.canBlock) return [];
  return view === 'BLOCKED' ? ['unblock', 'delete'] : ['block', 'delete'];
};

export function UserRow({ user, view, me }: { user: ListedUser; view: UserView; me: OrgMe }) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<Action | null>(null);
  const [showTools, setShowTools] = useState(false);
  const [temp, setTemp] = useState<{ temporaryPassword: string; tempPasswordExpiresAt: string } | null>(null);
  const actions = actionsFor(view, me);

  const items: MenuItem[] = [
    ...(me.canBlock && view !== 'DELETED' ? [{ label: 'Reset password', onSelect: () => reset.mutate() }] : []),
    ...(me.canGrantTools && view === 'ACTIVE' ? [{ label: 'Tool permissions', onSelect: () => setShowTools((s) => !s) }] : []),
    ...actions.map((a) => ({
      label: COPY[a].label,
      danger: a === 'block' || a === 'delete',
      onSelect: () => {
        run.reset();
        setPending(a);
      },
    })),
  ];

  const reset = useMutation({
    mutationFn: () => api.request<{ temporaryPassword: string; tempPasswordExpiresAt: string }>(`/users/${user.id}/reset-password`, { method: 'POST' }),
    onSuccess: setTemp,
  });

  const run = useMutation({
    mutationFn: (a: Action) =>
      a === 'delete'
        ? api.request(`/users/${user.id}`, { method: 'DELETE' })
        : api.request(`/users/${user.id}/${a}`, { method: 'POST' }),
    onSuccess: async () => {
      setPending(null);
      await queryClient.invalidateQueries({ queryKey: ['users'] });
    },
  });

  return (
    <>
      <Tr>
        <Td data-full>
          <span className="flex items-center gap-3 md:py-2 max-md:pr-10">
            <Avatar name={user.name} />
            <span className="font-semibold">{user.name}</span>
          </span>
        </Td>
        <Td data-label="ID" className="tabular-nums text-ink-2">{user.employeeId}</Td>
        <Td className="text-sm text-ink-2">{[user.designation, user.teamName, user.departmentName].filter(Boolean).join(', ') || 'No team yet'}</Td>
        <Td data-end className="w-12 text-right">{!pending && items.length > 0 && <RowMenu items={items} label={`Actions for ${user.name}`} />}</Td>
      </Tr>
      {temp && <TempPasswordDialog name={user.name} employeeId={user.employeeId} result={temp} onClose={() => setTemp(null)} />}
      {(pending || run.isError || reset.isError || showTools) && (
        <tr className="border-b border-line bg-surface">
          <td colSpan={4} className="space-y-3 px-3 py-3">
      {pending && (
        <div role="group" aria-label={`Confirm ${COPY[pending].label}`} className="space-y-2 rounded-lg bg-paper shadow-card p-3">
          <p className="text-sm">{COPY[pending].confirm(user.name)}</p>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={pending === 'block' || pending === 'delete' ? 'destructive' : 'outline'}
              disabled={run.isPending}
              onClick={() => run.mutate(pending)}
            >
              {run.isPending ? 'Working…' : `Yes, ${COPY[pending].label.toLowerCase()}`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {(run.isError || reset.isError) && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(run.error ?? reset.error)}
        </p>
      )}
      {showTools && me.canGrantTools && <ToolPermissions userId={user.id} name={user.name} />}
          </td>
        </tr>
      )}
    </>
  );
}
