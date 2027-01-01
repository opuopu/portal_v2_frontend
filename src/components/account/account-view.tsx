'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/auth/field';
import { Switch } from '@/components/ui/controls';
import { FilterPills, PageHeader } from '@/components/ui/page';
import { ApiError, api as defaultApi, type ApiClient } from '@/lib/api';
import { passwordProblem } from '@/lib/auth/password';
import { useSession } from '@/lib/auth/session';
import { useAccess } from '@/lib/auth/access';
import { PhotoEditor } from '@/components/chat/avatar';
import { useMyPhoto, useSetMyPhoto } from '@/lib/chat/hooks';
import { currentDeviceKey, disablePush, enablePush, listDevices, pushState, removeDevice, type PushDevice, type PushState } from '@/lib/push';

type Result = { error?: string; ok?: string };

const tooMany = 'Too many attempts. Wait 15 minutes, then try again.';

function ChangePassword({ client }: { client: ApiClient }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [result, setResult] = useState<Result>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const problem = !current
      ? 'Enter your current password.'
      : (passwordProblem(next) ?? (next !== confirm ? 'The two new passwords are not the same.' : null));
    if (problem) return setResult({ error: problem });
    setBusy(true);
    setResult({});
    try {
      const data = await client.request<{ accessToken: string }>('/auth/password/change', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
      });
      // Every other session was ended; this one continues on the new token.
      client.setAccessToken(data.accessToken);
      setCurrent('');
      setNext('');
      setConfirm('');
      setResult({ ok: 'Password changed. You were logged out on every other device.' });
    } catch (err) {
      setResult({
        error:
          err instanceof ApiError && err.status === 429
            ? tooMany
            : err instanceof ApiError && err.status === 400
              ? err.errorSources[0]?.message ?? err.message
              : 'Could not change the password. Check your connection and try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3" noValidate aria-labelledby="pw-heading">
      <h2 id="pw-heading">Change password</h2>
      <div className="space-y-4 rounded-xl bg-paper shadow-card p-5">
      <Field id="current-password" label="Current password" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
      <Field id="new-password" label="New password" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
      <Field id="confirm-password" label="Type the new password again" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={result.error} />
      {result.ok && <p role="status" className="text-sm text-ink-2">{result.ok}</p>}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : 'Change password'}
      </Button>
      </div>
    </form>
  );
}

function ChangeEmail({ client }: { client: ApiClient }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [result, setResult] = useState<Result>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setResult({ error: 'Enter a valid email address.' });
    if (!password) return setResult({ error: 'Enter your current password to confirm.' });
    setBusy(true);
    setResult({});
    try {
      await client.request('/auth/email-change/request', {
        method: 'POST',
        body: { newEmail: email.trim(), currentPassword: password },
      });
      setPassword('');
      setResult({ ok: `We sent a link to ${email.trim()}. Open it within 24 hours to finish. Your email stays the same until then.` });
      setEmail('');
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setResult({
        error:
          status === 429
            ? tooMany
            : status === 409
              ? 'That email is already used by someone else.'
              : status === 502
                ? 'We could not send the email. Try again in a few minutes.'
                : status === 400 && err instanceof Error
                  ? err.message
                  : 'Could not request the change. Check your connection and try again.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3" noValidate aria-labelledby="email-heading">
      <h2 id="email-heading">Change email</h2>
      <div className="space-y-4 rounded-xl bg-paper shadow-card p-5">
      <Field id="new-email" label="New email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field id="email-password" label="Current password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={result.error} />
      {result.ok && <p role="status" className="text-sm text-ink-2">{result.ok}</p>}
      <Button type="submit" disabled={busy}>
        {busy ? 'Sending…' : 'Send confirmation link'}
      </Button>
      </div>
    </form>
  );
}

/** The person's own profile photo, shown in chats (T-142). */
function ProfilePhoto({ name }: { name: string }) {
  const photo = useMyPhoto();
  const save = useSetMyPhoto();
  return (
    <section className="space-y-3" aria-labelledby="photo-heading">
      <h2 id="photo-heading">Profile photo</h2>
      <div className="flex items-center gap-5 rounded-xl bg-paper shadow-card p-5">
        <PhotoEditor name={name || '?'} photoKey={photo.data} canEdit={!photo.isLoading} onSave={(key) => save.mutateAsync(key)} className="h-20 w-20 text-2xl" label="photo" />
        <p className="text-sm text-ink-2">JPEG, PNG or WebP, up to 2 MB. It is cropped to a square.</p>
      </div>
    </section>
  );
}

export type MySettings = {
  showLastSeen: boolean;
  pushAllGroupMessages?: boolean;
  pushShowPreview?: boolean;
  notifySound?: boolean;
  notifyBrowser?: boolean;
  notifyPush?: boolean;
  openActivityOnLogin?: boolean;
  /** T-286: a Lead gets work notices silently unless this is on. */
  leadSoundAll?: boolean;
  /** On-screen notification: off shows "New message" instead of the text. */
  popupText?: boolean;
};
export const SETTINGS_KEY = ['account', 'settings'] as const;
export const DEVICES_KEY = ['push', 'devices'] as const;

export function useMySettings(client: ApiClient) {
  return useQuery({ queryKey: SETTINGS_KEY, queryFn: () => client.request<MySettings>('/users/me/settings') });
}

/** One setting as a row in a settings card: label and hint on the left, a checkbox on the right, saved at once. */
export function SettingRow({ id, label, hint, checked, disabled, onChange }: { id: string; label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <label htmlFor={id} className="min-w-0 text-sm font-medium text-ink">
        {label}
        {hint && <span className="mt-0.5 block text-xs font-normal text-ink-2">{hint}</span>}
      </label>
      <Switch id={id} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </div>
  );
}

/** A flat bordered card that holds setting rows, divided by hairlines. */
function SettingsCard({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      {title && <h3 className="px-1 font-display text-base font-semibold text-ink">{title}</h3>}
      <div className="divide-y divide-line rounded-xl bg-paper shadow-card">{children}</div>
    </div>
  );
}

const errorText = 'text-sm text-late-text';

/** "Show my last seen" (T-144). Hiding it also hides everyone else's from this person, as in WhatsApp. */
function Privacy({ client }: { client: ApiClient }) {
  const qc = useQueryClient();
  const settings = useMySettings(client);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (showLastSeen: boolean) => client.request<MySettings>('/users/me/privacy-settings', { method: 'PATCH', body: { showLastSeen } }),
    onSuccess: (data) => {
      setError(null);
      qc.setQueryData<MySettings>(SETTINGS_KEY, (old) => ({ ...(old ?? {}), ...data }));
      void qc.invalidateQueries({ queryKey: ['chat', 'presence'] });
    },
    onError: () => setError('Could not save the setting. Check your connection and try again.'),
  });
  return (
    <section className="space-y-3" aria-labelledby="privacy-heading">
      <h2 id="privacy-heading">Privacy</h2>
      <SettingsCard>
        <SettingRow
          id="show-last-seen"
          label="Show my last seen"
          hint="If you turn this off, you will not see other people's last seen either."
          checked={settings.data?.showLastSeen ?? true}
          disabled={!settings.isSuccess || save.isPending}
          onChange={(v) => save.mutate(v)}
        />
      </SettingsCard>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </section>
  );
}

const PUSH_TEXT: Record<PushState, string> = {
  unsupported: 'This browser cannot show notifications when the portal is closed.',
  'off-on-server': 'Notifications when the portal is closed are not set up on this portal yet.',
  denied: 'Notifications are blocked for this site. Allow them in the browser’s site settings, then try again.',
  on: 'On. This browser gets notifications even when the portal is closed.',
  off: 'Off. Turn it on to get notifications on this browser even when the portal is closed.',
};

const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'never');

type PushApi = { state: typeof pushState; enable: typeof enablePush; disable: typeof disablePush };

/** ADR 0043: the browsers that get Web Push, each with Remove. Removing this browser also unsubscribes it here. */
function Devices({ client, push }: { client: ApiClient; push: PushApi }) {
  const qc = useQueryClient();
  const devices = useQuery({ queryKey: DEVICES_KEY, queryFn: () => listDevices(client), retry: false });
  const here = useQuery({ queryKey: ['push', 'this-device'], queryFn: currentDeviceKey, retry: false });
  const remove = useMutation({
    mutationFn: async (d: PushDevice) => {
      if (here.data && d.key === here.data) await push.disable(client);
      else await removeDevice(client, d.id);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: DEVICES_KEY });
      void qc.invalidateQueries({ queryKey: ['account', 'push-state'] });
    },
  });
  const rows = devices.data ?? [];
  return (
    <div className="space-y-1.5">
      <h3 className="px-1 font-display text-base font-semibold text-ink">Devices receiving notifications</h3>
      {devices.isError ? (
        <p role="alert" className={errorText}>
          Could not load your devices.
        </p>
      ) : rows.length === 0 ? (
        <p className="px-1 text-sm text-ink-2">{devices.isLoading ? 'Loading…' : 'No devices yet. Turn on notifications on a browser to add it here.'}</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl bg-paper shadow-card">
          {rows.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm text-ink">
                  {d.browser}
                  {here.data === d.key && <span className="text-ink-2"> (this browser)</span>}
                </p>
                <p className="text-xs text-ink-2">
                  Added {shortDate(d.createdAt)}, last used {shortDate(d.lastUsedAt)}
                </p>
              </div>
              <Button type="button" size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(d)} aria-label={`Remove ${d.browser}`}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {remove.isError && (
        <p role="alert" className={errorText}>
          Could not remove the device. Try again.
        </p>
      )}
    </div>
  );
}

/** Notifications (ADR 0029, 0037, 0043): this browser, the switches that apply everywhere, and the devices. */
export function Notifications({ client, push = { state: pushState, enable: enablePush, disable: disablePush } }: { client: ApiClient; push?: PushApi }) {
  const qc = useQueryClient();
  const settings = useMySettings(client);
  const state = useQuery({ queryKey: ['account', 'push-state'], queryFn: () => push.state(client), retry: false });
  const [error, setError] = useState<string | null>(null);
  const toggle = useMutation({
    mutationFn: async (on: boolean) => (on ? push.enable(client) : push.disable(client).then(() => 'off' as const)),
    onSuccess: (s) => {
      setError(null);
      qc.setQueryData(['account', 'push-state'], s);
      void qc.invalidateQueries({ queryKey: DEVICES_KEY });
      void qc.invalidateQueries({ queryKey: ['push', 'this-device'] });
    },
    onError: () => setError('Could not change notifications on this browser. Try again.'),
  });
  const save = useMutation({
    mutationFn: (body: Partial<MySettings>) => client.request<MySettings>('/users/me/notification-settings', { method: 'PATCH', body }),
    onSuccess: (data) => {
      setError(null);
      qc.setQueryData<MySettings>(SETTINGS_KEY, (old) => ({ ...(old ?? { showLastSeen: true }), ...data }));
    },
    onError: () => setError('Could not save the setting. Check your connection and try again.'),
  });
  // T-286: only a Lead (Head of a team, the server's isTeamLead flag) sees "Play sound for every notification".
  const isTeamLead = useAccess().data?.capabilities?.isTeamLead === true;
  const showLeadSound = typeof settings.data?.leadSoundAll === 'boolean' && isTeamLead;
  const s = state.data;
  const canToggle = s === 'on' || s === 'off';
  const ready = settings.isSuccess && !save.isPending;
  const row = (id: string, key: keyof MySettings, label: string, hint: string, fallback: boolean) => (
    <SettingRow id={id} label={label} hint={hint} checked={(settings.data?.[key] as boolean | undefined) ?? fallback} disabled={!ready} onChange={(v) => save.mutate({ [key]: v })} />
  );
  return (
    <section className="space-y-3" aria-labelledby="notifications-heading">
      <h2 id="notifications-heading">Notifications</h2>
      <div className="space-y-2 rounded-xl bg-paper shadow-card px-4 py-3">
        <h3 className="text-sm font-medium text-ink">This browser</h3>
        <p role="status" className="text-sm text-ink-2">
          {s ? PUSH_TEXT[s] : state.isError ? 'Could not check notifications on this browser.' : 'Checking…'}
        </p>
        {canToggle && (
          <Button type="button" size="sm" variant={s === 'on' ? 'outline' : 'default'} disabled={toggle.isPending} onClick={() => toggle.mutate(s === 'off')}>
            {s === 'on' ? 'Turn off on this browser' : 'Turn on'}
          </Button>
        )}
      </div>
      <SettingsCard title="Alerts">
        {row('notify-sound', 'notifySound', 'Play a sound for new notifications', 'A short sound for messages, meetings, issues and new projects while the portal is open.', true)}
        {row('popup-text', 'popupText', 'Show message text in pop-ups', 'Off: the pop-up says “New message” instead of the text, for a shared screen.', true)}
        {row('notify-browser', 'notifyBrowser', 'Browser notifications while the portal is open', 'A pop-up when the portal is in a background tab. Quick updates and label changes never pop up.', true)}
        {row('notify-push', 'notifyPush', 'Notifications when the portal is closed', 'Web push to every device listed below. Muted projects never send one.', true)}
        {showLeadSound && row('lead-sound-all', 'leadSoundAll', 'Play sound for every notification', 'For team Leads. Off: work notices add to the count without a sound. Escalations always play.', false)}
        {row('open-activity', 'openActivityOnLogin', 'Open Activity when I log in', 'Start on the Activity page instead of My Work.', false)}
      </SettingsCard>
      <SettingsCard title="Chat">
        {row('push-all-groups', 'pushAllGroupMessages', 'Notify me for all group messages', 'Off: only mentions and @all. Muted chats stay quiet except for mentions.', false)}
        {row('push-preview', 'pushShowPreview', 'Show message preview', 'Off: the notification says “New message” without the sender or the text.', true)}
      </SettingsCard>
      <Devices client={client} push={push} />
      <p className="text-sm text-ink-2">
        On iPhone and iPad, notifications work only after you add the portal to the Home Screen (Share, then Add to Home Screen; iOS 16.4 or later) and turn them on from there.
      </p>
      {error && (
        <p role="alert" className={errorText}>
          {error}
        </p>
      )}
    </section>
  );
}

/** ADR 0037: Super Admin sets how long an item may stay New before its Lead and Manager are alerted. */
export function WaitingThreshold({ client }: { client: ApiClient }) {
  const qc = useQueryClient();
  const current = useQuery({ queryKey: ['admin', 'waiting-hours'], queryFn: () => client.request<{ hours: number }>('/notifications/settings/waiting') });
  const [draft, setDraft] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const save = useMutation({
    mutationFn: (hours: number) => client.request<{ hours: number }>('/notifications/settings/waiting', { method: 'PATCH', body: { hours } }),
    onSuccess: (data) => {
      qc.setQueryData(['admin', 'waiting-hours'], data);
      setDraft(null);
      setMessage({ text: 'Saved.', error: false });
    },
    onError: () => setMessage({ text: 'Could not save. Use a whole number from 1 to 72.', error: true }),
  });
  const value = draft ?? (current.data ? String(current.data.hours) : '');
  const hours = Number(value);
  const valid = Number.isInteger(hours) && hours >= 1 && hours <= 72;
  return (
    <section className="space-y-3" aria-labelledby="waiting-heading">
      <h2 id="waiting-heading">Waiting alert</h2>
      <div className="space-y-3 rounded-xl bg-paper shadow-card p-5">
      <p className="text-sm text-ink-2">When an update stays New this long, the receiving team&apos;s Lead and Manager get one alert.</p>
      <form
        className="flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) save.mutate(hours);
        }}
      >
        <div className="w-28">
          <Field
            id="waiting-hours"
            label="Hours"
            type="number"
            min={1}
            max={72}
            step={1}
            value={value}
            disabled={current.isLoading}
            onChange={(e) => {
              setDraft(e.target.value);
              setMessage(null);
            }}
          />
        </div>
        <Button type="submit" variant="outline" disabled={!valid || save.isPending || draft === null}>
          Save
        </Button>
      </form>
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={message.error ? errorText : 'text-sm text-ink-2'}>
          {message.text}
        </p>
      )}
      </div>
    </section>
  );
}

type AccountTab = 'profile' | 'password' | 'notifications';

/** ADR 0139: the Super Admin changes their own name here (others ask the Super Admin, ADR 0102). */
function EditOwnName({ client, id, name, onClose, onSaved }: { client: ApiClient; id: string; name: string; onClose: () => void; onSaved: (name: string) => void }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(name);
  const next = value.trim().replace(/\s+/g, ' ');
  const save = useMutation({
    mutationFn: () => client.request(`/users/${id}`, { method: 'PATCH', body: { fullName: next } }),
    onSuccess: () => {
      onSaved(next);
      void queryClient.invalidateQueries();
      onClose();
    },
  });
  return (
    <Dialog title="Edit your name" onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (next && next !== name && !save.isPending) save.mutate();
        }}
      >
        <Input aria-label="Your name" value={value} maxLength={200} autoComplete="off" autoFocus onChange={(e) => setValue(e.target.value)} />
        {save.isError && (
          <p role="alert" className="text-sm text-late-text">
            {save.error instanceof ApiError ? (save.error.errorSources[0]?.message ?? save.error.message) : 'Could not reach the server. Check your connection and try again.'}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!next || next === name || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function AccountView({ client = defaultApi }: { client?: ApiClient }) {
  const { user, renamed } = useSession();
  const [tab, setTab] = useState<AccountTab>('profile');
  const [editingName, setEditingName] = useState(false);
  const superAdmin = useAccess().data?.systemRole === 'SUPER_ADMIN';
  const rows: [string, string | null | undefined][] = [
    ['Employee ID', user?.employeeId],
    ['Name', user?.name],
    ['Designation', user?.designation],
    ['Team', user?.teamName],
    ['Department', user?.departmentName],
  ];
  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader title="Account" subtitle="Your details, photo, privacy, notifications and sign-in." />
      <FilterPills<AccountTab>
        line
        label="Account sections"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'profile', label: 'Profile' },
          { value: 'password', label: 'Password' },
          { value: 'notifications', label: 'Notifications' },
        ]}
      />
      {tab === 'profile' && (
        <div className="grid items-start gap-x-6 gap-y-8 lg:grid-cols-2">
          <section className="space-y-3" aria-labelledby="details-heading">
            <h2 id="details-heading">Your details</h2>
            <dl className="space-y-3 rounded-xl bg-paper p-5 text-sm shadow-card">
              {rows.map(([label, value]) => (
                <div key={label} className="flex gap-4">
                  <dt className="w-28 shrink-0 text-ink-2">{label}</dt>
                  <dd className={value ? 'min-w-0 font-medium break-words text-ink' : 'min-w-0 text-ink-2'}>{value || 'Not set'}</dd>
                  {label === 'Name' && superAdmin && user && (
                    <button type="button" onClick={() => setEditingName(true)} className="ml-auto shrink-0 text-sm font-medium text-brand hover:underline">
                      Edit
                    </button>
                  )}
                </div>
              ))}
            </dl>
          </section>
          {editingName && user && <EditOwnName client={client} id={user.id} name={user.name} onClose={() => setEditingName(false)} onSaved={(n) => renamed?.(n)} />}
          <ProfilePhoto name={user?.name ?? ''} />
          <Privacy client={client} />
          <ChangeEmail client={client} />
        </div>
      )}
      {tab === 'password' && <ChangePassword client={client} />}
      {tab === 'notifications' && (
        <div className="flex flex-col gap-8">
          <Notifications client={client} />
          {superAdmin && <WaitingThreshold client={client} />}
        </div>
      )}
    </div>
  );
}
