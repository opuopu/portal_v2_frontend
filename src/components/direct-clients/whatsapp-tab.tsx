'use client';

import { useState } from 'react';
import { PageLoading } from '@/components/flow/admin/states';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/display';
import { ErrorState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { useSyncTemplates, useTestMessage, useVerifyToken, useWaSettings, useWaSettingsAction, type WaSettings } from '@/lib/direct-clients/admin-api';
import { DEFAULT_COUNTRY, phoneError, splitInternational, type PhoneValue } from '@/lib/direct-clients/phone';
import { niceDay } from '@/lib/when';
import { PhoneInput } from './phone-input';
import { ConfirmDialog, errorText, Field } from './shared';

const clock = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Dhaka' });
const lastCheckText = (c: NonNullable<WaSettings['lastCheck']>): string => `Last checked ${niceDay(c.at)} ${clock.format(new Date(c.at))} · ${c.ok ? 'OK' : (c.error ?? 'Failed')}`;

function CopyRow({ id, label, value }: { id: string; label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Field label={label} htmlFor={id}>
      <div className="flex gap-2">
        <Input id={id} readOnly value={value} className="min-w-0 flex-1 bg-surface" onFocus={(e) => e.target.select()} />
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(value).then(
              () => setCopied(true),
              () => setCopied(false),
            );
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </Field>
  );
}

function Connection({ settings }: { settings: WaSettings }) {
  const [accessToken, setAccessToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [phoneNumberId, setPhoneNumberId] = useState(settings.phoneNumberId ?? '');
  const [wabaId, setWabaId] = useState(settings.wabaId ?? '');
  const [confirming, setConfirming] = useState(false);
  const action = useWaSettingsAction();
  const verify = useVerifyToken();
  const noKey = settings.secretsKeyMissing;

  // Empty means keep what is saved.
  const changes = {
    ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
    ...(appSecret.trim() ? { appSecret: appSecret.trim() } : {}),
    ...(phoneNumberId.trim() && phoneNumberId.trim() !== (settings.phoneNumberId ?? '') ? { phoneNumberId: phoneNumberId.trim() } : {}),
    ...(wabaId.trim() && wabaId.trim() !== (settings.wabaId ?? '') ? { wabaId: wabaId.trim() } : {}),
  };
  const dirty = Object.keys(changes).length > 0;
  const saved = (s: { set: boolean; last4: string | null }) => (s.set ? `Saved${s.last4 ? ` (ends ${s.last4})` : ''}. Type to replace.` : 'Not saved yet.');

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dirty || action.isPending) return;
    action.mutate(
      { save: changes },
      {
        onSuccess: () => {
          setAccessToken('');
          setAppSecret('');
        },
      },
    );
  };

  return (
    <section aria-label="WhatsApp connection" className="f-box">
      <header>
        <h2>WhatsApp connection</h2>
        <Chip tone={settings.live ? 'done' : 'warn'}>{settings.live ? ['Live', settings.displayNumber].filter(Boolean).join(' · ') : 'Not connected'}</Chip>
      </header>
      <p className="mb-4 text-sm text-ink-2">Meta WhatsApp Cloud API for the official number. Secrets are never shown again after saving.</p>
      {noKey && (
        <p role="alert" className="mb-4 rounded-lg bg-chip-warn-bg px-3 py-2 text-sm text-chip-warn-ink">
          Secrets cannot be saved: WA_SECRETS_KEY is not set on the server. Add it and restart the server.
        </p>
      )}
      <form onSubmit={save} noValidate className="space-y-4">
        <CopyRow id="wa-webhook" label="Webhook URL (paste in Meta → WhatsApp → Configuration)" value={settings.webhookUrl} />
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Access token" htmlFor="wa-token" help={saved(settings.accessToken)}>
            <Input id="wa-token" type="password" autoComplete="new-password" disabled={noKey} value={accessToken} placeholder={settings.accessToken.set ? '••••••••••••' : ''} onChange={(e) => setAccessToken(e.target.value)} />
          </Field>
          <Field label="App secret" htmlFor="wa-secret" help={`${saved(settings.appSecret)} Checks every incoming message is from Meta.`}>
            <Input id="wa-secret" type="password" autoComplete="new-password" disabled={noKey} value={appSecret} placeholder={settings.appSecret.set ? '••••••••••••' : ''} onChange={(e) => setAppSecret(e.target.value)} />
          </Field>
          <Field label="Webhook verify token" htmlFor="wa-verify" help={settings.verifyToken.set ? `Saved${settings.verifyToken.last4 ? ` (ends ${settings.verifyToken.last4})` : ''}.` : 'Not generated yet.'}>
            <div className="flex gap-2">
              <Input id="wa-verify" readOnly value={settings.verifyToken.set ? '••••••••••••' : ''} className="min-w-0 flex-1 bg-surface" />
              <Button type="button" variant="outline" disabled={noKey || verify.isPending} onClick={() => (settings.verifyToken.set ? setConfirming(true) : verify.mutate())}>
                Generate
              </Button>
            </div>
          </Field>
          <Field label="Phone number ID" htmlFor="wa-phone-id">
            <Input id="wa-phone-id" value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value)} />
          </Field>
          <Field label="WhatsApp Business Account ID" htmlFor="wa-waba">
            <Input id="wa-waba" value={wabaId} onChange={(e) => setWabaId(e.target.value)} />
          </Field>
        </div>
        {verify.data && (
          <div className="space-y-1 rounded-lg border border-line bg-surface p-3">
            <CopyRow id="wa-new-token" label="New verify token" value={verify.data.token} />
            <p className="text-xs text-ink-2">Copy it into Meta now. It is not shown again.</p>
          </div>
        )}
        {(action.isError || verify.isError) && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            {errorText(action.error ?? verify.error)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!dirty || action.isPending}>
            Save
          </Button>
          <Button type="button" variant="outline" disabled={action.isPending || dirty} onClick={() => action.mutate({ test: true })}>
            Test connection
          </Button>
          <span role="status" className="text-xs text-ink-2">
            {dirty ? 'Save before testing.' : settings.lastCheck ? lastCheckText(settings.lastCheck) : 'Not checked yet'}
          </span>
        </div>
      </form>
      {confirming && (
        <ConfirmDialog
          title="Replace the verify token?"
          text="The old token stops working. You must paste the new one in Meta."
          confirm="Generate"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            verify.mutate();
          }}
        />
      )}
    </section>
  );
}

function Templates() {
  const sync = useSyncTemplates();
  return (
    <section aria-label="Message templates" className="f-box">
      <h2>Message templates</h2>
      <p className="mt-1 mb-3 text-sm text-ink-2">Templates are created and approved in Meta WhatsApp Manager.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" disabled={sync.isPending} onClick={() => sync.mutate()}>
          {sync.isPending ? 'Syncing…' : 'Sync templates'}
        </Button>
        {sync.data && (
          <span role="status" className="text-sm text-ink-2">
            Synced {sync.data.synced}, approved {sync.data.approved}.
          </span>
        )}
      </div>
      {sync.isError && (
        <p role="alert" className="mt-2 text-sm text-chip-danger-ink">
          {errorText(sync.error)}
        </p>
      )}
    </section>
  );
}

function TestMessage({ template }: { template: WaSettings['testTemplate'] }) {
  const [phone, setPhone] = useState<PhoneValue>({ country: DEFAULT_COUNTRY, number: '' });
  const [confirming, setConfirming] = useState(false);
  const test = useTestMessage();
  const ready = !!phone.number.trim() && !phoneError(phone);
  const number = splitInternational(phone.number) ?? phone;
  return (
    <section aria-label="Send test message" className="f-box">
      <h2 className="mb-3">Send test message</h2>
      {template ? (
        <p className="mb-3 text-sm text-ink-2">Test uses: {template.name}</p>
      ) : (
        <p role="status" className="mb-3 text-sm text-ink-2">
          No approved template yet — approve one in WhatsApp Manager, then Sync templates.
        </p>
      )}
      <form
        noValidate
        className="max-w-md space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && template) setConfirming(true);
        }}
      >
        <Field label="WhatsApp number" htmlFor="wa-test">
          <PhoneInput
            id="wa-test"
            value={phone}
            check={false}
            onChange={(v) => {
              setPhone(v);
              test.reset();
            }}
          />
        </Field>
        <Button type="submit" variant="outline" disabled={!ready || !template || test.isPending}>
          Send test message
        </Button>
        {test.isSuccess && (
          <p role="status" className="text-sm text-chip-done-ink">
            Test message queued.
          </p>
        )}
        {test.isError && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            {errorText(test.error)}
          </p>
        )}
      </form>
      {confirming && (
        <ConfirmDialog
          title="Send test message?"
          text={`A real WhatsApp message (template ${template?.name}) goes to ${number.number} from the official number.`}
          confirm="Send"
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            test.mutate(number);
          }}
        />
      )}
    </section>
  );
}

/** Settings › WhatsApp. The Settings page is for the Super Admin only. */
export function WhatsappTab() {
  const settings = useWaSettings();
  if (settings.isPending) return <PageLoading />;
  if (settings.isError) return <ErrorState text="Could not load the WhatsApp settings." onRetry={() => void settings.refetch()} />;
  return (
    <div className="max-w-[916px]">
      <Connection settings={settings.data} />
      <Templates />
      <TestMessage template={settings.data.testTemplate ?? null} />
    </div>
  );
}
