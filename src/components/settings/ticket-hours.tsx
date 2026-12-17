'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api as defaultApi, type ApiClient } from '@/lib/api';
import type { Access } from '@/lib/auth/access';
import { TEXT } from '@/lib/shifts';
import { OPS_TEXT, TICKET_HOURS_KEY, isForbidden, opsTeamError, parseHours, type HoursStep, type HoursTicket, type TicketHoursData } from '@/lib/ops/team';

// T-305 (ADR 0060 §6.2): Settings, section Ticket hours. Super Admin edits; other Leads and Managers only read.

/** Only the Super Admin changes ticket hours. The server checks again. */
export const mayEditTicketHours = (a: Access | undefined): boolean => a?.systemRole === 'SUPER_ADMIN';

/** The ticket hours table. The server answers 403 to people below a Lead; `retry: false` keeps that to one call. */
export const useTicketHours = (client: ApiClient = defaultApi, enabled = true) =>
  useQuery({ queryKey: TICKET_HOURS_KEY, queryFn: () => client.request<TicketHoursData>('/tickets/hours'), retry: false, enabled });

const STEP_WORD: Record<HoursStep['step'], string> = { REMINDER: 'reminder', ESCALATION_1: 'escalation', ESCALATION_2: 'second escalation' };

function Cell({ ticket, steps, canEdit, draft, onChange }: { ticket: HoursTicket; steps: HoursStep[]; canEdit: boolean; draft: Record<string, string>; onChange: (key: string, v: string) => void }) {
  if (steps.length === 0) return <span className="text-ink-2">None</span>;
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1.5">
      {steps.map((s) =>
        canEdit ? (
          <span key={s.key} className="flex items-center gap-1">
            <Input
              aria-label={`${ticket.name} ${STEP_WORD[s.step]}`}
              inputMode="numeric"
              className="h-10 w-16 px-2 text-center tabular-nums"
              value={draft[s.key] ?? String(s.hours)}
              onChange={(e) => onChange(s.key, e.target.value)}
            />
            <span className="text-sm text-ink-2">h</span>
          </span>
        ) : (
          <span key={s.key} className="tabular-nums">
            {s.hours} h
          </span>
        ),
      )}
    </div>
  );
}

/** One row per ticket with its Reminder and Escalation hours. Renders nothing for people the server refuses. */
export function TicketHours({ client = defaultApi, canEdit }: { client?: ApiClient; canEdit: boolean }) {
  const qc = useQueryClient();
  const list = useTicketHours(client);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: (hours: Record<string, number>) => client.request<TicketHoursData>('/tickets/hours', { method: 'PATCH', body: { hours } }),
    onSuccess: (data) => {
      if (data?.tickets) qc.setQueryData(TICKET_HOURS_KEY, data);
      else void qc.invalidateQueries({ queryKey: TICKET_HOURS_KEY });
      setDraft({});
      setSaved(true);
    },
    onError: (e) => setProblem(opsTeamError(e)),
  });

  if (list.isError && isForbidden(list.error)) return null;
  const tickets = list.data?.tickets ?? [];
  if (list.isSuccess && tickets.length === 0) return null;

  const change = (key: string, v: string) => {
    setDraft((d) => ({ ...d, [key]: v }));
    setProblem(null);
    setSaved(false);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const now = list.data?.hours ?? {};
    const changed: Record<string, number> = {};
    for (const [key, text] of Object.entries(draft)) {
      const n = parseHours(text);
      if (n === null) return setProblem(OPS_TEXT.badNumber);
      if (n !== now[key]) changed[key] = n;
    }
    setProblem(null);
    if (Object.keys(changed).length === 0) return setDraft({});
    save.mutate(changed);
  };

  return (
    <section className="space-y-3" aria-labelledby="ticket-hours-heading">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id="ticket-hours-heading">Ticket hours</h2>
        <p className="text-sm text-ink-2">When a ticket gets a reminder, and when it goes up a level</p>
      </div>
      {list.isError ? (
        <p role="alert" className="text-sm text-late-text">
          {TEXT.loadFailed}
        </p>
      ) : list.isLoading ? (
        <p className="text-sm text-ink-2">Loading…</p>
      ) : (
        <form className="space-y-3" noValidate onSubmit={submit}>
          <div className="relative overflow-x-auto rounded-xl bg-paper shadow-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-sm text-ink-2">
                  <th scope="col" className="px-4 py-2.5 text-xs font-semibold">
                    Ticket
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-xs font-semibold">
                    Reminder
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-xs font-semibold">
                    Escalation
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {tickets.map((t) => (
                  <tr key={t.type}>
                    <th scope="row" className="px-4 py-2 text-left font-medium text-ink">
                      {t.name}
                    </th>
                    <td className="px-4 py-2">
                      <Cell ticket={t} steps={t.steps.filter((s) => s.step === 'REMINDER')} canEdit={canEdit} draft={draft} onChange={change} />
                    </td>
                    <td className="px-4 py-2">
                      <Cell ticket={t} steps={t.steps.filter((s) => s.step !== 'REMINDER')} canEdit={canEdit} draft={draft} onChange={change} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-sm text-ink-2">{OPS_TEXT.hoursLine}</p>
          {problem && (
            <p role="alert" className="text-sm text-late-text">
              {problem}
            </p>
          )}
          {saved && (
            <p role="status" className="text-sm text-ink-2">
              {OPS_TEXT.saved}
            </p>
          )}
          {canEdit && (
            <Button type="submit" disabled={save.isPending}>
              Save
            </Button>
          )}
        </form>
      )}
    </section>
  );
}
