'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Paged } from '@/components/pager';
import { Avatar, Chip } from '@/components/ui/display';
import { RowMenu, type MenuItem } from '@/components/ui/menu';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';
import { errorText, leadersOf, useDesignations, POSITION_LABEL, type OrgMe, type OrgMember, type OrgUnitNode, type Position } from '@/lib/org/org';
import { FilterPills } from '@/components/ui/page';
import { AddMember } from './add-member';
import { SelectField } from './select-field';
import { HEAD_LABEL, useMembershipActions } from './unit-actions';

type TempPassword = { temporaryPassword: string; tempPasswordExpiresAt: string };

export const statusLabel = (m: OrgMember): 'Blocked' | 'Must change password' | 'Active' =>
  m.status === 'BLOCKED' ? 'Blocked' : m.status === 'MUST_CHANGE_PASSWORD' || m.mustChangePassword ? 'Must change password' : 'Active';

const formatLogin = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : 'Never');

/** The one-time password. It is not kept anywhere after the dialog closes. */
export function TempPasswordDialog({ name, employeeId, result, onClose }: { name: string; employeeId?: string; result: TempPassword; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog title="Temporary password" onClose={onClose}>
      <div className="space-y-3">
        <p>Share this temporary password with {name}. It won&apos;t be shown again.{employeeId ? ` They log in with the employee ID ${employeeId}.` : ''}</p>
        <p className="rounded-md border border-line bg-surface px-3 py-2 tabular-nums text-sm break-all" data-testid="temp-password">
          {result.temporaryPassword}
        </p>
        <p className="text-sm text-ink-2">It works until {new Date(result.tempPasswordExpiresAt).toLocaleDateString()}. They must set their own password at first login.</p>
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

/** Add a new person to a team or any other unit (ADR 0099): name, employee ID, optional email and designation, and, where the caller may appoint one, the role. Shows the password once. */
export function AddTeamMember({ team, primary, startOpen, onClose }: { team: OrgUnitNode; /** The main action of the panel: a filled button. */ primary?: boolean; /** Opened from another screen: the form shows at once, without the button. */ startOpen?: boolean; /** Called when the person cancels, or closes the password after adding. */ onClose?: () => void }) {
  const [open, setOpen] = useState(!!startOpen);
  const cancel = () => (setOpen(false), onClose?.());
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [designationId, setDesignationId] = useState('');
  const bdt = team.type === 'DEPARTMENT' && team.departmentKind === 'BDT';
  // Sales and Operation as departments have no leader; their teams and sub-departments do.
  const leaderLabel = team.canAppointHead && (team.type !== 'DEPARTMENT' || bdt) ? (bdt ? 'Leader' : HEAD_LABEL[team.type]) : null;
  const [leads, setLeads] = useState(false);
  const current = leadersOf(team);
  const [result, setResult] = useState<{ name: string; employeeId: string; value: TempPassword } | null>(null);
  const qc = useQueryClient();
  const designations = useDesignations();
  const add = useMutation({
    mutationFn: () =>
      api.request<{ user: { fullName?: string }; temporaryPassword: string; tempPasswordExpiresAt: string }>(`/teams/${team.id}/members`, {
        method: 'POST',
        body: { fullName: fullName.trim(), ...(email.trim() ? { email: email.trim() } : {}), employeeId: employeeId.trim(), ...(designationId ? { designationId } : {}), ...(leads && leaderLabel ? { position: bdt ? 'MANAGER' : 'HEAD' } : {}) },
      }),
    onSuccess: (data) => {
      setResult({ name: data.user?.fullName ?? fullName.trim(), employeeId: employeeId.trim(), value: data });
      setLeads(false);
      setOpen(false);
      setFullName('');
      setEmail('');
      setEmployeeId('');
      setDesignationId('');
      void qc.invalidateQueries({ queryKey: ['org-tree'] });
    },
  });
  const ready = fullName.trim() && employeeId.trim();
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  return (
    <>
      {!startOpen && (
        <Button type="button" variant={primary ? 'default' : 'outline'} size="sm" onClick={() => (add.reset(), setMode('new'), setOpen(true))}>
          Add member
        </Button>
      )}
      {open && (
        <Dialog title={`Add member to ${team.name}`} onClose={cancel}>
          {/* ADR 0077: a Lead adds a new person, or someone already in the portal who is in no team yet. */}
          <FilterPills
            label="Who to add"
            options={[
              { value: 'new', label: 'New person' },
              { value: 'existing', label: 'Already in the portal' },
            ]}
            value={mode}
            onChange={setMode}
            className="mb-3"
          />
          {mode === 'existing' ? (
            <AddMember startOpen onClose={cancel} unitId={team.id} unitName={team.name} headLabel={team.type !== 'DEPARTMENT' ? (leaderLabel ?? undefined) : undefined} />
          ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) add.mutate();
            }}
          >
            <div className="space-y-1.5">
              <label htmlFor="am-name" className="text-sm font-medium">
                Full name
              </label>
              <Input placeholder="Enter a name" id="am-name" value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="off" />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="am-email" className="text-sm font-medium">
                Email (optional)
              </label>
              <Input placeholder="name@company.com" id="am-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
              <p className="text-xs text-ink-3">Without an email the person cannot reset a forgotten password alone; you reset it for them.</p>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="am-eid" className="text-sm font-medium">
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
            {leaderLabel && (
              <label className="flex items-start gap-2 text-sm text-ink">
                <input type="checkbox" className="mt-0.5" checked={leads} onChange={(e) => setLeads(e.target.checked)} />
                <span>
                  Make this person the {leaderLabel.toLowerCase()}
                  {leads && current.length > 0 && !team.severalLeaders && <span className="block text-xs text-ink-3">{current.map((m) => m.name).join(', ')} becomes a member.</span>}
                </span>
              </label>
            )}
            {add.isError && (
              <p role="alert" className="text-sm text-late-text">
                {errorText(add.error)}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" disabled={!ready || add.isPending}>
                {add.isPending ? 'Adding…' : 'Add member'}
              </Button>
              <Button type="button" variant="ghost" onClick={cancel}>
                Cancel
              </Button>
            </div>
          </form>
          )}
        </Dialog>
      )}
      {result && <TempPasswordDialog name={result.name} employeeId={result.employeeId} result={result.value} onClose={() => (setResult(null), onClose?.())} />}
    </>
  );
}

/** Reset password, block or unblock, and permanent delete for one member, as menu items plus their dialogs. */
function useAccountActions(member: OrgMember): { items: MenuItem[]; error: string; node: React.ReactNode } {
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
  const closePurge = useCallback(() => setConfirmPurge(false), []);
  const closeResult = useCallback(() => setResult(null), []);
  const failed = [reset, toggle, purge].find((m) => m.isError);
  const items: MenuItem[] = [
    { label: 'Reset password', onSelect: () => reset.mutate() },
    { label: blocked ? 'Unblock' : 'Block', onSelect: () => toggle.mutate() },
    { label: 'Permanently delete', danger: true, onSelect: () => setConfirmPurge(true) },
  ];
  const node = (
    <>
      {confirmPurge && (
        <Dialog title="Permanently delete" onClose={closePurge}>
          <div className="space-y-3">
            <p>Permanently delete {member.name}? Their history stays as &lsquo;Deleted user&rsquo;. This can&apos;t be undone.</p>
            <div className="flex gap-2">
              <Button type="button" variant="destructive" disabled={purge.isPending} onClick={() => purge.mutate()}>
                Delete permanently
              </Button>
              <Button type="button" variant="ghost" onClick={closePurge}>
                Keep
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {result && <TempPasswordDialog name={member.name} result={result} onClose={closeResult} />}
    </>
  );
  return { items, error: failed ? errorText(failed.error) : '', node };
}

/**
 * One "⋯" per member: the membership actions (make Leader, move, remove), the link to their access page,
 * and the account actions (reset password, block, permanent delete). Each group keeps its own permission check.
 */
function MemberMenu({ unit, member, me, otherTeams, account }: { unit: OrgUnitNode; member: OrgMember; me?: OrgMe; otherTeams: OrgUnitNode[]; account: boolean }) {
  const router = useRouter();
  const ship = useMembershipActions(unit, member, otherTeams, me?.systemRole === 'SUPER_ADMIN');
  const acct = useAccountActions(member);
  const safe = ship.items.filter((i) => !i.danger);
  const danger = ship.items.filter((i) => i.danger);
  const acctItems = account ? acct.items : [];
  const items: MenuItem[] = [
    ...safe,
    ...(me && (me.canBlock || me.canGrantTools) && member.employeeId ? [{ label: 'Manage access', onSelect: () => router.push(`/users?q=${encodeURIComponent(member.employeeId ?? '')}`) }] : []),
    ...acctItems.filter((i) => !i.danger),
    ...danger,
    ...acctItems.filter((i) => i.danger),
  ];
  const error = ship.error || (account ? acct.error : '');
  if (items.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-2">
      {error && (
        <span role="alert" className="text-sm text-late-text">
          {error}
        </span>
      )}
      <RowMenu items={items} label={`Actions for ${member.name}`} />
      {ship.node}
      {account && acct.node}
    </span>
  );
}

const ORDER: Record<Position, number> = { HEAD: 0, MANAGER: 0, DEPUTY: 1, MEMBER: 2 };

/**
 * The members of one unit: name, designation, role and, where the server sends it, account status and last login.
 * `account` is true where the caller leads or manages the team; only then do the account actions show, and only for members the server marks canManage.
 */
export function MembersTable({
  unit,
  me,
  otherTeams = [],
  account = false,
  offToday,
  focusMember,
  canAdd,
}: {
  unit: OrgUnitNode;
  me?: OrgMe;
  otherTeams?: OrgUnitNode[];
  account?: boolean;
  /** User ids marked Off today, when the caller may see them. */
  offToday?: Set<string>;
  /** A person picked in the search: their row is tinted. */
  focusMember?: string | null;
  canAdd?: boolean;
}) {
  const members = [...unit.members].sort((a, b) => ORDER[a.position] - ORDER[b.position] || a.name.localeCompare(b.name));
  const showStatus = account && members.some((m) => m.status !== undefined);
  const showToday = showStatus || !!offToday;
  if (members.length === 0) {
    return <p className="rounded-lg bg-surface px-4 py-6 text-center text-sm text-ink-2">No one here yet.{canAdd ? ' Use Add member to start.' : ''}</p>;
  }
  return (
    <Paged rows={members} size={20} label="Pages of members">
      {(shown) => (
    <div className="rounded-lg border border-line max-sm:overflow-x-auto">
      <Table>
        <thead>
          <tr>
            <Th className="rounded-tl-lg">Name</Th>
            <Th className="hidden lg:table-cell">Designation</Th>
            <Th>Role</Th>
            {showToday && <Th>{showStatus ? 'Status' : 'Today'}</Th>}
            {showStatus && <Th className="hidden lg:table-cell">Last login</Th>}
            <Th className="w-12 rounded-tr-lg">
              <span className="sr-only">Actions</span>
            </Th>
          </tr>
        </thead>
        <tbody>
          {shown.map((m) => {
            const label = statusLabel(m);
            const off = offToday?.has(m.userId) === true;
            const role = m.position === 'HEAD' ? HEAD_LABEL[unit.type] : POSITION_LABEL[m.position];
            return (
              <Tr key={m.membershipId} className={cn(focusMember === m.membershipId && 'bg-brand-soft hover:bg-brand-soft')}>
                <Td className="py-2">
                  <span className="flex items-center gap-2.5 max-sm:min-w-[190px]">
                    <Avatar name={m.name} size="md" />
                    <span className="min-w-0">
                      <span className="block text-ink">
                        {m.name}
                        {m.employeeId && <span className="tabular-nums text-xs text-ink-3"> {m.employeeId}</span>}
                      </span>
                      {(m.designation || showStatus) && (
                        <span className="block text-xs text-ink-3 lg:hidden">
                          {[m.designation, showStatus ? `Last login: ${formatLogin(m.lastLoginAt)}` : null].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </span>
                  </span>
                </Td>
                <Td className="hidden text-ink-2 lg:table-cell">{m.designation ?? ''}</Td>
                <Td>{m.position === 'MEMBER' ? <span className="text-sm text-ink-2">{role}</span> : <Chip className={m.position === 'HEAD' || m.position === 'MANAGER' ? 'bg-brand-soft text-brand' : undefined}>{role}</Chip>}</Td>
                {showToday && (
                  <Td>
                    {showStatus && label !== 'Active' ? (
                      <Chip tone={label === 'Blocked' ? 'danger' : 'warn'}>{label}</Chip>
                    ) : off || showStatus ? (
                      <span className="inline-flex items-center gap-1.5 text-sm text-ink-2">
                        <span aria-hidden className={cn('h-2 w-2 rounded-full', off ? 'bg-chip-warn-ink' : 'bg-brand')} />
                        {off ? 'Off today' : 'Active'}
                      </span>
                    ) : null}
                  </Td>
                )}
                {showStatus && <Td className="hidden text-sm text-ink-2 lg:table-cell">{formatLogin(m.lastLoginAt)}</Td>}
                <Td className="text-right">
                  <MemberMenu unit={unit} member={m} me={me} otherTeams={otherTeams} account={account && m.canManage === true} />
                </Td>
              </Tr>
            );
          })}
        </tbody>
      </Table>
    </div>
      )}
    </Paged>
  );
}
