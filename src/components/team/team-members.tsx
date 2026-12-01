'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Avatar, Chip } from '@/components/ui/display';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { errorText, useDesignations, type OrgMember, type OrgUnitNode } from '@/lib/org/org';
import { SelectField } from './select-field';

type TempPassword = { temporaryPassword: string; tempPasswordExpiresAt: string };

export const statusLabel = (m: OrgMember): 'Blocked' | 'Must change password' | 'Active' =>
  m.status === 'BLOCKED' ? 'Blocked' : m.status === 'MUST_CHANGE_PASSWORD' || m.mustChangePassword ? 'Must change password' : 'Active';

const formatLogin = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : 'Never');

/** The one-time password. It is not kept anywhere after the dialog closes. */
export function TempPasswordDialog({ name, result, onClose }: { name: string; result: TempPassword; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title="Temporary password" onClose={onClose}>
      <div className="space-y-3">
        <p>Share this temporary password with {name}. It won&apos;t be shown again.</p>
        <p className="rounded-md border border-line bg-surface px-3 py-2 tabular-nums text-sm break-all" data-testid="temp-password">
          {result.temporaryPassword}
        </p>
        <p className="text-[13px] text-ink-2">It works until {new Date(result.tempPasswordExpiresAt).toLocaleDateString()}. They must set their own password at first login.</p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(result.temporaryPassword);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Add a new person to a team: name, email, employee ID, optional designation. Shows the password once. */
export function AddTeamMember({ team }: { team: OrgUnitNode }) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [designationId, setDesignationId] = useState('');
  const [result, setResult] = useState<{ name: string; value: TempPassword } | null>(null);
  const qc = useQueryClient();
  const designations = useDesignations();
  const add = useMutation({
    mutationFn: () =>
      api.request<{ user: { fullName?: string }; temporaryPassword: string; tempPasswordExpiresAt: string }>(`/teams/${team.id}/members`, {
        method: 'POST',
        body: { fullName: fullName.trim(), email: email.trim(), employeeId: employeeId.trim(), ...(designationId ? { designationId } : {}) },
      }),
    onSuccess: (data) => {
      setResult({ name: data.user?.fullName ?? fullName.trim(), value: data });
      setOpen(false);
      setFullName('');
      setEmail('');
      setEmployeeId('');
      setDesignationId('');
      void qc.invalidateQueries({ queryKey: ['org-tree'] });
    },
  });
  const ready = fullName.trim() && email.trim() && employeeId.trim();
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => (add.reset(), setOpen(true))}>
        Add member
      </Button>
      {open && (
        <Dialog title={`Add member to ${team.name}`} onClose={() => setOpen(false)}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) add.mutate();
            }}
          >
            <div className="space-y-1.5">
              <label htmlFor="am-name" className="text-[13px] font-medium">
                Full name
              </label>
              <Input placeholder="Enter a name" id="am-name" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="am-email" className="text-[13px] font-medium">
                Email
              </label>
              <Input placeholder="name@company.com" id="am-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="am-eid" className="text-[13px] font-medium">
                Employee ID
              </label>
              <Input placeholder="e.g. EMP-1024" id="am-eid" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} autoComplete="off" />
            </div>
            <SelectField
              id="am-designation"
              label="Designation (optional)"
              value={designationId}
              onChange={(e) => setDesignationId(e.target.value)}
              placeholder="None"
              options={(designations.data ?? []).map((d) => ({ value: d.id, label: d.name }))}
            />
            {add.isError && (
              <p role="alert" className="text-[13px] text-late-text">
                {errorText(add.error)}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={!ready || add.isPending}>
                {add.isPending ? 'Adding…' : 'Add member'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {result && <TempPasswordDialog name={result.name} result={result.value} onClose={() => setResult(null)} />}
    </>
  );
}

/** Reset password, block or unblock, and permanent delete for one member. */
function MemberRowActions({ member }: { member: OrgMember }) {
  const qc = useQueryClient();
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [result, setResult] = useState<TempPassword | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['org-tree'] });
  const blocked = member.status === 'BLOCKED';
  const reset = useMutation({
    mutationFn: () => api.request<TempPassword>(`/users/${member.userId}/reset-password`, { method: 'POST' }),
    onSuccess: (data) => (setResult(data), refresh()),
  });
  const toggle = useMutation({
    mutationFn: () => api.request(`/users/${member.userId}/${blocked ? 'unblock' : 'block'}`, { method: 'POST' }),
    onSuccess: refresh,
  });
  const purge = useMutation({
    mutationFn: () => api.request(`/users/${member.userId}/purge`, { method: 'POST' }),
    onSuccess: () => (setConfirmPurge(false), refresh()),
  });
  const error = [reset, toggle, purge].find((m) => m.isError);
  const items: MenuItem[] = [
    { label: 'Reset password', onSelect: () => reset.mutate() },
    { label: blocked ? 'Unblock' : 'Block', onSelect: () => toggle.mutate() },
    { label: 'Permanently delete', danger: true, onSelect: () => setConfirmPurge(true) },
  ];
  return (
    <span className="inline-flex items-center gap-2">
      {error && (
        <span role="alert" className="text-[13px] text-late-text">
          {errorText(error.error)}
        </span>
      )}
      <RowMenu items={items} label={`Actions for ${member.name}`} />
      {confirmPurge && (
        <Dialog title="Permanently delete" onClose={() => setConfirmPurge(false)}>
          <div className="space-y-3">
            <p>Permanently delete {member.name}? Their history stays as &lsquo;Deleted user&rsquo;. This can&apos;t be undone.</p>
            <div className="flex gap-2">
              <Button type="button" variant="destructive" disabled={purge.isPending} onClick={() => purge.mutate()}>
                Delete permanently
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirmPurge(false)}>
                Keep
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {result && <TempPasswordDialog name={member.name} result={result} onClose={() => setResult(null)} />}
    </span>
  );
}

/** The members list of one team. Row actions show only where the server says canManage for that member. */
export function MembersList({ team }: { team: OrgUnitNode }) {
  return (
    <div className="overflow-auto rounded-xl border border-line bg-paper">
      <Table>
        <thead>
          <tr>
            <Th>Name</Th>
            <Th>Status</Th>
            <Th>Last login</Th>
            <Th className="w-24">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {team.members.length === 0 && (
            <Tr>
              <Td colSpan={4} className="text-ink-2">
                No members yet.
              </Td>
            </Tr>
          )}
          {team.members.map((m) => {
            const label = statusLabel(m);
            const isLead = m.position !== 'MEMBER';
            return (
              <Tr key={m.membershipId}>
                <Td>
                  <span className="flex items-center gap-2">
                    <Avatar name={m.name} size="sm" />
                    <span>
                      {m.name}
                      {m.employeeId && <span className="tabular-nums text-xs text-ink-3"> {m.employeeId}</span>}
                      {isLead && <span className="text-[13px] text-ink-2"> · Lead</span>}
                    </span>
                  </span>
                </Td>
                <Td>
                  <Chip tone={label === 'Active' ? 'done' : label === 'Blocked' ? 'danger' : 'warn'}>{label}</Chip>
                </Td>
                <Td className="text-[13px] text-ink-2">{formatLogin(m.lastLoginAt)}</Td>
                <Td className="text-right">{m.canManage === true && <MemberRowActions member={m} />}</Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
    </div>
  );
}
