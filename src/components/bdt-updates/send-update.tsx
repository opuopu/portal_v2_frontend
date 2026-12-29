'use client';

import { useEffect, useId, useState } from 'react';
import { PackageCheck, Plus, Send, MessageSquareText, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { Input } from '@/components/ui/input';
import { ProofPicker } from '@/components/work/proof-picker';
import { ApiError } from '@/lib/api';
import { BDT_PROFILE_MIN, statusWord, useBdtUpdateProfiles, useSendBdtUpdate, type BdtKind, type BdtProfileHit, type BdtUpdate } from '@/lib/bdt-updates/api';
import { cn } from '@/lib/utils';
import { uploadProof } from '@/lib/work/proof';

// ADR 0123, 0124, 0125: BDT's send form, opened in a popup from the BDT updates list. One way: BDT writes, the profile's holder sends it to the client.

const TYPING_MS = 250;
const FIELD = 'grid gap-1.5 text-sm font-medium';
const NO_RECIPIENT = 'This profile has no holder or team leader yet.';
const MAX_LINKS = 10;
const WEB_LINK = /^https?:\/\/[^\s/?#]+\.\S+$/i;

type LinkDraft = { id: number; title: string; url: string };

/** ADR 0133: titled links. The round + adds a row, × removes one; empty rows are left out when sending. */
function LinksField({ rows, onChange }: { rows: LinkDraft[]; onChange: (rows: LinkDraft[]) => void }) {
  const set = (id: number, patch: Partial<LinkDraft>) => onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">Links (optional)</span>
        <button
          type="button"
          aria-label="Add a link"
          title="Add a link"
          disabled={rows.length >= MAX_LINKS}
          onClick={() => onChange([...rows, { id: Date.now(), title: '', url: '' }])}
          className="grid size-8 flex-none place-items-center rounded-full bg-primary text-primary-foreground hover:bg-brand-2 active:bg-brand-pressed disabled:opacity-50"
        >
          <Plus className="size-4" aria-hidden strokeWidth={2.5} />
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="text-[13px] text-ink-2">Add a Google Drive, Dropbox or any https:// link, each with a title.</p>
      ) : (
        <ul aria-label="Links" className="grid gap-3 sm:gap-2">
          {rows.map((r, i) => (
            <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_2rem] items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_2rem]">
              <Input maxLength={80} placeholder="Title, e.g. Logo files" aria-label={`Link ${i + 1} title`} value={r.title} onChange={(e) => set(r.id, { title: e.target.value })} />
              <Input
                type="url"
                maxLength={2000}
                placeholder="https://"
                aria-label={`Link ${i + 1}`}
                className="row-start-2 sm:row-start-auto"
                value={r.url}
                onChange={(e) => set(r.id, { url: e.target.value })}
              />
              <button
                type="button"
                aria-label={`Remove link ${i + 1}`}
                title="Remove"
                onClick={() => onChange(rows.filter((x) => x.id !== r.id))}
                className="row-span-2 grid size-8 place-items-center rounded-lg text-ink-3 hover:bg-[var(--chip-plain)] hover:text-late sm:row-span-1"
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** ADR 0124: WIP (amber) until the Sales person marks it done; then Sent or Delivered (green). */
export function UpdateStatusChip({ status, kind }: { status: BdtUpdate['status']; kind: BdtUpdate['kind'] }) {
  const word = statusWord({ status, kind });
  return <Chip tone={word === 'WIP' ? 'warn' : 'done'}>{word}</Chip>;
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

/** ADR 0125: the send form, opened by Send update on the BDT updates list. */
export function SendUpdateForm({ onSent, onCancel }: { onSent?: (u: BdtUpdate) => void; onCancel?: () => void }) {
  const [kind, setKind] = useState<BdtKind>('UPDATE');
  const [profile, setProfile] = useState<BdtProfileHit | null>(null);
  const [profileKey, setProfileKey] = useState(0);
  const [clientName, setClientName] = useState('');
  const [orderRef, setOrderRef] = useState('');
  const [amount, setAmount] = useState('');
  const [message, setMessage] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [links, setLinks] = useState<LinkDraft[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const send = useSendBdtUpdate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDone(null);
    const money = parseAmount(amount);
    const filled = links.filter((l) => l.title.trim() || l.url.trim());
    const badLink = filled.find((l) => !WEB_LINK.test(l.url.trim()));
    const missing = !profile
      ? 'Type the profile name and choose it from the suggestions.'
      : !profile.goesTo
        ? NO_RECIPIENT
        : !clientName.trim()
          ? 'Write the client name.'
          : money === 'bad'
            ? 'Enter the amount as a number, like 120 or 120.50.'
            : !message.trim()
              ? 'Write the message.'
              : badLink
                ? `Paste the full link${badLink.title.trim() ? ` for "${badLink.title.trim()}"` : ''}, starting with https://`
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
        links: filled.map((l) => ({ title: l.title.trim() || 'Link', url: l.url.trim() })),
      });
      setDone(`Sent to ${saved.to.name}.`);
      setProfile(null);
      setProfileKey((k) => k + 1);
      setClientName('');
      setOrderRef('');
      setAmount('');
      setMessage('');
      setFile(null);
      setLinks([]);
      onSent?.(saved);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Couldn't send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate aria-label="Send update" className="grid content-start gap-4">
      <p className="text-sm text-ink-2">Goes to whoever holds the profile now. They send it to the client.</p>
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
          <Input maxLength={100} placeholder="Optional" value={orderRef} onChange={(e) => setOrderRef(e.target.value)} />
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
      <LinksField rows={links} onChange={setLinks} />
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
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button type="button" size="lg" variant="outline" disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button type="submit" size="lg" disabled={busy}>
          <Send aria-hidden className="h-4 w-4" />
          {busy ? 'Sending…' : 'Send'}
        </Button>
      </div>
    </form>
  );
}
