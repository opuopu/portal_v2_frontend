'use client';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { PageLoading } from '@/components/flow/admin/states';
import { Button } from '@/components/ui/button';
import { Select, Switch } from '@/components/ui/controls';
import { ErrorState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page';
import { useAutomation, useSaveAutomation, useTemplates, type Automation, type AutomationInput, type Reminder } from '@/lib/direct-clients/admin-api';
import { DcGate, errorText, Field, fillTemplate } from './shared';

const NOTIFY: { value: Reminder['notify']; label: string }[] = [
  { value: 'EVERYONE', label: 'Everyone in the chat' },
  { value: 'TEAM_LEADER', label: 'Team Leader' },
  { value: 'MANAGERS', label: 'Ops Manager and Sales Leaders' },
];

const inputOf = (a: Automation): AutomationInput => ({ reminders: a.reminders, autoReplyEnabled: a.autoReplyEnabled, autoReplyText: a.autoReplyText, restartTemplateId: a.restartTemplateId });

function Form({ saved, save }: { saved: Automation; save: ReturnType<typeof useSaveAutomation> }) {
  const [draft, setDraft] = useState(() => inputOf(saved));
  const templates = useTemplates();
  const change = (part: Partial<AutomationInput>) => {
    save.reset();
    setDraft((d) => ({ ...d, ...part }));
  };
  const rule = (id: string, part: Partial<Reminder>) => change({ reminders: draft.reminders.map((r) => (r.id === id ? { ...r, ...part } : r)) });
  const dirty = JSON.stringify(draft) !== JSON.stringify(inputOf(saved));
  const badTime = draft.reminders.some((r) => !Number.isInteger(r.after) || r.after < 1);
  const noText = draft.autoReplyEnabled && !draft.autoReplyText.trim();
  const template = templates.data?.find((t) => t.id === draft.restartTemplateId) ?? (saved.restartTemplate?.id === draft.restartTemplateId ? saved.restartTemplate : null);

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !badTime && !noText && !save.isPending) save.mutate(draft);
      }}
    >
      <section aria-label="Reply reminders" className="f-box">
        <h2>Reply reminders</h2>
        <p className="mt-1 mb-3 text-sm text-ink-2">When a client&apos;s message has no reply yet, remind people in the portal. Nothing is sent to the client.</p>
        {draft.reminders.length === 0 && <p className="mb-2 text-sm text-ink-2">No reminders yet.</p>}
        <ul className="space-y-3">
          {draft.reminders.map((r, i) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-sm">
              <label className="flex h-10 items-center gap-2">
                <Switch aria-label={`Reminder ${i + 1} on`} checked={r.enabled} onChange={(e) => rule(r.id, { enabled: e.target.checked })} />
                No reply after
              </label>
              <Input
                type="number"
                min={1}
                aria-label={`Reminder ${i + 1} time`}
                aria-invalid={!Number.isInteger(r.after) || r.after < 1}
                className="w-20 text-center"
                value={Number.isNaN(r.after) ? '' : r.after}
                onChange={(e) => rule(r.id, { after: e.target.value === '' ? NaN : Number(e.target.value) })}
              />
              <Select aria-label={`Reminder ${i + 1} unit`} value={r.unit} onChange={(e) => rule(r.id, { unit: e.target.value as Reminder['unit'] })}>
                <option value="minutes">minutes</option>
                <option value="hours">hours</option>
              </Select>
              <span aria-hidden>→</span>
              <span>notify</span>
              <div className="min-w-0 flex-1 basis-52">
                <Select aria-label={`Reminder ${i + 1} who`} className="w-full" value={r.notify} onChange={(e) => rule(r.id, { notify: e.target.value as Reminder['notify'] })}>
                  {NOTIFY.map((n) => (
                    <option key={n.value} value={n.value}>
                      {n.label}
                    </option>
                  ))}
                </Select>
              </div>
              <Button type="button" variant="ghost" aria-label={`Delete reminder ${i + 1}`} onClick={() => change({ reminders: draft.reminders.filter((x) => x.id !== r.id) })}>
                <Trash2 aria-hidden className="h-4 w-4" />
              </Button>
            </li>
          ))}
        </ul>
        {badTime && (
          <p role="alert" className="mt-2 text-xs text-chip-danger-ink">
            Each time must be a whole number, 1 or more.
          </p>
        )}
        <Button type="button" variant="ghost" className="mt-2" onClick={() => change({ reminders: [...draft.reminders, { id: `r${Date.now()}`, enabled: true, after: 30, unit: 'minutes', notify: 'EVERYONE' }] })}>
          <Plus aria-hidden className="h-4 w-4" />
          Add reminder
        </Button>
      </section>

      <section aria-label="Auto reply" className="f-box">
        <header>
          <h2>Auto reply</h2>
          <label className="flex h-10 items-center">
            <Switch aria-label="Auto reply on" checked={draft.autoReplyEnabled} onChange={(e) => change({ autoReplyEnabled: e.target.checked })} />
          </label>
        </header>
        <p className="mb-3 text-sm text-ink-2">Sent to the client right away when they write and nobody has replied in the last 12 hours.</p>
        <Field label="Message" htmlFor="dc-auto-text" error={noText ? 'Write the message, or turn auto reply off.' : ''}>
          <textarea
            id="dc-auto-text"
            rows={3}
            maxLength={4096}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
            value={draft.autoReplyText}
            onChange={(e) => change({ autoReplyText: e.target.value })}
          />
        </Field>
      </section>

      <section aria-label="When the 24-hour window closes" className="f-box">
        <h2>When the 24-hour window closes</h2>
        <p className="mt-1 mb-3 text-sm text-ink-2">The chat shows &quot;Window closed&quot; and the message box switches to approved templates. Pick the one used to restart the conversation.</p>
        <div className="space-y-3">
          <div className="max-w-[520px]">
            <Field label="Restart template" htmlFor="dc-restart">
              <Select id="dc-restart" className="w-full" value={draft.restartTemplateId ?? ''} onChange={(e) => change({ restartTemplateId: e.target.value || null })}>
                <option value="">None</option>
                {template && !templates.data?.some((t) => t.id === template.id) && <option value={template.id}>{template.name}</option>}
                {templates.data?.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {templates.isError && <ErrorState text="Could not load the templates." onRetry={() => void templates.refetch()} />}
          {template && (
            <div className="space-y-1">
              <p className="text-sm font-medium">Message the client will get</p>
              <p className="rounded-md border border-line bg-surface p-3 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{fillTemplate(template, {})}</p>
            </div>
          )}
          <p className="text-xs text-ink-2">Templates are created and approved in Meta WhatsApp Manager, then show here. Words in [brackets] are filled in for each client.</p>
        </div>
      </section>

      {save.isError && (
        <p role="alert" className="mb-2 text-sm text-chip-danger-ink">
          {errorText(save.error)}
        </p>
      )}
      {save.isSuccess && !dirty && (
        <p role="status" className="mb-2 text-sm text-chip-done-ink">
          Saved.
        </p>
      )}
      <Button type="submit" disabled={!dirty || badTime || noText || save.isPending}>
        {save.isPending ? 'Saving…' : 'Save automation'}
      </Button>
    </form>
  );
}

function Loaded() {
  const automation = useAutomation(true);
  const save = useSaveAutomation();
  return (
    <section className="flex max-w-[916px] flex-col gap-4">
      <PageHeader title="Automation" subtitle="WhatsApp lets us write freely for 24 hours after the client's last message. After that, only an approved template can be sent." />
      {automation.isPending ? (
        <PageLoading />
      ) : automation.isError ? (
        <ErrorState text="Could not load the automation." onRetry={() => void automation.refetch()} />
      ) : (
        <Form key={JSON.stringify(inputOf(automation.data))} saved={automation.data} save={save} />
      )}
    </section>
  );
}

export function AutomationPage() {
  return <DcGate allow={(me) => me.nav.automation}>{() => <Loaded />}</DcGate>;
}
