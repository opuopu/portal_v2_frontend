'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { PackageCheck, Paperclip, Send, MessageSquareText } from 'lucide-react';
import { Pager } from '@/components/pager';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { Input } from '@/components/ui/input';
import { ProofPicker } from '@/components/work/proof-picker';
import { ApiError } from '@/lib/api';
import {
  BDT_PROFILE_MIN,
  KIND_LABEL,
  money,
  useBdtUpdateProfiles,
  useMyBdtUpdates,
  useSendBdtUpdate,
  type BdtKind,
  type BdtProfileHit,
  type BdtUpdate,
} from '@/lib/bdt-updates/api';
import { openAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';
import { niceWhen } from '@/lib/when';
import { uploadProof } from '@/lib/work/proof';
import { PageError, PageLoading } from '@/components/flow/admin/states';
import { EmptyState, PageHead } from '@/components/flow/parts';

// ADR 0123: BDT's Send update page and My updates. One way: BDT writes, the profile's holder sends it to the client.

const TYPING_MS = 250;
const FIELD = 'grid gap-1.5 text-sm font-medium';
const NO_RECIPIENT = 'This profile has no holder or team leader yet.';

/** To send (amber) or Sent (green). */
export function StatusChipBdt({ status }: { status: BdtUpdate['status'] }) {
  return status === 'SENT' ? <Chip tone="done">Sent</Chip> : <Chip tone="warn">To send</Chip>;
}

/** One update as a card: kind, client and profile, order, who it went to, when, and whether it was sent. */
export function UpdateCard({ u }: { u: BdtUpdate }) {
  return (
    <li className="rounded-lg border border-line bg-paper p-3">
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <b className="block truncate font-semibold">{u.clientName}</b>
          <small className="f-small block truncate">{[KIND_LABEL[u.kind], u.profile.name, u.orderRef, money(u.amount)].filter(Boolean).join(' · ')}</small>
        </span>
        <StatusChipBdt status={u.status} />
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm text-ink-2">{u.message}</p>
      <p className="mt-1.5 text-xs text-ink-2">
        {u.status === 'SENT' && u.sentBy ? `Sent by ${u.sentBy.name} · ${niceWhen(u.sentAt ?? u.createdAt)}` : `To ${u.to.name} · ${niceWhen(u.createdAt)}`}
      </p>
      {u.proof && (
        <button type="button" onClick={() => void openAttachment(u.proof!.key)} className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-link hover:underline">
          <Paperclip aria-hidden className="h-3.5 w-3.5" />
          Proof
        </button>
      )}
    </li>
  );
}

/** Profile name with suggestions; each says who holds it and where the update goes. */
function ProfileField({ id, value, onChange }: { id: string; value: BdtProfileHit | null; onChange: (p: BdtProfileHit | null) => void }) {
  const list = useId();
  const [text, setText] = useState(value?.name ?? '');
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const typed = text.trim();
  useEffect(() => {
    const t = window.setTimeout(() => setTerm(typed), TYPING_MS);
    return () => window.clearTimeout(t);
  }, [typed]);
  const search = useBdtUpdateProfiles(value ? '' : term);
  const asked = open && !value && typed.length >= BDT_PROFILE_MIN;
  const ready = asked && term === typed;
  const hits = ready ? (search.data ?? []) : [];
  const pick = (p: BdtProfileHit) => {
    setText(p.name);
    setOpen(false);
    onChange(p);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && asked) setOpen(false);
    else if (hits.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === 'Enter' && hits[at]) {
      e.preventDefault();
      pick(hits[at]);
    }
  };
  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={hits[at] ? `${list}-${at}` : undefined}
        autoComplete="off"
        maxLength={100}
        placeholder="Type the profile name"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
          setOpen(true);
          if (value) onChange(null);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={onKey}
      />
      {asked && (hits.length > 0 || (ready && !search.isPending)) && (
        <div className="absolute top-full left-0 z-20 mt-1 w-full rounded-lg border border-line bg-paper p-1">
          {hits.length === 0 ? (
            <p role="status" className="px-2.5 py-2 text-sm text-ink-2">
              {search.isError ? 'Could not search. Try again.' : 'No profile matches.'}
            </p>
          ) : (
            <ul id={list} role="listbox" aria-label="Profiles" className="max-h-72 overflow-y-auto">
              {hits.map((p, i) => (
                <li
                  key={p.id}
                  id={`${list}-${i}`}
                  role="option"
                  aria-selected={i === at}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setAt(i)}
                  onClick={() => pick(p)}
                  className={cn('cursor-pointer rounded-md px-2.5 py-2 text-sm', i === at && 'bg-subtle')}
                >
                  <span className="block font-medium [overflow-wrap:anywhere]">{p.name}</span>
                  <small className="f-small block">{[p.holder ? `Held by ${p.holder.name}` : 'Nobody holds it', p.team].filter(Boolean).join(' · ')}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Under the profile: who holds it now and who the update goes to. */
export function GoesTo({ p }: { p: BdtProfileHit }) {
  return (
    <div className="mt-1.5 grid gap-0.5 text-[13px]" aria-live="polite">
      <span className="text-ink-2">{p.holder ? `Held by ${p.holder.name}` : 'Nobody holds it now'}</span>
      {p.goesTo ? (
        <span className="font-medium text-pine">{`Goes to ${p.goesTo.name}${p.team ? ` · ${p.team}` : ''}`}</span>
      ) : (
        <span role="alert" className="font-medium text-late">
          {NO_RECIPIENT}
        </span>
      )}
    </div>
  );
}

const parseAmount = (raw: string): number | null | 'bad' => {
  const t = raw.replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 'bad';
};

/** The two big choices at the top of the form. */
function KindChoice({ value, onChange }: { value: BdtKind; onChange: (k: BdtKind) => void }) {
  const options: { value: BdtKind; label: string; text: string; icon: typeof Send }[] = [
    { value: 'UPDATE', label: 'Update', text: 'News or a question for the client', icon: MessageSquareText },
    { value: 'DELIVERY', label: 'Delivery', text: 'The finished work to deliver', icon: PackageCheck },
  ];
  return (
    <div role="group" aria-label="What are you sending?" className="grid grid-cols-2 gap-2.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex items-center gap-3 rounded-lg border px-3.5 py-3 text-left focus-visible:outline-[3px] focus-visible:outline-amber',
              on ? 'border-accent-bar bg-mint text-pine' : 'border-line bg-paper text-ink hover:bg-subtle',
            )}
          >
            <o.icon aria-hidden className="h-6 w-6 shrink-0" strokeWidth={1.8} />
            <span className="min-w-0">
              <b className="block text-[15px] font-semibold">{o.label}</b>
              <small className="block text-xs text-ink-2">{o.text}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** /send-update */
export function SendUpdatePage() {
  const [kind, setKind] = useState<BdtKind>('UPDATE');
  const [profile, setProfile] = useState<BdtProfileHit | null>(null);
  const [profileKey, setProfileKey] = useState(0);
  const [clientName, setClientName] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = useSendBdtUpdate();
  const recent = useMyBdtUpdates(1, 6);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    const money = parseAmount(amount);
    const missing = !profile
      ? 'Type the profile name and choose it from the suggestions.'
      : !profile.goesTo
        ? NO_RECIPIENT
        : !clientName.trim()
          ? 'Write the client name.'
          : !orderRef.trim()
            ? 'Write the Order ID.'
            : money === 'bad'
              ? 'Enter the amount as a number, like 120 or 120.50.'
              : !message.trim()
                ? 'Write the message.'
                : null;
    if (missing || !profile || money === 'bad') return setError(missing);
    setError(null);
    setBusy(true);
    try {
      const uploaded = file ? await uploadProof(file, 'BDT_UPDATE_FILE') : null;
      const saved = await send.mutateAsync({
        kind,
        profileId: profile.id,
        clientName: clientName.trim(),
        orderRef: orderRef.trim(),
        amount: money,
        message: message.trim(),
        file: uploaded,
      });
      setDone(`Sent to ${saved.to.name}.`);
      setProfile(null);
      setProfileKey((k) => k + 1);
      setClientName('');
      setOrderRef('');
      setAmount('');
      setMessage('');
      setFile(null);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Couldn't send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const rows = recent.data?.data ?? [];
  return (
    <div>
      <PageHead title="Send update" sub="Goes to whoever holds the profile now. They send it to the client." />
      <div className="grid gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_340px]">
        <form onSubmit={(e) => void submit(e)} noValidate aria-label="Send update" className="grid content-start gap-4 rounded-lg border border-line bg-paper p-4">
          <KindChoice value={kind} onChange={setKind} />
          <div className={FIELD}>
            <label htmlFor="bdt-profile">Profile</label>
            <ProfileField key={profileKey} id="bdt-profile" value={profile} onChange={setProfile} />
            {profile && <GoesTo p={profile} />}
          </div>
          <div className="grid gap-3 min-[700px]:grid-cols-3">
            <label className={FIELD}>
              Client name
              <Input maxLength={200} value={clientName} onChange={(e) => setClientName(e.target.value)} />
            </label>
            <label className={FIELD}>
              Order ID
              <Input maxLength={100} value={orderRef} onChange={(e) => setOrderRef(e.target.value)} />
            </label>
            <label className={FIELD}>
              Amount ($)
              <Input inputMode="decimal" maxLength={20} placeholder="Optional" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
          </div>
          <label className={FIELD}>
            Message
            <textarea
              rows={6}
              maxLength={5000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={kind === 'DELIVERY' ? 'What is delivered, and anything the client should know' : 'What the client should hear'}
              className="w-full rounded-md border border-line bg-paper px-3 py-2 text-sm font-normal focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            />
          </label>
          <div className={FIELD}>
            <span>File (optional)</span>
            <ProofPicker file={file} onChange={setFile} label="File (optional)" />
          </div>
          {error && (
            <p role="alert" className="text-sm text-late">
              {error}
            </p>
          )}
          {done && (
            <p role="status" className="text-sm font-medium text-pine">
              {done}
            </p>
          )}
          <div className="flex justify-end">
            <Button type="submit" size="lg" disabled={busy}>
              <Send aria-hidden className="h-4 w-4" />
              {busy ? 'Sending…' : 'Send'}
            </Button>
          </div>
        </form>
        <section aria-label="My recent updates" className="grid content-start gap-2.5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-base font-semibold">My recent updates</h2>
            <Link href="/my-updates" className="text-sm font-medium text-link hover:underline">
              See all
            </Link>
          </div>
          {recent.isPending ? (
            <PageLoading />
          ) : recent.isError ? (
            <PageError text="Your updates could not be loaded." onRetry={() => void recent.refetch()} />
          ) : rows.length === 0 ? (
            <EmptyState icon={Send} title="Nothing sent yet" text="Your updates show here with To send or Sent." />
          ) : (
            <ul className="grid gap-2.5">
              {rows.map((u) => (
                <UpdateCard key={u.id} u={u} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/** /my-updates: everything this person sent, newest first. */
export function MyUpdatesPage() {
  const [page, setPage] = useState(1);
  const list = useMyBdtUpdates(page, 20);
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  return (
    <div>
      <PageHead title="My updates" sub="To send until the holder sends it to the client, then Sent.">
        <Button asChild>
          <Link href="/send-update">
            <Send aria-hidden className="h-4 w-4" />
            Send update
          </Link>
        </Button>
      </PageHead>
      {list.isPending ? (
        <PageLoading />
      ) : list.isError ? (
        <PageError text="Your updates could not be loaded." onRetry={() => void list.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState page icon={Send} title="Nothing sent yet" text="Send an update and it shows here." />
      ) : (
        <ul className="grid gap-2.5 min-[800px]:grid-cols-2 min-[1200px]:grid-cols-3">
          {rows.map((u) => (
            <UpdateCard key={u.id} u={u} />
          ))}
        </ul>
      )}
      {meta && meta.totalPage > 1 && <Pager meta={meta} onPage={setPage} />}
    </div>
  );
}
