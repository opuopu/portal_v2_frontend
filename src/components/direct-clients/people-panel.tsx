'use client';

import { useState } from 'react';
import { Lock, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Chip } from '@/components/ui/display';
import { ErrorState, Skeleton } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { useDcMe, useOtherPeople, usePeople, useSavePeople, useTeamOptions, type DcMe, type Option, type PeopleSave } from '@/lib/direct-clients/admin-api';
import type { DcPeoplePanel, DcPerson, Ref } from '@/lib/direct-clients/types';
import { useSession } from '@/lib/auth/session';
import { cn } from '@/lib/utils';
import { ConfirmDialog, errorText, Field } from './shared';

export type PeoplePanelProps = { clientId: string; layout: 'page' | 'side'; onSaved?: () => void };

const heading = 'text-xs font-bold tracking-wide text-brand-2 uppercase';
const NOT_CHOSEN = 'Not chosen yet';
const NONE_YET = 'None yet — can be added any time';

function intro(me: DcMe | undefined): string {
  const base = 'Everyone here reads and replies in this one chat. Super Admin always sees it.';
  const r = me?.roles ?? [];
  if (r.includes('SUPER_ADMIN')) return `${base} You can change everything here.`;
  if (r.includes('SALES_LEADER')) return `${base} You choose the Ops Manager, the team, and your Sales members.`;
  if (r.includes('OPS_MANAGER')) return `${base} You choose the team, the Operations people and the sales team.`;
  if (r.includes('TEAM_LEADER')) return `${base} You choose the members of your team.`;
  return base;
}

/** A choice of one, or its value with a lock and who may change it. */
function Choose({ id, label, value, options, editable, lockedBy, empty, help, onChange }: { id: string; label: string; value: Ref; options: Ref[]; editable: boolean; lockedBy?: string; empty: string; help?: string; onChange: (v: Ref) => void }) {
  if (!editable) {
    return (
      <div className="min-w-0 space-y-1">
        <p className="text-sm font-medium text-ink">{label}</p>
        <p className="flex min-h-[42px] items-center rounded-md border border-line bg-surface px-3 text-sm text-ink-2 [overflow-wrap:anywhere]">{value?.name ?? NOT_CHOSEN}</p>
        {lockedBy && (
          <p className="flex items-center gap-1 text-xs text-ink-2">
            <Lock aria-hidden className="h-3 w-3 shrink-0" />
            {lockedBy}
          </p>
        )}
      </div>
    );
  }
  const list = options.filter((o): o is Option => o !== null);
  if (value && !list.some((o) => o.id === value.id)) list.unshift(value);
  return (
    <Field label={label} htmlFor={id} help={help}>
      <Select id={id} className="w-full" value={value?.id ?? ''} onChange={(e) => onChange(list.find((o) => o.id === e.target.value) ?? null)}>
        <option value="">{empty}</option>
        {list.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

function PeopleList({ label, people, checked, editable, me, onToggle }: { label: string; people: DcPerson[]; checked: Set<string>; editable: (p: DcPerson) => boolean; me?: string; onToggle: (id: string) => void }) {
  if (people.length === 0) return <p className="rounded-lg border border-dashed border-line bg-surface px-3 py-3 text-sm text-ink-2">{NONE_YET}</p>;
  return (
    <ul aria-label={label} className="divide-y divide-line rounded-lg border border-line">
      {people.map((p) => {
        const locked = p.fixed || !editable(p);
        const lead = p.badge === 'Ops Manager' || p.badge === 'Team Leader' || p.badge === 'Sales Leader';
        return (
          <li key={p.id}>
            <label className={cn('flex min-h-11 items-center gap-3 px-3 py-1 text-sm', !locked && 'cursor-pointer hover:bg-surface')}>
              <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand" checked={p.fixed || checked.has(p.id)} disabled={locked} onChange={() => onToggle(p.id)} />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {p.name}
                {p.id === me && ' (you)'}
                {p.team && <span className="text-ink-2"> · {p.team}</span>}
              </span>
              <Chip tone={lead ? 'done' : 'neutral'}>{p.badge}</Chip>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

function AddHelper({ excludeTeamId, taken, onAdd }: { excludeTeamId: string; taken: Set<string>; onAdd: (p: { id: string; name: string; team: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const people = useOtherPeople(search.trim(), excludeTeamId, open);
  if (!open) {
    return (
      <Button type="button" variant="ghost" className="h-auto min-h-10 max-w-full whitespace-normal px-2 text-left" onClick={() => setOpen(true)}>
        <Plus aria-hidden className="h-4 w-4" />
        Add someone from another team
      </Button>
    );
  }
  const found = people.data?.filter((p) => !taken.has(p.id)) ?? [];
  return (
    <div className="space-y-2 rounded-lg border border-line p-2">
      <div className="flex gap-2">
        <Input autoFocus aria-label="Search people from another team" placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Button type="button" variant="outline" onClick={() => setOpen(false)}>
          Close
        </Button>
      </div>
      {people.isError ? (
        <ErrorState text="Could not search." onRetry={() => void people.refetch()} />
      ) : people.isPending ? (
        <Skeleton className="h-10 w-full" />
      ) : found.length === 0 ? (
        <p className="px-2 py-2 text-sm text-ink-2">Nobody found. Try another name.</p>
      ) : (
        <ul className="max-h-48 overflow-y-auto">
          {found.map((p) => (
            <li key={p.id}>
              <button type="button" className="flex min-h-10 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-sm hover:bg-surface-2" onClick={() => onAdd(p)}>
                <span>{p.name}</span>
                <span className="text-xs text-ink-2">{p.team}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const checkedIds = (items: DcPerson[]) => new Set(items.filter((p) => p.checked && !p.fixed).map((p) => p.id));

function Form({ clientId, layout, panel, save, onSaved }: { clientId: string; layout: PeoplePanelProps['layout']; panel: DcPeoplePanel; save: ReturnType<typeof useSavePeople>; onSaved?: () => void }) {
  const { user } = useSession();
  const [opsManager, setOpsManager] = useState<Ref>(panel.opsManager.value);
  const [team, setTeam] = useState<Ref>(panel.team.value);
  const [salesTeam, setSalesTeam] = useState<Ref>(panel.salesTeam.value);
  const [ops, setOps] = useState(() => checkedIds(panel.opsPeople.items));
  const [sales, setSales] = useState(() => checkedIds(panel.salesPeople.items));
  const [helpers, setHelpers] = useState<DcPerson[]>([]);
  const [confirming, setConfirming] = useState(false);

  const managerChanged = (opsManager?.id ?? null) !== (panel.opsManager.value?.id ?? null);
  const teamChanged = (team?.id ?? null) !== (panel.team.value?.id ?? null);
  const salesChanged = (salesTeam?.id ?? null) !== (panel.salesTeam.value?.id ?? null);
  const teamsOfNew = useTeamOptions(managerChanged ? (opsManager?.id ?? '') : '');
  const teamOptions: Ref[] = managerChanged ? (teamsOfNew.data ?? []) : (panel.team.options ?? []);
  // The team opens once an Ops Manager is picked here, even before saving.
  const teamEditable = panel.team.editable || (!!panel.team.disabledReason && managerChanged && !!opsManager && panel.opsManager.editable);

  // A new team or sales team has other people: they can be chosen after saving.
  const opsItems = [...panel.opsPeople.items.filter((p) => !teamChanged || p.badge === 'Helper' || p.badge === 'Ops Manager'), ...helpers];
  const salesItems = salesChanged ? [] : panel.salesPeople.items;

  const picked = (items: DcPerson[], set: Set<string>, badge: DcPerson['badge']) => items.filter((p) => !p.fixed && p.badge === badge && set.has(p.id)).map((p) => p.id);
  const body: PeopleSave = {
    opsManagerId: opsManager?.id ?? null,
    teamId: team?.id ?? null,
    salesTeamId: salesTeam?.id ?? null,
    opsMemberIds: picked(opsItems, ops, 'Member'),
    otherTeamIds: picked(opsItems, ops, 'Helper'),
    salesMemberIds: picked(salesItems, sales, 'Sales member'),
  };
  const removed =
    [...checkedIds(panel.opsPeople.items)].some((id) => !ops.has(id)) || [...checkedIds(panel.salesPeople.items)].some((id) => !sales.has(id));
  const replaced = (managerChanged && !!panel.opsManager.value) || (teamChanged && !!panel.team.value) || (salesChanged && !!panel.salesTeam.value);
  const added = [...ops].some((id) => !checkedIds(panel.opsPeople.items).has(id)) || [...sales].some((id) => !checkedIds(panel.salesPeople.items).has(id));
  const dirty = managerChanged || teamChanged || salesChanged || removed || added;
  const editable = panel.opsManager.editable || teamEditable || panel.opsPeople.editable || panel.opsPeople.canAddOtherTeam || panel.salesTeam.editable || panel.salesPeople.editable;

  const send = () => {
    setConfirming(false);
    save.mutate(body, { onSuccess: () => onSaved?.() });
  };
  const toggle = (set: (fn: (s: Set<string>) => Set<string>) => void) => (id: string) =>
    set((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const id = (name: string) => `dc-people-${clientId}-${name}`;

  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (removed || replaced) setConfirming(true);
        else send();
      }}
    >
      <h3 className={heading}>Operations</h3>
      <div className={cn('grid gap-3', layout === 'page' && 'sm:grid-cols-2')}>
        <Choose
          id={id('manager')}
          label="Ops Manager"
          value={opsManager}
          options={panel.opsManager.options ?? []}
          editable={panel.opsManager.editable}
          lockedBy={panel.opsManager.lockedBy}
          empty={NOT_CHOSEN}
          onChange={(v) => {
            setOpsManager(v);
            setTeam(v?.id === panel.opsManager.value?.id ? panel.team.value : null);
          }}
        />
        <Choose
          id={id('team')}
          label="Team"
          value={team}
          options={teamOptions}
          editable={teamEditable}
          lockedBy={panel.team.disabledReason ?? panel.team.lockedBy}
          empty={NOT_CHOSEN}
          help="Its Team Leader joins automatically."
          onChange={setTeam}
        />
      </div>
      <PeopleList label="Operations people" people={opsItems} checked={ops} editable={(p) => panel.opsPeople.editable || (p.badge === 'Helper' && panel.opsPeople.canAddOtherTeam)} me={user?.id} onToggle={toggle(setOps)} />
      {teamChanged && team && <p className="text-xs text-ink-2">Save to choose members of {team.name}.</p>}
      {panel.opsPeople.canAddOtherTeam && (
        <AddHelper
          excludeTeamId={team?.id ?? ''}
          taken={new Set(opsItems.map((p) => p.id))}
          onAdd={(p) => {
            setHelpers((h) => [...h, { id: p.id, name: p.name, team: p.team, badge: 'Helper', checked: true, fixed: false }]);
            setOps((s) => new Set(s).add(p.id));
          }}
        />
      )}

      <h3 className={cn(heading, 'pt-2')}>Sales</h3>
      <Choose
        id={id('sales')}
        label="Sales team"
        value={salesTeam}
        options={panel.salesTeam.options ?? []}
        editable={panel.salesTeam.editable}
        lockedBy={panel.salesTeam.lockedBy}
        empty="None yet"
        help="Its Sales Leaders join automatically."
        onChange={setSalesTeam}
      />
      {salesChanged && salesTeam ? (
        <p className="text-xs text-ink-2">Save to choose members of {salesTeam.name}.</p>
      ) : (
        <PeopleList label="Sales people" people={salesItems} checked={sales} editable={() => panel.salesPeople.editable} me={user?.id} onToggle={toggle(setSales)} />
      )}

      {save.isError && (
        <p role="alert" className="text-sm text-chip-danger-ink">
          {errorText(save.error)}
        </p>
      )}
      {save.isSuccess && !dirty && (
        <p role="status" className="text-sm text-chip-done-ink">
          Saved.
        </p>
      )}
      {editable && (
        <div className="flex justify-end">
          <Button type="submit" disabled={!dirty || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      )}
      {confirming && <ConfirmDialog title="Change who is in this chat?" text="People you removed or replaced will no longer see this chat." confirm="Save" onClose={() => setConfirming(false)} onConfirm={send} />}
    </form>
  );
}

/** Who is in one client's chat. Used on the client page and beside the chat. */
export function PeoplePanel({ clientId, layout, onSaved }: PeoplePanelProps) {
  const panel = usePeople(clientId);
  const me = useDcMe();
  // Kept here so "Saved." stays when the form starts again from the saved panel.
  const save = useSavePeople(clientId);
  return (
    <section aria-label="People in this chat" className={layout === 'page' ? 'f-box min-w-0' : 'min-w-0 p-4'}>
      <h2>People in this chat</h2>
      <p className="mt-1 mb-3 text-xs text-ink-2">{intro(me.data)}</p>
      {panel.isError ? (
        <ErrorState text="Could not load the people." onRetry={() => void panel.refetch()} />
      ) : panel.isPending || me.isPending ? (
        <div role="status" aria-label="Loading" className="space-y-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : (
        // A new saved version starts the form again from what the server holds.
        <Form key={JSON.stringify(panel.data)} clientId={clientId} layout={layout} panel={panel.data} save={save} onSaved={onSaved} />
      )}
    </section>
  );
}
