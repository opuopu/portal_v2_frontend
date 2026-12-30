'use client';

import { AiSettings } from '@/components/ai/ai-settings';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { BACK_TO_MORE, PageHeader } from '@/components/ui/page';
import { Field } from '@/components/auth/field';
import { ApiError, api as defaultApi, type ApiClient } from '@/lib/api';
import { useAccess, type Access } from '@/lib/auth/access';
import { featuresOf } from '@/lib/auth/features';
import { isForbidden } from '@/lib/ops/team';
import { SHIFT_KEY, TEXT, shiftHint, type ShiftTime } from '@/lib/shifts';
import { TicketHours, mayEditTicketHours, useTicketHours } from './ticket-hours';

// T-286 (ADR 0060 §5): Settings, section Shift times. Text is from docs/03-design/v4-ui-wording.md.

export const SHIFT_LIST_KEY = ['settings', 'shifts'] as const;

/** Super Admin and Managers of the Sales department: the server's canEditShifts flag. */
export const mayEditShifts = (a: Access | undefined): boolean => a?.capabilities?.canEditShifts === true;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const SAME_TIMES = 'Start and End cannot be the same time.';
// Sentences the server sends that are plain enough to show as they are.
const KNOWN = [/^A shift with this name already exists\. Use another name\.$/, /^Start and End cannot be the same time\.$/, /^Shift not found\. Reload and try again\.$/, /^You have view-only access\.$/];

/** The message for a refused save. Never technical text. */
export function shiftEditError(e: unknown): string {
  if (!(e instanceof ApiError)) return TEXT.noConnection;
  if (e.status === 429) return TEXT.tooMany;
  if (KNOWN.some((r) => r.test(e.message))) return e.message;
  if (e.status === 403) return TEXT.notAllowed;
  if (e.status === 400) return 'Check the name and the times, then try again.';
  return TEXT.unexpected;
}

type Draft = { name: string; startTime: string; endTime: string };
const EMPTY: Draft = { name: '', startTime: '', endTime: '' };

const draftProblem = (d: Draft): string | null => {
  const name = d.name.trim();
  if (!name) return 'Enter a name.';
  if (name.length > 60) return 'Use a name of 60 letters or fewer.';
  if (!HHMM.test(d.startTime) || !HHMM.test(d.endTime)) return 'Enter the start and end as hours and minutes, like 18:00.';
  if (d.startTime === d.endTime) return SAME_TIMES;
  return null;
};
/** An end earlier than the start means the shift ends the next day. */
const endsNextDay = (d: Pick<Draft, 'startTime' | 'endTime'>) => HHMM.test(d.startTime) && HHMM.test(d.endTime) && d.endTime < d.startTime;

function ShiftForm({ idPrefix, initial, busy, error, onSave, onCancel }: { idPrefix: string; initial: Draft; busy: boolean; error: string | null; onSave: (d: Draft) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState<Draft>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (key: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setDraft((d) => ({ ...d, [key]: e.target.value }));
    setProblem(null);
  };
  const shown = problem ?? error;
  return (
    <form
      className="space-y-3 px-4 py-3"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const p = draftProblem(draft);
        if (p) return setProblem(p);
        onSave({ name: draft.name.trim(), startTime: draft.startTime, endTime: draft.endTime });
      }}
    >
      <Field id={`${idPrefix}-name`} label="Name" maxLength={60} value={draft.name} onChange={set('name')} />
      <div className="grid grid-cols-2 gap-3">
        <Field id={`${idPrefix}-start`} label="Start" type="time" value={draft.startTime} onChange={set('startTime')} />
        <Field id={`${idPrefix}-end`} label="End" type="time" value={draft.endTime} onChange={set('endTime')} />
      </div>
      {endsNextDay(draft) && <p className="text-sm text-ink-2">This shift ends the next day.</p>}
      {shown && (
        <p role="alert" className="text-sm text-late-text">
          {shown}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          Save
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

/** The shift list with Add shift, edit and switch off. Rendered only for the people who may edit it. */
export function ShiftTimes({ client = defaultApi }: { client?: ApiClient }) {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: SHIFT_LIST_KEY, queryFn: () => client.request<ShiftTime[]>('/shifts?includeInactive=true') });
  // 'new' = the Add shift form is open; an id = that row is being edited.
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const done = () => {
    setOpen(null);
    setError(null);
    setRowError(null);
    setSaved(true);
    void qc.invalidateQueries({ queryKey: SHIFT_LIST_KEY });
    // Start shift and the shift card read the same list.
    void qc.invalidateQueries({ queryKey: SHIFT_KEY });
  };
  const save = useMutation({
    mutationFn: ({ id, body }: { id: string | null; body: Draft }) =>
      id ? client.request<ShiftTime>(`/shifts/${id}`, { method: 'PATCH', body }) : client.request<ShiftTime>('/shifts', { method: 'POST', body }),
    onSuccess: done,
    onError: (e) => setError(shiftEditError(e)),
  });
  const toggle = useMutation({
    mutationFn: (s: ShiftTime) => client.request<ShiftTime>(`/shifts/${s.id}`, { method: 'PATCH', body: { isActive: !s.isActive } }),
    onSuccess: done,
    onError: (e) => setRowError(shiftEditError(e)),
  });
  const start = (target: string | null) => {
    setOpen(target);
    setError(null);
    setRowError(null);
    setSaved(false);
  };
  const busy = save.isPending || toggle.isPending;
  const rows = list.data ?? [];

  return (
    <section className="space-y-3" aria-labelledby="shift-times-heading">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="shift-times-heading">Shift times</h2>
        <p className="text-sm text-ink-2">When each shift starts and ends</p>
      </div>
      {list.isError ? (
        <p role="alert" className="text-sm text-late-text">
          {TEXT.loadFailed}
        </p>
      ) : list.isLoading ? (
        <p className="text-sm text-ink-2">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-2">No shifts yet.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl bg-paper shadow-card">
          {rows.map((s) =>
            open === s.id ? (
              <li key={s.id}>
                <ShiftForm
                  idPrefix={`shift-${s.id}`}
                  initial={{ name: s.name, startTime: s.startTime, endTime: s.endTime }}
                  busy={busy}
                  error={error}
                  onCancel={() => start(null)}
                  onSave={(d) => {
                    // Send only what changed; the server refuses a request that changes nothing.
                    const body: Partial<Draft> = {};
                    if (d.name !== s.name) body.name = d.name;
                    if (d.startTime !== s.startTime) body.startTime = d.startTime;
                    if (d.endTime !== s.endTime) body.endTime = d.endTime;
                    if (Object.keys(body).length === 0) return start(null);
                    save.mutate({ id: s.id, body: body as Draft });
                  }}
                />
              </li>
            ) : (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                    {s.name}
                    {!s.isActive && <Chip>Off</Chip>}
                  </p>
                  <p className="text-xs text-ink-2">
                    {shiftHint(s)}
                    {endsNextDay(s) && ', ends the next day'}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => start(s.id)} aria-label={`Edit ${s.name}`}>
                    Edit
                  </Button>
                  <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => toggle.mutate(s)} aria-label={`${s.isActive ? 'Switch off' : 'Switch on'} ${s.name}`}>
                    {s.isActive ? 'Switch off' : 'Switch on'}
                  </Button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}
      {rowError && (
        <p role="alert" className="text-sm text-late-text">
          {rowError}
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-ink-2">
          Saved.
        </p>
      )}
      {open === 'new' ? (
        <div className="rounded-xl bg-paper shadow-card">
          <ShiftForm idPrefix="shift-new" initial={EMPTY} busy={busy} error={error} onCancel={() => start(null)} onSave={(d) => save.mutate({ id: null, body: d })} />
        </div>
      ) : (
        <Button type="button" variant="outline" disabled={busy || !list.isSuccess} onClick={() => start('new')}>
          <Plus aria-hidden className="h-4 w-4" />
          Add shift
        </Button>
      )}
    </section>
  );
}

/** Settings. Shift times for Super Admin and Sales Managers; Ticket hours for Leads and above (the server's 403 hides it). */
export function SettingsPage({ client = defaultApi, embedded = false }: { client?: ApiClient; embedded?: boolean }) {
  const access = useAccess();
  const hours = useTicketHours(client, !access.isLoading);
  if (access.isLoading) return null;
  const shifts = mayEditShifts(access.data);
  // T-337: no AI settings while FEATURE_AI is off (the /ai routes answer 403).
  const ai = access.data?.systemRole === 'SUPER_ADMIN' && featuresOf(access.data).ai;
  const noHours = hours.isError && isForbidden(hours.error);
  // Inside Settings › More the shift times are left out: Settings has its own Shifts tab.
  const showShifts = shifts && !embedded;
  return (
    <div className="space-y-6">
      {!embedded && <PageHeader back={BACK_TO_MORE} title="Settings" subtitle={shifts ? 'Shift times and ticket hours.' : 'The hours your Super Admin set for tickets.'} />}
      <div className={showShifts || ai ? 'grid items-start gap-8 lg:grid-cols-2' : 'max-w-2xl'}>
        {(showShifts || ai) && (
          <div className="min-w-0 space-y-8">
            {showShifts && <ShiftTimes client={client} />}
            {ai && <AiSettings />}
          </div>
        )}
        <div className="min-w-0">
          <TicketHours client={client} canEdit={mayEditTicketHours(access.data)} />
        </div>
      </div>
      {!shifts && noHours && <p className="text-sm text-ink-2">{TEXT.notAllowed}</p>}
    </div>
  );
}
