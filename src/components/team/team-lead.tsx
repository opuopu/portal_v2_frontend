'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/auth/session';
import { errorText, leadersOf, refreshPeople, type OrgUnitNode } from '@/lib/org/org';

type Candidate = { id: string; employeeId: string; fullName: string; /** Already an Operations Manager. */ isManager?: boolean; /** The team this person leads now. */ leadsTeam?: string };

/** The signed-in person's id; undefined where there is no session around the component. */
function useViewerId(): string | undefined {
  try {
    return useSession().user?.id;
  } catch {
    return undefined;
  }
}

/** What ChangeLead needs to know about this team: its Lead now, and whether the viewer may take the lead or already leads. */
export function useLeadProps(unit: OrgUnitNode | undefined): { currentLead?: string; currentLeadIsManager: boolean; canTakeLead: boolean; iLead: boolean } {
  const me = useViewerId();
  const leads = unit ? leadersOf(unit) : [];
  return {
    currentLead: leads.map((l) => l.name).join(', ') || undefined,
    currentLeadIsManager: leads.some((l) => l.alsoManager === true),
    canTakeLead: unit?.canTakeLead === true,
    iLead: !!me && leads.some((l) => l.userId === me),
  };
}

/** Search by name or employee ID, then pick one person. */
function LeadPicker({ id, picked, onPick, teamId, label = 'Team Lead (name or employee ID)' }: { label?: string; id: string; picked: Candidate | null; onPick: (c: Candidate | null) => void; /** Picking this team's Lead: its own members are offered too. */ teamId?: string }) {
  const [q, setQ] = useState('');
  const search = q.trim();
  const candidates = useQuery({
    queryKey: ['candidates', search, teamId ?? null],
    queryFn: () => api.request<Candidate[]>(`/memberships/candidates?q=${encodeURIComponent(search)}${teamId ? `&teamId=${encodeURIComponent(teamId)}` : ''}`),
    enabled: search.length >= 2 && !picked,
  });
  if (picked) {
    return (
      <p className="text-sm">
        {picked.fullName} <span className="tabular-nums text-xs text-muted-foreground">{picked.employeeId}</span>{' '}
        <button type="button" className="text-sm underline" onClick={() => onPick(null)}>
          Change
        </button>
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input placeholder="Search by name or ID" id={id} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
      {search.length > 0 && search.length < 2 && <p className="text-xs text-ink-3">Type at least 2 characters.</p>}
      {search.length >= 2 && candidates.isFetching && !candidates.data && <p className="text-xs text-ink-3">Searching…</p>}
      {candidates.isError && (
        <p role="alert" className="text-xs text-late-text">
          {errorText(candidates.error)}
        </p>
      )}
      {search.length >= 2 && candidates.data?.length === 0 && <p className="text-xs text-ink-3">No one found. A person in another team must leave it first.</p>}
      <ul>
        {(candidates.data ?? []).map((c) => (
          <li key={c.id}>
            <button type="button" className="flex min-h-10 w-full items-center justify-between rounded-md px-2 text-left text-sm hover:bg-surface-2" onClick={() => onPick(c)}>
              <span className="flex flex-wrap items-center gap-2">
                {c.fullName}
                {c.isManager && <Chip className="bg-brand-soft text-brand">Operations Manager</Chip>}
                {c.leadsTeam && <Chip>Lead of {c.leadsTeam}</Chip>}
              </span>
              <span className="tabular-nums text-xs text-muted-foreground">{c.employeeId}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Create a team under a parent with its Lead in one step. `leadOptional` (Super Admin, ADR 0099): the leader can come later. */
export function CreateTeam({ parentId, parentName, startOpen, onClose, leadOptional = false, noLeadPicker = false }: { leadOptional?: boolean; /** ADR 0112: a Manager makes the team empty and adds its Leader with Add member. */ noLeadPicker?: boolean; parentId: string; parentName: string; startOpen?: boolean; onClose?: () => void }) {
  const [open, setOpenState] = useState(!!startOpen);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    if (!v) onClose?.();
  };
  const [name, setName] = useState('');
  const [lead, setLead] = useState<Candidate | null>(null);
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      lead
        ? api.request('/org-units/teams', { method: 'POST', body: { name: name.trim(), parentId, leadUserId: lead.id } })
        : api.request('/org-units', { method: 'POST', body: { type: 'TEAM', name: name.trim(), parentId } }),
    onSuccess: () => {
      void refreshPeople(qc);
      setOpen(false);
      setName('');
      setLead(null);
    },
  });
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        Create team
      </Button>
    );
  }
  return (
    <form
      className="space-y-3 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && (lead || leadOptional)) create.mutate();
      }}
    >
      <p className="text-sm font-medium">Create team in {parentName}</p>
      <div className="space-y-1.5">
        <label htmlFor={`team-name-${parentId}`} className="text-sm font-medium">
          Team name
        </label>
        <Input placeholder="Enter a name" id={`team-name-${parentId}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
      </div>
      {noLeadPicker ? (
        <p className="text-xs text-ink-3">Add the Leader afterwards with Add member.</p>
      ) : (
        <LeadPicker id={`team-lead-${parentId}`} picked={lead} onPick={setLead} label={leadOptional ? 'Leader (optional, name or employee ID)' : undefined} />
      )}
      {create.isError && (
        <p role="alert" className="text-sm text-late-text">
          {errorText(create.error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!name.trim() || (!lead && !leadOptional) || create.isPending}>
          {create.isPending ? 'Creating…' : 'Create team'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** ADR 0116: the person is a plain Member of one Operation team, so the server may move them up. */
export const canMoveUp = (e: unknown): boolean => e instanceof ApiError && e.code === 'MOVE_FROM_TEAM';

const PHONE_FULL = 'max-[599px]:h-11 max-[599px]:w-full';

/** Change a team's Lead. Shown only where the tree says canChangeLead. A single-Lead team and a service line confirm what changes first. */
export function ChangeLead({ teamId, teamName, startOpen, onClose, hasLead = true, several = false, who = 'Lead', canTakeLead = false, iLead = false, currentLead, currentLeadIsManager = false }: { /** The Lead now is also an Operations Manager, so they leave the team. */ currentLeadIsManager?: boolean; /** The viewer may make themself the Lead. */ canTakeLead?: boolean; /** The viewer is this team's Lead. */ iLead?: boolean; /** The Lead's name now. */ currentLead?: string; /** What the person becomes; a service line has Operations Managers. */ who?: string; /** ADR 0099: a Sales team; the new leader joins the others. */ several?: boolean; teamId: string; teamName: string; startOpen?: boolean; onClose?: () => void; /** False: the team has no Lead yet, so the form adds one. */ hasLead?: boolean }) {
  const [open, setOpenState] = useState(!!startOpen);
  const [lead, setLead] = useState<Candidate | null>(null);
  const [taking, setTaking] = useState(false);
  const viewerId = useViewerId();
  const qc = useQueryClient();
  const change = useMutation({
    mutationFn: (moveFromTeam: boolean = false) =>
      api.request(`/org-units/${teamId}/lead`, { method: 'PATCH', body: { userId: taking ? viewerId! : lead!.id, ...(moveFromTeam ? { moveFromTeam: true } : {}) } }),
    onSuccess: () => {
      void refreshPeople(qc);
      setOpen(false);
    },
    // Someone else changed it, or the rights changed: show the team as it is now.
    onError: (e) => {
      if (e instanceof ApiError && (e.status === 403 || e.status === 409) && !canMoveUp(e)) void refreshPeople(qc);
    },
  });
  const back = () => {
    change.reset();
    setLead(null);
    setTaking(false);
  };
  function setOpen(v: boolean) {
    setOpenState(v);
    if (!v) {
      back();
      onClose?.();
    }
  }
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {hasLead ? 'Change Team Lead' : 'Add Team Lead'}
      </Button>
    );
  }
  // A Sales team keeps the one-step form.
  const line = who === 'Operations Manager';
  const singleLead = !several && who === 'Lead';
  const confirms = singleLead || line;
  const confirming = confirms && (taking || !!lead);
  const mayTake = singleLead && canTakeLead && !!viewerId;
  const status = change.error instanceof ApiError && !canMoveUp(change.error) ? change.error.status : 0;
  const stale = singleLead && confirming && (status === 403 || status === 409);
  // A Manager never becomes a plain member of the team they led.
  const oldLead = currentLeadIsManager ? (
    <p>
      <b>{currentLead} leaves this team</b> and stays Operations Manager.
    </p>
  ) : (
    <p>
      <b>{currentLead} becomes a member</b> of this team.
    </p>
  );
  return (
    <form
      className="space-y-3 rounded-md border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!confirms && lead) change.mutate(false);
      }}
    >
      <p className="text-sm font-medium">
        {taking ? `Take the lead of ${teamName}?` : several ? `Add another ${who === 'Lead' ? 'leader' : who} to ${teamName}. The others stay.` : hasLead ? `New ${who} for ${teamName}` : `Add ${who === 'Lead' ? 'a Lead' : `an ${who}`} to ${teamName}`}
      </p>
      {confirming ? (
        !stale && (
          <div className="space-y-1.5 rounded-md border border-line bg-page p-3 text-sm">
            {line ? (
              <>
                <p>
                  <b>
                    {lead!.fullName} becomes an Operations Manager of {teamName}.
                  </b>
                  {several && ' The other Managers stay.'}
                </p>
                {lead!.leadsTeam && (
                  <p>
                    {lead!.fullName} stays Lead of {lead!.leadsTeam}.
                  </p>
                )}
              </>
            ) : taking ? (
              <>
                <p>
                  <b>You become the Lead.</b> You stay Operations Manager of your line.
                </p>
                {currentLead ? (
                  <>
                    {oldLead}
                    <ul className="list-disc pl-5 text-ink-2">
                      <li>Their open Lead tasks, QC and &quot;not assigned&quot; notices come to you.</li>
                      <li>You join this team&apos;s client chats as Team leader.</li>
                    </ul>
                  </>
                ) : (
                  <p className="text-ink-2">This team has no Lead now.</p>
                )}
              </>
            ) : (
              <>
                <p>
                  <b>{lead!.fullName} becomes the Lead.</b>
                  {lead!.isManager && ' They stay Operations Manager.'}
                </p>
                {iLead ? (
                  <p>
                    <b>You leave this team</b> and stay Operations Manager. Your open Lead tasks of this team move to {lead!.fullName}.
                  </p>
                ) : (
                  currentLead && (
                    <>
                      {oldLead}
                      <p>Their open Lead tasks and client chats move to {lead!.fullName}.</p>
                    </>
                  )
                )}
              </>
            )}
          </div>
        )
      ) : (
        <>
          {mayTake && (
            <>
              <p className="text-sm">
                {currentLead ? (
                  <>
                    Lead now: <b>{currentLead}</b>
                  </>
                ) : (
                  'This team has no Lead now.'
                )}
              </p>
              <Button type="button" className={PHONE_FULL} onClick={() => setTaking(true)}>
                Take the lead
              </Button>
              <div className="flex items-center gap-2 text-xs text-ink-3 before:flex-1 before:border-t before:border-line after:flex-1 after:border-t after:border-line">or choose a team member</div>
            </>
          )}
          {singleLead && iLead && <p className="text-sm">You lead this team.</p>}
          <LeadPicker
            id={`lead-${teamId}`}
            label={who !== 'Lead' ? who : singleLead && iLead ? 'Give the lead to a team member' : undefined}
            picked={lead}
            onPick={(c) => {
              change.reset();
              setLead(c);
            }}
            teamId={teamId}
          />
        </>
      )}
      {change.isError && (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-late-text">
            {stale
              ? status === 409
                ? 'The Lead of this team changed a moment ago. Close and open it again to see who leads it now.'
                : "You can no longer change this team's Lead. It may have moved to another line."
              : errorText(change.error)}
          </p>
          {canMoveUp(change.error) && lead && (
            <div className="rounded-md border border-amber bg-amber/15 px-3 py-2 text-sm text-amber-ink">
              <p>Or move {lead.fullName} up now: they leave their team and become {who === 'Lead' ? 'the Lead' : `an ${who}`}. Their open orders there go back to the team&apos;s Unassigned list.</p>
              <Button type="button" size="sm" className="mt-2" disabled={change.isPending} onClick={() => change.mutate(true)}>
                Move up and make {who}
              </Button>
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {stale ? (
          <Button type="button" variant="outline" className={PHONE_FULL} onClick={() => setOpen(false)}>
            Close
          </Button>
        ) : confirming ? (
          <>
            <Button type="button" className={PHONE_FULL} disabled={change.isPending} onClick={() => change.mutate(false)}>
              {change.isPending ? 'Saving…' : change.isError && !canMoveUp(change.error) ? 'Try again' : taking ? 'Take the lead' : `Make ${who}`}
            </Button>
            <Button type="button" variant="ghost" className={PHONE_FULL} disabled={change.isPending} onClick={back}>
              Back
            </Button>
          </>
        ) : (
          <>
            {/* Where the change is confirmed first, the confirm step opens as soon as a person is picked. */}
            {!confirms && (
              <Button type="submit" size="sm" className={PHONE_FULL} disabled={!lead || change.isPending}>
                {change.isPending ? 'Saving…' : `Make ${who}`}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" className={PHONE_FULL} onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
