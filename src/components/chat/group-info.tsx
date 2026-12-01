'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Crown, Pencil, ShieldCheck, ShieldOff, UserMinus, UserPlus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useMyPhoto, useSetMyPhoto } from '@/lib/chat/hooks';
import { lastSeenText } from '@/lib/chat/format';
import { usePresence } from '@/lib/chat/live';
import { AddMemberPanel, GROUP_CAP } from './add-member';
import { Avatar, PhotoEditor } from './avatar';
import type { ChatRole, Conversation, ConversationMemberView } from '@/lib/chat/types';

const ROLE_LABEL: Record<ChatRole, string> = { OWNER: 'Group admin', ADMIN: 'Group admin', MEMBER: '' };
const MAX_DESCRIPTION = 512;

const iconButton = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring';
const menuItem = 'flex w-full items-center gap-4 px-5 py-2.5 text-left text-[14.5px] text-ink hover:bg-surface focus-visible:bg-surface focus-visible:outline-none';

type MenuAction = { key: string; label: string; icon: typeof ShieldCheck; run: () => void };

/** The small menu on a member row (WhatsApp's chevron menu). Escape or a click outside closes it. */
function MemberMenu({ name, actions }: { name: string; actions: MenuAction[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  if (actions.length === 0) return null;
  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        aria-label={`Options for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`${iconButton} ${open ? '' : 'md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100'}`}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronDown aria-hidden className="h-5 w-5" />
      </button>
      {open && (
        <ul role="menu" aria-label={`Options for ${name}`} className="absolute top-10 right-0 z-10 min-w-[220px] rounded-xl border border-line bg-background py-2">
          {actions.map((a) => (
            <li key={a.key} role="none">
              <button type="button" role="menuitem" className={menuItem} onClick={() => (setOpen(false), a.run())}>
                <a.icon aria-hidden className="h-5 w-5 text-ink-2" />
                {a.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Contact card from the member list. The person's own card lets them change their photo. */
function ContactCard({ conversationId, m, mine, onClose }: { conversationId: string; m: ConversationMemberView; mine: boolean; onClose: () => void }) {
  const myPhoto = useMyPhoto();
  const save = useSetMyPhoto();
  // "online" or "last seen …" (T-144); nothing when either person hides their last seen.
  const presence = usePresence(conversationId);
  const seen = presence.lastSeen[m.userId];
  const status = mine ? null : presence.online.has(m.userId) ? 'online' : seen ? lastSeenText(seen) : null;
  return (
    <Dialog title="Contact info" onClose={onClose}>
      <div className="flex items-center gap-4">
        {mine ? (
          <PhotoEditor name={m.fullName} photoKey={myPhoto.isSuccess ? myPhoto.data : m.avatarKey} canEdit onSave={(key) => save.mutateAsync(key)} className="h-20 w-20 text-2xl" />
        ) : (
          <Avatar name={m.fullName} photoKey={m.avatarKey} className="h-20 w-20 text-2xl" />
        )}
        <div className="min-w-0">
          <p className="truncate text-lg font-medium">{m.fullName}</p>
          {status && (
            <p role="status" className="truncate text-sm text-ink-2">
              {status}
            </p>
          )}
          {m.designation && <p className="truncate text-sm text-ink-2">{m.designation}</p>}
          <p className="truncate text-sm text-ink-2">{m.employeeId}</p>
        </div>
      </div>
    </Dialog>
  );
}

/**
 * Group info, like WhatsApp Web: a panel beside the conversation (full screen on a phone). Every member
 * sees everyone; Owner and Admins get the member menu, the photo and the description. Share and Search are not offered.
 */
export function GroupInfoDialog({ c, myId, onClose }: { c: Conversation; myId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { kind: 'leave' } | { kind: 'transfer' | 'remove'; userId: string; name: string }>(null);
  const [adding, setAdding] = useState(false);
  const isOwner = c.myRole === 'OWNER';
  const isManager = isOwner || c.myRole === 'ADMIN';
  const refresh = () => void qc.invalidateQueries({ queryKey: ['chat'] });

  const act = useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    onSuccess: refresh,
    onError: (e: Error) => setError(e.message),
  });
  const leave = useMutation({
    mutationFn: () => api.request(`/conversations/${c.id}/leave`, { method: 'POST' }),
    onSuccess: () => {
      refresh();
      onClose();
      router.push('/chat');
    },
    onError: (e: Error) => setError(e.message),
  });

  const me = c.members.find((m) => m.userId === myId);
  const others = c.members
    .filter((m) => m.userId !== myId)
    .sort((a, b) => Number(b.role === 'OWNER') - Number(a.role === 'OWNER') || Number(b.role === 'ADMIN') - Number(a.role === 'ADMIN') || a.fullName.localeCompare(b.fullName));
  const people = me ? [me, ...others] : others;
  // ADR 0032: in a project group any member adds; in a normal group the Owner and Admins.
  const canAdd = (c.type === 'PROJECT' || (c.type === 'GROUP' && isManager)) && c.members.length < GROUP_CAP;
  const lastOne = c.members.length === 1;
  // Project groups are kept by the system; only ordinary groups can be changed by hand.
  const canManageGroup = c.type === 'GROUP' && isManager;
  const [name, setName] = useState(c.name ?? '');
  const [renaming, setRenaming] = useState(false);
  const [description, setDescription] = useState(c.description ?? '');
  const [describing, setDescribing] = useState(false);
  const [card, setCard] = useState<ConversationMemberView | null>(null);
  const nameChanged = name.trim() !== '' && name.trim() !== (c.name ?? '');
  const descriptionChanged = description.trim() !== (c.description ?? '').trim();
  // A person added to a project group by hand may leave it; the system-added members stay (ADR 0032).
  const canLeave = c.type === 'PROJECT' ? !!me?.addedByHand : c.type === 'GROUP' && (!isOwner || lastOne);
  const patch = (body: object) => api.request(`/conversations/${c.id}`, { method: 'PATCH', body });
  const member = (path: string, init: { method: 'PATCH' | 'POST'; body?: object }) => act.mutate(() => api.request(`/conversations/${c.id}/members/${path}`, init));

  // What the caller may do to one member: WhatsApp's order, then the portal's own "Make group owner".
  const actionsFor = (m: ConversationMemberView): MenuAction[] => {
    if (m.userId === myId) return [];
    // ADR 0032: in a project group any member removes someone added by hand; nothing else changes by hand.
    if (c.type === 'PROJECT') {
      return m.addedByHand ? [{ key: 'remove', label: 'Remove', icon: UserMinus, run: () => (setError(null), setConfirm({ kind: 'remove', userId: m.userId, name: m.fullName })) }] : [];
    }
    if (c.type !== 'GROUP' || !isManager) return [];
    const list: MenuAction[] = [];
    if (m.role === 'MEMBER') list.push({ key: 'promote', label: 'Make group admin', icon: ShieldCheck, run: () => (setError(null), member(m.userId, { method: 'PATCH', body: { role: 'ADMIN' } })) });
    if (m.role === 'ADMIN') list.push({ key: 'demote', label: 'Dismiss as admin', icon: ShieldOff, run: () => (setError(null), member(`${m.userId}/demote`, { method: 'POST' })) });
    if (isOwner) list.push({ key: 'owner', label: 'Make group owner', icon: Crown, run: () => (setError(null), setConfirm({ kind: 'transfer', userId: m.userId, name: m.fullName })) });
    if (m.role !== 'OWNER') list.push({ key: 'remove', label: 'Remove', icon: UserMinus, run: () => (setError(null), setConfirm({ kind: 'remove', userId: m.userId, name: m.fullName })) });
    return list;
  };

  if (confirm?.kind === 'leave') {
    return (
      <Dialog title="Leave group" onClose={() => setConfirm(null)}>
        <p className="text-sm">{lastOne ? 'You are the last member. Leaving deletes this group and all its messages for good.' : 'You will no longer see this group or its messages.'}</p>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button disabled={leave.isPending} onClick={() => leave.mutate()}>{lastOne ? 'Delete group' : 'Exit group'}</Button>
        </div>
      </Dialog>
    );
  }
  if (confirm?.kind === 'transfer') {
    const { userId, name: who } = confirm;
    return (
      <Dialog title="Make owner" onClose={() => setConfirm(null)}>
        <p className="text-sm">{`${who} becomes the owner. You stay in the group as an admin.`}</p>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button disabled={act.isPending} onClick={() => act.mutate(() => api.request(`/conversations/${c.id}/transfer-owner`, { method: 'POST', body: { userId } }).then(() => setConfirm(null)))}>Make owner</Button>
        </div>
      </Dialog>
    );
  }
  if (confirm?.kind === 'remove') {
    const { userId, name: who } = confirm;
    return (
      <Dialog title="Remove member" onClose={() => setConfirm(null)}>
        <p className="text-sm">{`Remove ${who} from the group?`}</p>
        {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button>
          <Button disabled={act.isPending} onClick={() => act.mutate(() => api.request(`/conversations/${c.id}/members/${userId}`, { method: 'DELETE' }).then(() => setConfirm(null)))}>Remove</Button>
        </div>
      </Dialog>
    );
  }

  return (
    <aside aria-label="Group info" className="fixed inset-0 z-30 flex flex-col bg-background md:static md:z-auto md:w-[min(40%,420px)] md:shrink-0 md:border-l md:border-line">
      <div className="flex h-[59px] shrink-0 items-center gap-6 bg-surface px-5">
        <button type="button" aria-label="Close" className={iconButton} onClick={onClose}>
          <X aria-hidden className="h-5 w-5" />
        </button>
        <h2 className="text-base font-medium">Group info</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col items-center px-6 pt-6 pb-6">
          <PhotoEditor name={c.name ?? 'Group'} photoKey={c.avatarKey} canEdit={canManageGroup} label="group photo" onSave={(key) => (setError(null), patch({ avatarKey: key }).then(refresh))} />
          <div className="mt-4 flex w-full items-center justify-center gap-2">
            {renaming && canManageGroup ? (
              <form
                className="flex w-full items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!nameChanged) return;
                  setError(null);
                  act.mutate(() => patch({ name: name.trim() }).then(() => setRenaming(false)));
                }}
              >
                <div className="flex-1">
                  <label htmlFor={`group-name-${c.id}`} className="mb-1 block text-sm text-ink-2">
                    Group name
                  </label>
                  <Input placeholder="Enter a name" id={`group-name-${c.id}`} autoFocus value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
                </div>
                <Button type="submit" size="sm" disabled={!nameChanged || act.isPending}>
                  Save name
                </Button>
              </form>
            ) : (
              <>
                <h3 className="min-w-0 break-words text-center text-[22px] leading-7 text-ink">{c.name ?? 'Group'}</h3>
                {canManageGroup && (
                  <button type="button" aria-label="Edit group name" className={iconButton} onClick={() => setRenaming(true)}>
                    <Pencil aria-hidden className="h-5 w-5" />
                  </button>
                )}
              </>
            )}
          </div>
          {c.project?.teamName && <p className="mt-1 text-[14px] text-muted-foreground">{c.project.teamName}</p>}
          <p className="mt-1 text-base text-muted-foreground">{`Group · ${c.members.length} members`}</p>
        </div>
        <div className="border-t-8 border-surface px-6 py-4">
          {describing && canManageGroup ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!descriptionChanged) return;
                setError(null);
                act.mutate(() => patch({ description: description.trim() }).then(() => setDescribing(false)));
              }}
            >
              <label htmlFor={`group-description-${c.id}`} className="mb-1 block text-sm text-ink-2">
                Group description
              </label>
              <textarea placeholder="Add a group description (optional)"
                id={`group-description-${c.id}`}
                autoFocus
                rows={3}
                value={description}
                maxLength={MAX_DESCRIPTION}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full resize-none rounded-md border border-line bg-background px-3 py-2 text-[14px] focus-visible:outline-2 focus-visible:outline-ring"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">{`${description.length}/${MAX_DESCRIPTION}`}</span>
                <div className="flex gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => (setDescription(c.description ?? ''), setDescribing(false))}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={!descriptionChanged || act.isPending}>
                    Save description
                  </Button>
                </div>
              </div>
            </form>
          ) : (
            <div className="flex items-start gap-2">
              <p className="min-h-6 flex-1 whitespace-pre-wrap break-words text-[14px] text-ink-2">{c.description?.trim() ? c.description : canManageGroup ? 'Add group description' : 'No group description'}</p>
              {canManageGroup && (
                <button type="button" aria-label="Edit group description" className={iconButton} onClick={() => (setDescription(c.description ?? ''), setDescribing(true))}>
                  <Pencil aria-hidden className="h-5 w-5" />
                </button>
              )}
            </div>
          )}
        </div>
        <section aria-label="Members" className="border-t-8 border-surface py-3">
          <h3 className="px-6 pb-2 text-[14px] text-muted-foreground">{`${c.members.length} members`}</h3>
          {canAdd && (
            <div className="px-3">
              <button type="button" aria-expanded={adding} className="flex w-full items-center gap-4 rounded px-3 py-2 text-left hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setAdding((v) => !v)}>
                <span aria-hidden className="flex h-[49px] w-[49px] shrink-0 items-center justify-center rounded-full bg-dark-bg text-white">
                  <UserPlus className="h-5 w-5" />
                </span>
                <span className="text-base">Add member</span>
              </button>
              {adding && <AddMemberPanel c={c} onClose={() => setAdding(false)} onAdded={refresh} />}
            </div>
          )}
          <ul>
            {people.map((m) => {
              const mine = m.userId === myId;
              return (
                <li key={m.userId} className="group flex items-center gap-1 px-3 hover:bg-surface">
                  <button type="button" aria-label={`Contact card for ${mine ? 'you' : m.fullName}`} className="flex min-w-0 flex-1 items-center gap-4 rounded px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-ring" onClick={() => setCard(m)}>
                    <Avatar name={m.fullName} photoKey={m.avatarKey} className="h-[49px] w-[49px] text-base" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-base">{mine ? 'You' : m.fullName}</span>
                      {m.designation && <span className="block truncate text-[14px] text-muted-foreground">{m.designation}</span>}
                    </span>
                    {ROLE_LABEL[m.role] && <span className="shrink-0 rounded bg-surface px-2 py-0.5 text-xs text-ink-2">{ROLE_LABEL[m.role]}</span>}
                  </button>
                  <MemberMenu name={m.fullName} actions={actionsFor(m)} />
                </li>
              );
            })}
          </ul>
        </section>
        {error && <p role="alert" className="px-6 pb-2 text-sm text-destructive">{error}</p>}
        {(c.type === 'GROUP' || canLeave) && (
          <div className="border-t-8 border-surface px-6 py-3">
            {isOwner && !lastOne && <p className="mb-2 text-sm text-ink-2">You are the owner. Make another member the owner before you can leave or delete this group.</p>}
            <button type="button" disabled={!canLeave} className="block w-full py-3 text-left text-base text-destructive focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50" onClick={() => (setError(null), setConfirm({ kind: 'leave' }))}>
              {lastOne ? 'Delete group' : 'Exit group'}
            </button>
            {canManageGroup && (
              <button type="button" disabled={act.isPending} className="block w-full py-3 text-left text-base text-destructive focus-visible:outline-2 focus-visible:outline-ring" onClick={() => (setError(null), act.mutate(() => patch({ isArchived: !c.isArchived })))}>
                {c.isArchived ? 'Restore group' : 'Archive group'}
              </button>
            )}
          </div>
        )}
      </div>
      {card && <ContactCard conversationId={c.id} m={card} mine={card.userId === myId} onClose={() => setCard(null)} />}
    </aside>
  );
}
