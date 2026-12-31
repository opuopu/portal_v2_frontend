'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, Lock, X } from 'lucide-react';
import { ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Avatar, Chip, type ChipTone } from '@/components/ui/display';
import { ErrorState, Skeleton, Toast, TOAST_MS } from '@/components/ui/feedback';
import { useSession } from '@/lib/auth/session';
import { usePeoplePanel, useSavePeoplePanel } from '@/lib/direct-clients/people-panel-api';
import {
  add,
  cascadePreview,
  changes as diff,
  chatRows,
  clampWidth,
  contactChanges,
  countInChat,
  fromPanel,
  grantedContacts,
  mergeOptions,
  opsSummary,
  readWidth,
  remove,
  removeMember,
  restorePerson,
  salesSummary,
  toBody,
  toggle,
  toggleContact,
  TWO_COLUMNS_FROM,
  undoChange,
  widthKey,
  type Catalog,
  type ChatRow,
  type ContactPerson,
  type Kind,
  type OptionGroup,
  type PanelContact,
  type PeoplePanelData,
  type Sel,
} from '@/lib/direct-clients/people-panel-state';
import { cn } from '@/lib/utils';
import { ConfirmDialog, errorText } from '../shared';
import { Picker, Step, type PickerMode } from './people-picker';

export const SAVED_TOAST = 'Saved. Added people see the chat now; removed people no longer do.';
export const CONFLICT_TEXT = 'Someone changed the people in this chat. Reload to see it.';
const INTRO = "Everyone here reads and replies in this one chat. Super Admin always sees it. Team Leaders, the teams' Ops Managers and Sales Leaders join automatically.";

// The mockup's Auto badges: green for managers, blue for Team Leaders, amber for Sales Leaders.
const AUTO_TONE: Record<ChatRow['role'], ChipTone> = { SUPER_ADMIN: 'neutral', OPS_MANAGER: 'done', TEAM_LEADER: 'ack', SALES_LEADER: 'new', MEMBER: 'neutral' };
const ROLE_LABEL: Record<ChatRow['role'], string> = { SUPER_ADMIN: 'Super Admin', OPS_MANAGER: 'Ops Manager', TEAM_LEADER: 'Team Leader', SALES_LEADER: 'Sales Leader', MEMBER: 'Member' };

function Section({ title, summary, open, onToggle, children }: { title: string; summary: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-line">
      <button type="button" aria-expanded={open} className={cn('flex min-h-12 w-full items-center gap-2 rounded-lg bg-surface px-3 py-2 text-left', open && 'rounded-b-none border-b border-line')} onClick={onToggle}>
        <ChevronRight aria-hidden className={cn('h-4 w-4 shrink-0 text-ink-2 transition-transform duration-150', open && 'rotate-90')} />
        <span className="text-xs font-bold tracking-wide text-brand-2 uppercase">{title}</span>
        <span className="min-w-0 flex-1 text-right text-xs text-ink-2">{summary}</span>
      </button>
      {open && <div className="space-y-4 p-3">{children}</div>}
    </section>
  );
}

function PersonRow({ row, onRemove, onUndo }: { row: ChatRow; onRemove?: () => void; onUndo?: () => void }) {
  const tip = row.role === 'OPS_MANAGER' ? 'Leaves when the manager is removed' : row.role === 'TEAM_LEADER' || row.role === 'SALES_LEADER' ? 'Leaves when the team is removed' : undefined;
  const sub = row.role === 'SUPER_ADMIN' ? 'Always sees every chat' : [ROLE_LABEL[row.role], ...row.teams].join(' · ');
  return (
    <li className={cn('flex min-h-12 items-center gap-3 rounded-md px-2 py-1.5', !row.active && 'opacity-60')}>
      <Avatar name={row.name} />
      <div className="min-w-0 flex-1">
        <p className="text-sm [overflow-wrap:anywhere]">
          <span className={cn(row.leaving && 'text-ink-2 line-through')}>{row.name}</span>
          {row.isNew && <span className="text-xs font-medium text-done-text"> · joins on Save</span>}
          {!row.active && <span className="text-xs text-ink-2"> · Inactive</span>}
        </p>
        {row.leaving ? (
          <p className="flex items-center gap-2 text-xs text-late-text">
            Will leave on Save
            {onUndo && (
              <button type="button" className="min-h-8 font-medium text-link hover:text-brand-2" onClick={onUndo}>
                Undo
              </button>
            )}
          </p>
        ) : (
          <p className="truncate text-xs text-ink-2">{sub}</p>
        )}
      </div>
      {!row.leaving && row.why !== 'Member' && (
        <span title={tip}>
          <Chip tone={AUTO_TONE[row.role]}>{row.why}</Chip>
        </span>
      )}
      {!row.leaving && onRemove && (
        <button type="button" aria-label={`Remove ${row.name}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-subtle" onClick={onRemove}>
          <X aria-hidden className="h-4 w-4" />
        </button>
      )}
    </li>
  );
}

function ContactAccess({ contact, saved, now, leaving, onToggle }: { contact: PanelContact; saved: string[]; now: string[]; leaving: Set<string | null>; onToggle: (id: string) => void }) {
  const [q, setQ] = useState('');
  const manage = contact.can !== 'none';
  const needle = q.trim().toLowerCase();
  // Only people whose team stays assigned above can be found.
  const found = needle ? contact.people.filter((p) => !leaving.has(p.userId) && `${p.name} ${p.sub}`.toLowerCase().includes(needle)) : [];
  const listed = contact.people.filter((p) => p.byRole || now.includes(p.userId) || saved.includes(p.userId));

  const action = (p: ContactPerson) => {
    const has = now.includes(p.userId);
    if (p.byRole) return <span className="text-xs text-ink-2">Sees by role</span>;
    if (p.locked) return <span className="text-xs text-ink-2">{has ? 'Has access' : 'Not your team'}</span>;
    return (
      <Button type="button" size="sm" variant="outline" className="min-h-10 shrink-0" aria-label={`${has ? 'Remove' : 'Give'} access: ${p.name}`} onClick={() => onToggle(p.userId)}>
        {has ? 'Remove access' : 'Give access'}
      </Button>
    );
  };

  return (
    <>
      <p className="flex gap-2 text-xs text-ink-2">
        <Lock aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>Phone numbers, emails and addresses the client shares. Only the people below see them; everyone else in the chat sees them hidden.</span>
      </p>
      {manage && (
        <div className="space-y-1">
          <input
            type="search"
            aria-label="Search members to give access"
            placeholder="Search members to give access"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="h-10 w-full rounded-md border border-line bg-paper px-3 text-sm focus-visible:outline-[3px] focus-visible:outline-amber"
          />
          {needle &&
            (found.length === 0 ? (
              <p className="px-2 text-xs text-ink-2">No member found.</p>
            ) : (
              <ul aria-label="Search results" className="max-h-60 overflow-y-auto rounded-md border border-line">
                {found.map((p) => (
                  <li key={p.userId} className="flex min-h-12 items-center gap-2 px-2 py-1">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm [overflow-wrap:anywhere]">{p.name}</p>
                      <p className="truncate text-xs text-ink-2">{p.sub}</p>
                    </div>
                    {action(p)}
                  </li>
                ))}
              </ul>
            ))}
        </div>
      )}
      <ul aria-label="People who see contact details">
        {listed.map((p) => {
          const has = now.includes(p.userId);
          const gone = !p.byRole && !has;
          const isNew = !p.byRole && has && !saved.includes(p.userId);
          return (
            <li key={p.userId} className={cn('flex min-h-12 items-center gap-3 rounded-md px-2 py-1.5')}>
              <Avatar name={p.name} />
              <div className="min-w-0 flex-1">
                <p className="text-sm [overflow-wrap:anywhere]">
                  <span className={cn(gone && 'text-ink-2 line-through')}>{p.name}</span>
                  {isNew && <span className="text-xs font-medium text-done-text"> · gets access on Save</span>}
                </p>
                {gone ? (
                  <p className="flex items-center gap-2 text-xs text-late-text">
                    Loses access on Save
                    {manage && (
                      <button type="button" className="min-h-8 font-medium text-link hover:text-brand-2" onClick={() => onToggle(p.userId)}>
                        Undo
                      </button>
                    )}
                  </p>
                ) : (
                  <p className="truncate text-xs text-ink-2">{p.byRole ? p.sub : `${p.sub} · given access`}</p>
                )}
              </div>
              {p.byRole && <Chip tone="neutral">By role</Chip>}
              {manage && !p.byRole && !p.locked && has && (
                <button type="button" aria-label={`Remove contact access for ${p.name}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-2 hover:bg-subtle" onClick={() => onToggle(p.userId)}>
                  <X aria-hidden className="h-4 w-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {manage && <p className="text-xs text-ink-2">New people can be given access after Save.</p>}
    </>
  );
}

type Confirm = { kind: Kind; id: string; title: string; takes: string[] };
type OpenPicker = { kind: Kind; snapshot: Sel } | null;

function PanelForm({ clientId, data, twoColumns, defaultOpen, onDirty, onSaved, onToast }: { clientId: string; data: PeoplePanelData; twoColumns: TwoColumns; defaultOpen: boolean; onDirty: (d: boolean) => void; onSaved: () => void; onToast: (t: string) => void }) {
  const initial = useMemo(() => fromPanel(data), [data]);
  const saved = initial.sel;
  const [sel, setSel] = useState<Sel>(initial.sel);
  const [catalog, setCatalog] = useState<Catalog>(initial.catalog);
  const [opsOpen, setOpsOpen] = useState(defaultOpen);
  const [salesOpen, setSalesOpen] = useState(defaultOpen);
  const [contactOpen, setContactOpen] = useState(defaultOpen);
  const savedContacts = useMemo(() => grantedContacts(data), [data]);
  const [contacts, setContacts] = useState(savedContacts);
  const [picker, setPicker] = useState<OpenPicker>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [showChanges, setShowChanges] = useState(false);
  const save = useSavePeoplePanel(clientId);
  const panel = usePeoplePanel(clientId);
  const { can, role } = data;

  const contactList = contactChanges(data.contact?.people ?? [], savedContacts, contacts);
  const list = [...diff(saved, sel, catalog), ...contactList];
  const dirty = list.length > 0;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const onOptions = useCallback((kind: Kind, groups: OptionGroup[]) => setCatalog((c) => mergeOptions(c, kind, groups)), []);
  const openPicker = (kind: Kind) => setPicker({ kind, snapshot: sel });
  const done = useCallback(() => setPicker(null), []);
  const cancel = useCallback(() => {
    if (picker) setSel(picker.snapshot);
    setPicker(null);
  }, [picker]);

  const askRemove = (kind: Kind, id: string) => {
    const pre = cascadePreview(sel, catalog, kind, id);
    if (pre.takes.length === 0) setSel((s) => remove(s, catalog, kind, id));
    else setConfirm({ kind, id, ...pre });
  };

  const readOnly = role === 'READ_ONLY';
  const modeOf = (editable: boolean, needs: boolean): PickerMode => (!editable ? 'read' : needs ? 'edit' : 'disabled');
  const managersMode: PickerMode = can.managers === 'many' ? 'edit' : 'read';
  const teamsMode = modeOf(can.opsTeams !== 'none', sel.managers.length > 0);
  const membersMode = modeOf(can.opsMembers !== 'none', sel.opsTeams.length > 0);
  const salesTeamsMode: PickerMode = can.salesTeams === 'none' ? 'read' : 'edit';
  const salesMembersMode = modeOf(can.salesMembers !== 'none', sel.salesTeams.length > 0);

  const pickerProps = (kind: Kind) => ({
    clientId,
    kind,
    sel,
    saved,
    catalog,
    open: picker?.kind === kind,
    snapshot: picker?.kind === kind ? picker.snapshot : null,
    onOpen: () => openPicker(kind),
    onCancel: cancel,
    onDone: done,
    onToggle: (id: string) => setSel((s) => toggle(s, catalog, kind, id, kind === 'salesTeams' && can.salesTeams === 'one')),
    onSelectAll: (ids: string[]) => setSel((s) => ids.reduce((acc, id) => add(acc, catalog, kind, id), s)),
    onRemove: (id: string) => askRemove(kind, id),
    onOptions,
  });

  const rows = chatRows(data, sel, catalog, can.opsMembers !== 'none' || can.salesMembers !== 'none');
  const staying = countInChat(rows);
  const leaving = new Set(rows.filter((r) => r.leaving).map((r) => r.userId));
  const seeing = data.contact?.people.filter((p) => p.byRole || contacts.includes(p.userId)).length ?? 0;
  const canSave = !readOnly || (data.contact != null && data.contact.can !== 'none');
  const several = (n: number) => (n === 1 ? 'manager' : 'managers');

  const send = () => {
    // People who see contact details by role are not grants: the server takes only the given ones.
    const byRole = new Set((data.contact?.people ?? []).filter((p) => p.byRole).map((p) => p.userId));
    save.mutate(toBody(sel, data.version, contactList.length ? contacts.filter((id) => !byRole.has(id)) : undefined), {
      onSuccess: () => {
        onToast(SAVED_TOAST);
        onSaved();
      },
    });
  };
  const err = save.error;
  const errorMsg = !err ? '' : err instanceof ApiError && err.status === 409 ? CONFLICT_TEXT : errorText(err);

  return (
    <>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-4">
        <Section title="Operations" summary={opsSummary(sel)} open={opsOpen} onToggle={() => setOpsOpen((v) => !v)}>
          <Step n={1} label={can.managers === 'many' ? 'Ops Manager · one or more' : 'Ops Manager'}>
            <Picker
              {...pickerProps('managers')}
              label="Ops Manager"
              mode={managersMode}
              placeholder="Not chosen yet"
              lockText={can.managers === 'self' ? "You are this chat's Ops Manager. Only Super Admin adds another manager." : can.managers === 'none' ? 'Set by Super Admin.' : undefined}
              query={{ kind: 'managers' }}
            />
          </Step>
          <Step n={2} label={`Operation teams · from the chosen ${several(sel.managers.length)}`}>
            <Picker
              {...pickerProps('opsTeams')}
              label="Operation teams"
              mode={teamsMode}
              placeholder={teamsMode === 'disabled' ? 'Choose the Ops Manager first' : 'Not chosen yet'}
              lockText={can.opsTeams === 'none' ? 'Only Super Admin or the Ops Manager changes Operation teams.' : undefined}
              query={{ kind: 'opsTeams', managerIds: sel.managers }}
            />
          </Step>
          <Step n={3} label="Members · leader joins automatically">
            <Picker
              {...pickerProps('opsMembers')}
              label="Members"
              mode={membersMode}
              placeholder={membersMode === 'disabled' ? 'Choose a team first' : 'Search members of the chosen teams'}
              lockText={can.opsMembers === 'none' ? "Only Super Admin or the team's Ops Manager picks Operation members." : undefined}
              query={{ kind: 'opsMembers', teamIds: sel.opsTeams }}
              selectAll
            />
            {sel.others.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs text-ink-2">From other teams</p>
                <ul className="flex flex-wrap gap-1.5">
                  {sel.others.map((id) => (
                    <li key={id} className={cn('inline-flex h-7 items-center gap-1 rounded-sm px-2 text-[13px] font-medium', can.opsMembers !== 'none' ? 'bg-chip-done-bg text-chip-done-ink' : 'bg-subtle text-ink-2')}>
                      {catalog.names.others[id] ?? 'Unknown'}
                      {can.opsMembers !== 'none' && !catalog.locked[`others:${id}`] && (
                        <button type="button" aria-label={`Remove ${catalog.names.others[id] ?? 'person'}`} className="-mr-1 grid h-5 w-5 place-items-center rounded-full hover:bg-ink/10" onClick={() => setSel((s) => remove(s, catalog, 'others', id))}>
                          <X aria-hidden className="h-3 w-3" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Step>
        </Section>

        <Section title="Sales" summary={salesSummary(sel)} open={salesOpen} onToggle={() => setSalesOpen((v) => !v)}>
          <Step n={1} label={can.salesTeams === 'many' ? 'Sales team · one or more' : 'Sales team'}>
            <Picker
              {...pickerProps('salesTeams')}
              label="Sales team"
              mode={salesTeamsMode}
              single={can.salesTeams === 'one'}
              placeholder="None yet: can be added any time"
              lockText={can.salesTeams === 'none' ? 'Set by Super Admin or the Ops Manager.' : undefined}
              query={{ kind: 'salesTeams' }}
            />
          </Step>
          <Step n={2} label="Sales members · leader joins automatically">
            <Picker
              {...pickerProps('salesMembers')}
              label="Sales members"
              mode={salesMembersMode}
              placeholder={salesMembersMode === 'disabled' ? 'Choose a sales team first' : 'Search members of the chosen sales teams'}
              lockText={can.salesMembers === 'none' ? "Only Super Admin or that team's Sales Leader picks Sales members." : undefined}
              query={{ kind: 'salesMembers', salesTeamIds: sel.salesTeams }}
              selectAll
            />
          </Step>
        </Section>

        {data.contact && (
          <Section title="Contact details" summary={`${seeing} see them`} open={contactOpen} onToggle={() => setContactOpen((v) => !v)}>
            <ContactAccess contact={data.contact} saved={savedContacts} now={contacts} leaving={leaving} onToggle={(id) => setContacts((ids) => toggleContact(ids, id))} />
          </Section>
        )}

        <div className="@container border-t border-dashed border-line pt-3">
          <div className="mb-1 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold">In this chat · {staying}</h3>
            <span className="text-xs text-ink-2">Auto = joins by role</span>
          </div>
          <ul aria-label="In this chat" className={cn('grid gap-x-3', twoColumns === 'auto' ? 'grid-cols-1 @min-[480px]:grid-cols-2' : twoColumns ? 'grid-cols-2' : 'grid-cols-1')}>
            {rows.map((r) => (
              <PersonRow
                key={r.key}
                row={r}
                onRemove={!readOnly && r.removable && r.userId ? () => setSel((s) => removeMember(s, r.userId!)) : undefined}
                onUndo={!readOnly && r.userId ? () => setSel((s) => restorePerson(s, saved, catalog, r.userId!)) : undefined}
              />
            ))}
          </ul>
        </div>
      </div>

      {canSave && (
        <div className="shrink-0 border-t border-line bg-paper">
          {showChanges && dirty && (
            <ul aria-label="Unsaved changes" className="max-h-56 divide-y divide-line overflow-y-auto border-b border-line">
              {list.map((c) => (
                <li key={`${c.type}:${c.kind}:${c.id}`} className="flex min-h-10 items-center gap-2 px-4 text-[13px]">
                  <span aria-hidden className={cn('w-3 font-bold', c.type === 'add' ? 'text-done-text' : 'text-late-text')}>
                    {c.type === 'add' ? '+' : '−'}
                  </span>
                  <span className="min-w-0 flex-1 break-words py-2 leading-snug">
                    {c.label}
                  </span>
                  <button type="button" className="min-h-8 shrink-0 px-1 font-medium text-link hover:text-brand-2" onClick={() => (c.kind === 'contacts' ? setContacts((ids) => toggleContact(ids, c.id)) : setSel((s) => undoChange(s, saved, catalog, c)))}>
                    Undo
                  </button>
                </li>
              ))}
            </ul>
          )}
          {errorMsg && (
            <div role="alert" className="flex items-center gap-2 px-4 pt-3 text-sm text-chip-danger-ink">
              <span className="min-w-0 flex-1">{errorMsg}</span>
              {err instanceof ApiError && err.status === 409 && (
                <Button type="button" size="sm" variant="outline" onClick={() => void panel.refetch()}>
                  Reload
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3">
            <p className="mr-auto text-[13px] whitespace-nowrap text-ink-2">
              {dirty ? (
                <>
                  <b className="text-ink">
                    {list.length} change{list.length === 1 ? '' : 's'}
                  </b>{' '}
                  · not saved{' '}
                  <button type="button" className="font-medium text-link hover:text-brand-2" aria-expanded={showChanges} onClick={() => setShowChanges((v) => !v)}>
                    {showChanges ? 'Hide' : 'Show'}
                  </button>
                </>
              ) : (
                'No changes'
              )}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={!dirty || save.isPending}
                onClick={() => {
                  setSel(saved);
                  setContacts(savedContacts);
                  setShowChanges(false);
                  save.reset();
                  onToast('All changes discarded');
                }}
              >
                Discard
              </Button>
              <Button type="button" disabled={!dirty || save.isPending} onClick={send}>
                {save.isPending ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <Dialog title={confirm.title} onClose={() => setConfirm(null)}>
          <p className="text-sm text-ink-2">
            This also takes out: <b className="text-ink">{confirm.takes.join(', ')}</b>. Nothing changes until you press Save.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirm(null)}>
              Keep
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setSel((s) => remove(s, catalog, confirm.kind, confirm.id));
                setConfirm(null);
              }}
            >
              Remove
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

/** 'auto' follows the width of the list itself. */
type TwoColumns = boolean | 'auto';

/** The panel's content: loads the people and starts the form again when a new version is saved. */
export function PeopleSidePanel({ clientId, twoColumns, defaultOpen = false, onDirty, onSaved }: { clientId: string; twoColumns: TwoColumns; defaultOpen?: boolean; onDirty: (d: boolean) => void; onSaved?: () => void }) {
  const q = usePeoplePanel(clientId);
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), TOAST_MS);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <section aria-label="People in this chat" className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-4 pt-4 pb-3">
        <h2>People in this chat</h2>
        <p className="mt-1 text-xs text-ink-2">{INTRO}</p>
      </div>
      {q.isError ? (
        <div className="px-4">
          <ErrorState text="Could not load the people." onRetry={() => void q.refetch()} />
        </div>
      ) : q.isPending ? (
        <div role="status" aria-label="Loading" className="space-y-2 px-4">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : (
        <PanelForm key={`${clientId}:${String(q.data.version)}`} clientId={clientId} data={q.data} twoColumns={twoColumns} defaultOpen={defaultOpen} onDirty={onDirty} onSaved={() => onSaved?.()} onToast={setToast} />
      )}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
          <Toast>{toast}</Toast>
        </div>
      )}
    </section>
  );
}

/** The right-hand aside: drag its left edge to resize; full-width sheet on small screens; asks before unsaved changes are lost. */
export function PeopleAside({ clientId, onSaved, onClose, onDirty }: { clientId: string; onSaved?: () => void; onClose: () => void; onDirty: (d: boolean) => void }) {
  const { user } = useSession();
  const router = useRouter();
  const storeKey = widthKey(user?.id ?? 'anon');
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? readWidth(null) : readWidth(window.localStorage.getItem(storeKey))));
  const [actual, setActual] = useState(width);
  const [dirty, setDirty] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const aside = useRef<HTMLElement>(null);

  const markDirty = useCallback(
    (d: boolean) => {
      setDirty(d);
      onDirty(d);
    },
    [onDirty],
  );

  const keep = (w: number) => {
    const c = clampWidth(w);
    setWidth(c);
    try {
      window.localStorage.setItem(storeKey, String(c));
    } catch {
      // Private mode: the width is just not remembered.
    }
  };

  // The real width decides one or two columns (it is the full screen on phones).
  useEffect(() => {
    const el = aside.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setActual(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Leaving the chat through a link, or closing the tab, with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || aside.current?.contains(a) || e.button !== 0 || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaveTo(a.getAttribute('href'));
    };
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    document.addEventListener('click', click, true);
    window.addEventListener('beforeunload', unload);
    return () => {
      document.removeEventListener('click', click, true);
      window.removeEventListener('beforeunload', unload);
    };
  }, [dirty]);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = width;
    let last = w0;
    const move = (ev: PointerEvent) => {
      last = clampWidth(w0 + (x0 - ev.clientX));
      setWidth(last);
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      keep(last);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  return (
    <aside
      ref={aside}
      aria-label="People in this chat"
      style={{ '--pw': `${width}px` } as React.CSSProperties}
      className="relative flex min-h-0 flex-col border-l border-line bg-paper max-[1279px]:fixed max-[1279px]:inset-y-0 max-[1279px]:right-0 max-[1279px]:z-30 max-[1279px]:w-full max-[1279px]:shadow-md min-[768px]:max-[1279px]:max-w-[var(--pw)] min-[1280px]:w-[var(--pw)] min-[1280px]:shrink-0"
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Drag to make wider or narrower"
        aria-valuemin={300}
        aria-valuemax={640}
        aria-valuenow={width}
        tabIndex={0}
        className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize hover:bg-brand-soft focus-visible:bg-brand-soft focus-visible:outline-none min-[1280px]:block"
        onPointerDown={startDrag}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') keep(width + 16);
          if (e.key === 'ArrowRight') keep(width - 16);
        }}
      />
      <div className="flex shrink-0 justify-end p-1 min-[1280px]:hidden">
        <button type="button" aria-label="Close people" className="grid h-10 w-10 place-items-center rounded-full text-ink-2 hover:bg-subtle focus-visible:outline-[3px] focus-visible:outline-amber" onClick={onClose}>
          <X aria-hidden className="h-5 w-5" />
        </button>
      </div>
      <PeopleSidePanel clientId={clientId} twoColumns={actual >= TWO_COLUMNS_FROM} onDirty={markDirty} onSaved={onSaved} />
      {leaveTo !== null && (
        <ConfirmDialog
          title="Discard your changes?"
          text="Your changes to the people in this chat are not saved."
          confirm="Discard"
          danger
          onClose={() => setLeaveTo(null)}
          onConfirm={() => {
            const to = leaveTo;
            setLeaveTo(null);
            markDirty(false);
            router.push(to);
          }}
        />
      )}
    </aside>
  );
}
