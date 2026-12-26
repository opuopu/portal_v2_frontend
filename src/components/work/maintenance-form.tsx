'use client';

import { useEffect, useRef, useState } from 'react';
import { FileText, X } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { Dialog } from '@/components/ui/dialog';
import { buttonVariants } from '@/components/ui/button';
import { UPLOAD_ACCEPT } from '@/lib/files/prepare';
import { filterFiles } from '@/components/work/work-composer';
import { uploadAttachment } from '@/lib/update-sheet/files';
import { cn } from '@/lib/utils';

// ADR 0040: a Sales user adds a maintenance project by hand; ADR 0126: the Super Admin too, with the same form.

type Opt = { id: string; name: string };
/** ADR 0126: for the Super Admin the label also names the Sales team and the holder. */
type Options = {
  profiles: (Opt & { label?: string })[];
  teams: Opt[];
  /** ADR 0127: whether a name the portal does not have can be added, and the Sales team it goes to (none for the Super Admin). */
  newProfile?: { allowed: boolean; teamName: string | null };
};
type Hit = { id: string; name: string; tab: string };
type Lookup = { matches: Hit[]; existing: Hit | null };

const FIELD = 'w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-ink placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 aria-[invalid=true]:border-chip-danger-ink';
const LABEL = 'flex flex-col gap-1 text-sm text-ink';
const CANCEL_BTN = buttonVariants({ variant: 'outline' });
const SAVE_BTN = buttonVariants();

const TAB_LABEL: Record<string, string> = { OPEN: 'Open', WIP: 'WIP', MAINTENANCE: 'Maintenance', DELIVERED: 'Delivered' };
const tabLabel = (t: string) => TAB_LABEL[t] ?? t;

const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

/** ADR 0127: the note under a profile name typed in the form. */
export const newProfileNote = (teamName: string | null) =>
  teamName ? `New profile · will be added to your team, ${teamName}` : 'New profile · no team yet; set it later on Profiles';

/**
 * ADR 0127: the Profile field is a search over the caller's profiles. When no profile has exactly the typed name, it
 * offers to add that name as a new profile (no KAM check).
 */
function ProfilePicker({
  options,
  profileId,
  newName,
  invalid,
  onPick,
  onNew,
  onClear,
}: {
  options: Options | null;
  profileId: string;
  newName: string;
  invalid: boolean;
  onPick: (id: string) => void;
  onNew: (name: string) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState('');
  const picked = profileId ? options?.profiles.find((p) => p.id === profileId) : undefined;
  if (picked || newName) {
    const note = picked ? (picked.label && picked.label !== picked.name ? picked.label.split(' · ').slice(1).join(' · ') : '') : newProfileNote(options?.newProfile?.teamName ?? null);
    return (
      <div aria-label="Chosen profile" className="flex items-start gap-3 rounded-lg border border-line bg-paper px-3 py-2">
        <div className="min-w-0">
          <p className="font-medium text-ink [overflow-wrap:anywhere]">{picked ? picked.name : newName}</p>
          {note && <p className="text-xs text-ink-2">{note}</p>}
        </div>
        <button
          type="button"
          onClick={() => {
            setQuery('');
            onClear();
          }}
          className="ml-auto shrink-0 text-sm text-link hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          Change
        </button>
      </div>
    );
  }
  const typed = query.trim().replace(/\s+/g, ' ');
  const list = options?.profiles ?? [];
  const hits = typed ? list.filter((p) => (p.label ?? p.name).toLowerCase().includes(typed.toLowerCase())).slice(0, 8) : list.slice(0, 8);
  const exact = !!typed && list.some((p) => sameName(p.name, typed));
  const canAdd = !!typed && !exact && !!options?.newProfile?.allowed;
  return (
    <>
      <input
        id="mf-profile"
        className={FIELD}
        value={query}
        autoComplete="off"
        placeholder={options ? 'Search profiles' : 'Loading…'}
        aria-invalid={invalid}
        onChange={(e) => setQuery(e.target.value)}
      />
      {(hits.length > 0 || canAdd) && (
        <ul aria-label="Profiles" className="mt-1 flex max-h-48 flex-col overflow-y-auto rounded-lg border border-line bg-paper">
          {hits.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p.id)} className="w-full px-3 py-2 text-left text-sm text-ink hover:bg-subtle focus-visible:outline-2 focus-visible:outline-ring">
                {p.label ?? p.name}
              </button>
            </li>
          ))}
          {canAdd && (
            <li className="border-t border-line">
              {hits.length === 0 && <p className="px-3 pt-2 text-sm text-ink-2">No profile called “{typed}” in the portal.</p>}
              <button type="button" onClick={() => onNew(typed)} className="w-full px-3 py-2 text-left text-sm font-medium text-link hover:bg-subtle focus-visible:outline-2 focus-visible:outline-ring">
                + Add “{typed}” as a new profile
              </button>
            </li>
          )}
        </ul>
      )}
    </>
  );
}

function Err({ id, text }: { id: string; text: string }) {
  if (!text) return null;
  return (
    <p id={id} role="alert" className="text-sm text-chip-danger-ink">
      {text}
    </p>
  );
}

export function MaintenanceForm({ onClose, onOpen, onCreated }: { onClose: () => void; onOpen: (id: string, name: string) => void; onCreated: (id: string) => void }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [clientUserId, setClientUserId] = useState('');
  const [profileId, setProfileId] = useState('');
  const [newName, setNewName] = useState('');
  const [teamId, setTeamId] = useState('');
  const [body, setBody] = useState('');
  const [value, setValue] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [lookupRaw, setLookup] = useState<Lookup | null>(null);
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [fileError, setFileError] = useState('');
  const [error, setError] = useState('');
  const pick = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    api
      .request<Options>('/work/maintenance/options')
      .then((o) => live && setOptions(o))
      .catch(() => live && setOptionsFailed(true));
    return () => {
      live = false;
    };
  }, []);

  // Live suggestions, 250 ms after the last keystroke. An empty box shows none.
  const id = clientUserId.trim();
  const lookup = id ? lookupRaw : null;
  useEffect(() => {
    if (!id) return;
    let live = true;
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ clientUserId: id });
      if (profileId) qs.set('profileId', profileId);
      api
        .request<Lookup>(`/work/maintenance/lookup?${qs.toString()}`)
        .then((r) => live && setLookup(r))
        .catch(() => live && setLookup(null));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [id, profileId, nonce]);

  const existing = id ? (lookup?.existing ?? null) : null;
  const matches = id ? (lookup?.matches ?? []) : [];
  const amount = value.trim();
  const amountBad = amount !== '' && !/^\d+$/.test(amount);
  const missing = {
    id: !id,
    profile: !profileId && !newName,
    team: !teamId,
    body: body.trim() === '' && files.length === 0,
  };

  const add = async (list: File[]) => {
    const { ok } = await filterFiles(list);
    setFileError('');
    if (ok.length) setFiles((f) => [...f, ...ok].slice(0, 10));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (busy || existing || amountBad || Object.values(missing).some(Boolean)) return;
    setBusy(true);
    setError('');
    try {
      const attachments = [];
      for (const f of files) {
        const key = await uploadAttachment(f, 'WORK_ATTACHMENT');
        attachments.push({ key, name: f.name, contentType: f.type, size: f.size });
      }
      const r = await api.request<{ projectId: string }>('/work/maintenance', {
        method: 'POST',
        body: { clientUserId: id, ...(newName ? { newProfileName: newName } : { profileId }), teamId, body: body.trim(), attachments, ...(amount ? { totalValue: Number(amount) } : {}) },
      });
      onCreated(r.projectId);
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) {
        setNonce((n) => n + 1);
        // ADR 0127: a member not on shift is told to start it; a clash shows as "already exists" below.
        if (newName && err.message && !/already exists/i.test(err.message)) setError(err.message);
      } else if (err instanceof ApiError && newName && (err.status === 403 || err.status === 422) && err.message) setError(err.message);
      else setError("Couldn't save. Try again.");
    }
  };

  return (
    <Dialog title="Add maintenance project" onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
        <div className={LABEL}>
          <label htmlFor="mf-client">Client User ID</label>
          <input placeholder="e.g. 10482" id="mf-client" className={FIELD} value={clientUserId} autoComplete="off" aria-invalid={tried && missing.id} onChange={(e) => setClientUserId(e.target.value)} />
          {tried && missing.id && <Err id="mf-client-err" text="Enter the Client User ID." />}
          {matches.length > 0 && (
            <ul aria-label="Matching projects" className="mt-1 flex max-h-40 flex-col overflow-y-auto rounded-lg border border-line bg-paper">
              {matches.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(m.id, m.name)}
                    className="w-full px-3 py-2 text-left text-sm text-ink hover:bg-subtle focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {m.name} · {tabLabel(m.tab)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={LABEL}>
          <label htmlFor="mf-profile">Profile</label>
          <ProfilePicker
            options={options}
            profileId={profileId}
            newName={newName}
            invalid={tried && missing.profile}
            onPick={(pid) => {
              setNewName('');
              setProfileId(pid);
            }}
            onNew={(name) => {
              setProfileId('');
              setNewName(name);
            }}
            onClear={() => {
              setProfileId('');
              setNewName('');
            }}
          />
          {tried && missing.profile && <Err id="mf-profile-err" text="Choose a profile." />}
        </div>
        <div className={LABEL}>
          <label htmlFor="mf-team">Operation team</label>
          <select id="mf-team" className={FIELD} value={teamId} aria-invalid={tried && missing.team} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">{options ? 'Choose a team' : 'Loading…'}</option>
            {options?.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          {tried && missing.team && <Err id="mf-team-err" text="Choose an Operation team." />}
          {optionsFailed && <Err id="mf-options-err" text="The profiles and teams could not be loaded. Close and try again." />}
        </div>
        <div className={LABEL}>
          <label htmlFor="mf-body">First message</label>
          <textarea placeholder="Write the client message" id="mf-body" className={FIELD} rows={4} maxLength={5000} value={body} aria-invalid={tried && missing.body} onChange={(e) => setBody(e.target.value)} />
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              void add(Array.from(e.dataTransfer.files));
            }}
            className={cn(
              'flex flex-wrap items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-sm text-ink-2',
              over ? 'border-ink bg-brand-soft' : 'border-line',
            )}
          >
            <span>
              Drop images or PDFs here, or{' '}
              <button type="button" className="font-medium text-ink underline focus-visible:outline-2 focus-visible:outline-ring" onClick={() => pick.current?.click()}>
                choose files
              </button>
            </span>
            <input
              ref={pick}
              type="file"
              multiple
              hidden
              aria-label="Choose files"
              accept={UPLOAD_ACCEPT}
              onChange={(e) => {
                void add(Array.from(e.target.files ?? []));
                e.target.value = '';
              }}
            />
            {files.map((f, i) => (
              <span key={`${f.name}-${i}`} className="inline-flex items-center gap-1 rounded-full bg-subtle px-2 py-1 text-xs text-ink">
                <FileText aria-hidden className="h-3 w-3" />
                {f.name}
                <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles((l) => l.filter((_, j) => j !== i))}>
                  <X aria-hidden className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <Err id="mf-file-err" text={fileError} />
          {tried && missing.body && <Err id="mf-body-err" text="Write a message or attach a file." />}
        </div>
        <div className={LABEL}>
          <label htmlFor="mf-value">Total Project Value (optional, whole dollars)</label>
          <input placeholder="e.g. 5000 (optional)" id="mf-value" className={FIELD} inputMode="numeric" value={value} aria-invalid={amountBad} onChange={(e) => setValue(e.target.value)} />
          {amountBad && <Err id="mf-value-err" text="Use whole dollars, digits only." />}
        </div>
        <Err id="mf-error" text={error} />
        <div className="mt-1 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className={CANCEL_BTN}>
            Cancel
          </button>
          {existing ? (
            <button type="button" onClick={() => onOpen(existing.id, existing.name)} className={SAVE_BTN}>
              This project already exists · Open it
            </button>
          ) : (
            <button type="submit" disabled={busy} className={SAVE_BTN}>
              {busy ? 'Saving…' : 'Create'}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
