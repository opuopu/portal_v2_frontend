'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/controls';
import { Input } from '@/components/ui/input';
import { ApiError } from '@/lib/api';
import { useCreateClient, useOpsManagers, useSalesTeams, useTeamOptions, useTemplates, type DcMe } from '@/lib/direct-clients/admin-api';
import { DEFAULT_COUNTRY, phoneError, splitInternational, type PhoneValue } from '@/lib/direct-clients/phone';
import type { DcClientDetail } from '@/lib/direct-clients/types';
import { PhoneInput } from './phone-input';
import { errorText, Field, fillTemplate, knownVariable } from './shared';

const SKIP = 'skip';
const heading = 'text-xs font-bold tracking-wide text-brand-2 uppercase';

export function AddClientModal({ me, onClose, onAdded }: { me: DcMe; onClose: () => void; onAdded: (client: DcClientDetail) => void }) {
  const [name, setName] = useState('');
  const [project, setProject] = useState('');
  const [phone, setPhone] = useState<PhoneValue>({ country: DEFAULT_COUNTRY, number: '' });
  const [duplicate, setDuplicate] = useState(false);
  const [opsManagerId, setOpsManagerId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [salesTeamId, setSalesTeamId] = useState('');
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [consent, setConsent] = useState(false);
  const [tried, setTried] = useState(false);
  const [numberError, setNumberError] = useState('');

  const managers = useOpsManagers();
  const teams = useTeamOptions(opsManagerId);
  const salesTeams = useSalesTeams();
  const templates = useTemplates();
  const create = useCreateClient();

  // A Sales Leader with one team adds clients for that team.
  const ownTeam = me.roles.includes('SALES_LEADER') && !me.roles.includes('SUPER_ADMIN') && salesTeams.data?.length === 1 ? salesTeams.data[0] : null;
  const manager = managers.data?.find((m) => m.id === opsManagerId);

  const noTemplates = templates.isSuccess && templates.data.length === 0;
  const chosen = templateId ?? templates.data?.[0]?.id ?? SKIP;
  const template = templates.data?.find((t) => t.id === chosen);
  const values: Record<string, string> = {};
  const asked: string[] = [];
  template?.variables.forEach((v, i) => {
    const known = knownVariable(v, i, name.trim(), project.trim());
    if (known === null) asked.push(v);
    values[v] = known ?? typed[v] ?? '';
  });

  const missing = {
    name: !name.trim(),
    project: !project.trim(),
    number: !phone.number.trim() || !!phoneError(phone),
    variables: asked.some((v) => !values[v].trim()),
    consent: !!template && !consent,
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (Object.values(missing).some(Boolean) || duplicate || create.isPending) return;
    // The list must be known, so a first message is never dropped by accident.
    if (templates.isPending) return;
    const number = splitInternational(phone.number) ?? phone;
    setNumberError('');
    create.mutate(
      {
        name: name.trim(),
        ...number,
        projectName: project.trim(),
        ...(opsManagerId ? { opsManagerId } : {}),
        ...(teamId ? { teamId } : {}),
        ...(ownTeam || salesTeamId ? { salesTeamId: ownTeam?.id ?? salesTeamId } : {}),
        firstMessage: template ? { templateId: template.id, variables: values, consent: true } : { skip: true },
      },
      {
        onSuccess: onAdded,
        onError: (err) => {
          if (err instanceof ApiError && (err.status === 409 || err.status === 422)) setNumberError(err.message);
        },
      },
    );
  };
  const formError = create.isError && !numberError ? errorText(create.error) : '';

  return (
    <ModalFrame onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div className="space-y-3">
            <h3 className={heading}>Client</h3>
            <Field label="Client name" required htmlFor="dc-name" error={tried && missing.name ? 'Enter the client name.' : ''}>
              <Input id="dc-name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={tried && missing.name} />
            </Field>
            <Field label="WhatsApp number" required htmlFor="dc-number" error={tried && !phone.number.trim() ? 'Enter the WhatsApp number.' : ''}>
              <PhoneInput
                id="dc-number"
                value={phone}
                onChange={(v) => {
                  setPhone(v);
                  setNumberError('');
                }}
                onDuplicate={setDuplicate}
                showError={tried}
                error={numberError}
              />
            </Field>
            <Field
              label="Project name"
              required
              htmlFor="dc-project"
              error={tried && missing.project ? 'Enter the project name.' : ''}
              help="Team Leaders and members see only this name, never the client's name or number."
            >
              <Input id="dc-project" value={project} onChange={(e) => setProject(e.target.value)} aria-invalid={tried && missing.project} />
            </Field>
          </div>

          <div className="space-y-3">
            <h3 className={heading}>Who works on it</h3>
            <div className="grid grid-cols-1 items-start gap-4 min-[720px]:grid-cols-3 [&>*]:min-w-0">
              <Field label="Ops Manager" optional htmlFor="dc-manager">
                <Select
                  id="dc-manager"
                  className="w-full"
                  value={opsManagerId}
                  onChange={(e) => {
                    setOpsManagerId(e.target.value);
                    setTeamId('');
                  }}
                >
                  <option value="">Not now</option>
                  {managers.data?.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Team"
                optional
                htmlFor="dc-team"
                help={manager ? `Teams under ${manager.name}. Its Team Leader and ${manager.name} join automatically.` : 'Choose an Ops Manager first.'}
              >
                <Select id="dc-team" className="w-full" value={teamId} disabled={!manager} onChange={(e) => setTeamId(e.target.value)}>
                  <option value="">{manager ? `Let ${manager.name} choose` : 'Not chosen yet'}</option>
                  {teams.data?.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              </Field>
              {ownTeam ? (
                <Field label="Sales team" htmlFor="dc-sales" help="Its Sales Leaders join automatically.">
                  <Input id="dc-sales" readOnly value={`${ownTeam.name} (your team)`} className="bg-surface" />
                </Field>
              ) : (
                <Field label="Sales team" optional htmlFor="dc-sales" help="Its Sales Leaders join automatically. Can be added later.">
                  <Select id="dc-sales" className="w-full" value={salesTeamId} onChange={(e) => setSalesTeamId(e.target.value)}>
                    <option value="">None</option>
                    {salesTeams.data?.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </div>
          </div>

          <fieldset className="min-w-0 space-y-3 rounded-xl border border-line bg-surface p-4">
            <legend className={`px-1 ${heading}`}>First message</legend>
            <p className="text-xs text-ink-2">
              WhatsApp lets us write first only with an approved template. Choose &quot;Don&apos;t send&quot; if the client has already messaged us.
            </p>
            {templates.isError && (
              <p role="alert" className="text-xs text-chip-danger-ink">
                Could not load the templates.{' '}
                <button type="button" className="h-10 font-semibold underline" onClick={() => void templates.refetch()}>
                  Retry
                </button>
              </p>
            )}
            {noTemplates && (
              <p role="status" className="rounded-md bg-chip-warn-bg px-3 py-2 text-xs text-chip-warn-ink">
                No approved templates yet — ask Super Admin to press Sync templates in Settings › WhatsApp.
              </p>
            )}
            <Field label="Template" htmlFor="dc-template">
              <Select
                id="dc-template"
                className="w-full"
                value={chosen}
                disabled={templates.isPending}
                onChange={(e) => {
                  setTemplateId(e.target.value);
                  setConsent(false);
                }}
              >
                {templates.data?.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
                <option value={SKIP}>Don&apos;t send a first message</option>
              </Select>
            </Field>
            {template && asked.length > 0 && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {asked.map((v) => (
                  <Field
                    key={v}
                    label={/^\d+$/.test(v) ? `Value ${v}` : v.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())}
                    required
                    htmlFor={`dc-var-${v}`}
                    error={tried && !values[v].trim() ? 'Fill this in.' : ''}
                  >
                    <Input id={`dc-var-${v}`} value={values[v]} onChange={(e) => setTyped((t) => ({ ...t, [v]: e.target.value }))} />
                  </Field>
                ))}
              </div>
            )}
            <Field
              label="Message the client will get"
              htmlFor="dc-preview"
              help={template ? 'WhatsApp sends only the approved text. Change the values above to change the message.' : undefined}
            >
              <textarea
                id="dc-preview"
                rows={5}
                readOnly={!!template}
                disabled={!template}
                value={template ? fillTemplate(template, values) : 'No message will be sent. Use this when the client has already messaged us.'}
                className="block min-h-[120px] w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground [field-sizing:content] focus-visible:border-brand focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 focus-visible:outline-none read-only:bg-paper disabled:bg-subtle disabled:text-ink-2"
              />
            </Field>
            {template && (
              <>
                <label className="flex min-h-10 items-center gap-2 text-sm">
                  <input type="checkbox" className="h-4 w-4 shrink-0 accent-brand" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                  The client agreed to be contacted on WhatsApp.
                </label>
                {tried && missing.consent && (
                  <p role="alert" className="text-xs text-chip-danger-ink">
                    Tick this box, or choose not to send a first message.
                  </p>
                )}
              </>
            )}
          </fieldset>
        </div>

        {/* Always visible: only the body above scrolls. */}
        <div className="shrink-0 border-t border-line bg-paper px-6 py-3">
          {formError && (
            <p role="alert" className="mb-2 text-sm text-chip-danger-ink">
              {formError}
            </p>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-ink-2">
              <span className="text-chip-danger-ink">*</span> Required
            </span>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending || templates.isPending}>
                {create.isPending ? 'Adding…' : 'Add client'}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </ModalFrame>
  );
}

/**
 * The Add client frame: 760px wide (the screen minus 32px on a phone), header and footer fixed, only the body scrolls.
 * Escape closes it; focus moves in on open and goes back on close, like the shared Dialog.
 */
function ModalFrame({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('input, select, textarea')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);
  return (
    <div
      className="animate-in fade-in fixed inset-0 z-30 flex items-center justify-center bg-veil py-4 duration-150"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="dc-add-title"
        className="page-theme animate-in fade-in zoom-in-95 flex max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[760px] flex-col overflow-hidden rounded-2xl bg-paper shadow-md duration-150"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-6 pt-6 pb-4">
          <div className="min-w-0">
            <h2 id="dc-add-title">Add client</h2>
            <p className="mt-0.5 text-sm text-ink-2">Opens one chat for this client on the official number.</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-xl leading-none text-ink-2 hover:bg-subtle hover:text-ink focus-visible:ring-[3px] focus-visible:ring-accent-bar/35 focus-visible:outline-none"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
