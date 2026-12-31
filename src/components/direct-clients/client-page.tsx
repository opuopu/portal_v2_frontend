'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PageLoading } from '@/components/flow/admin/states';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/feedback';
import { Input } from '@/components/ui/input';
import { BackLink, PageHeader } from '@/components/ui/page';
import { ApiError } from '@/lib/api';
import { useSession } from '@/lib/auth/session';
import { chatHref, useArchiveClient, useClient, useUpdateClient, type ClientPatch } from '@/lib/direct-clients/admin-api';
import { fromE164, phoneError, splitInternational } from '@/lib/direct-clients/phone';
import type { DcClientDetail } from '@/lib/direct-clients/types';
import { niceDay } from '@/lib/when';
import { PeopleSidePanel } from './chat/people-side-panel';
import { PhoneInput } from './phone-input';
import { ConfirmDialog, errorText, Field, StatusBadge } from './shared';

const BACK = { href: '/direct-clients/clients', label: 'Clients' };

function Details({ client, update }: { client: DcClientDetail; update: ReturnType<typeof useUpdateClient> }) {
  const stored = fromE164(client.whatsappNumber, client.countryCode);
  const [name, setName] = useState(client.name ?? '');
  const [project, setProject] = useState(client.projectName ?? '');
  const [phone, setPhone] = useState(stored);
  const [duplicate, setDuplicate] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const archive = useArchiveClient(client.id);
  const edit = client.can.editFields;
  const archived = client.status === 'ARCHIVED';

  const numberChanged = phone.number.trim() !== stored.number || (!!stored.number && phone.country !== stored.country);
  const patch: ClientPatch = {
    ...(name.trim() !== (client.name ?? '') ? { name: name.trim() } : {}),
    ...(project.trim() !== (client.projectName ?? '') ? { projectName: project.trim() } : {}),
    ...(numberChanged ? (splitInternational(phone.number) ?? phone) : {}),
  };
  const dirty = Object.keys(patch).length > 0;
  const bad = (patch.name !== undefined && !patch.name) || (patch.projectName !== undefined && !patch.projectName) || (numberChanged && (!phone.number.trim() || !!phoneError(phone) || duplicate));
  const refused = update.error instanceof ApiError && (update.error.status === 409 || update.error.status === 422) ? update.error.message : '';

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (dirty && !bad && !update.isPending) update.mutate(patch);
  };
  const editNumber = () => document.getElementById('dc-client-number')?.focus();

  return (
    <div className="f-box">
      <h2 className="mb-3">Client</h2>
      {client.reachability === 'UNREACHABLE' && (
        <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-chip-danger-bg px-3 py-2 text-sm text-chip-danger-ink">
          Not reachable on WhatsApp — check the number
          {edit && client.whatsappNumber && (
            <Button type="button" variant="outline" onClick={editNumber}>
              Edit number
            </Button>
          )}
        </div>
      )}
      <form onSubmit={save} noValidate className="space-y-3">
        {(client.name !== null || edit) && (
          <Field label="Client name" htmlFor="dc-client-name" error={patch.name === '' ? 'Enter the client name.' : ''}>
            <Input id="dc-client-name" value={name} disabled={!edit} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        {(client.whatsappNumber !== null || edit) && (
          <Field label="WhatsApp number" htmlFor="dc-client-number" error={numberChanged && !phone.number.trim() ? 'Enter the WhatsApp number.' : ''} help={edit && numberChanged ? 'Changing the number resets reachability.' : ''}>
            <PhoneInput
              id="dc-client-number"
              value={phone}
              disabled={!edit}
              selfId={client.id}
              check={numberChanged}
              error={refused}
              onDuplicate={setDuplicate}
              onChange={(v) => {
                setPhone(v);
                if (update.isError) update.reset();
              }}
            />
          </Field>
        )}
        <Field label="Project name" htmlFor="dc-client-project" error={patch.projectName === '' ? 'Enter the project name.' : ''}>
          <Input id="dc-client-project" value={project} disabled={!edit} onChange={(e) => setProject(e.target.value)} />
        </Field>
        {update.isError && !refused && (
          <p role="alert" className="text-sm text-chip-danger-ink">
            {errorText(update.error)}
          </p>
        )}
        {update.isSuccess && !dirty && (
          <p role="status" className="text-sm text-chip-done-ink">
            Saved.
          </p>
        )}
        {edit && (
          <Button type="submit" disabled={!dirty || bad || update.isPending}>
            {update.isPending ? 'Saving…' : 'Save'}
          </Button>
        )}
      </form>
      {client.can.archive && (
        <div className="mt-4 space-y-2 border-t border-line pt-4">
          <Button type="button" variant={archived ? 'outline' : 'destructive'} disabled={archive.isPending} onClick={() => setConfirming(true)}>
            {archived ? 'Unarchive client' : 'Archive client'}
          </Button>
          <p className="text-xs text-ink-2">{archived ? 'The chat is read-only while archived.' : 'The chat stays read-only. A new message from this number reopens it.'}</p>
          {archive.isError && (
            <p role="alert" className="text-sm text-chip-danger-ink">
              {errorText(archive.error)}
            </p>
          )}
        </div>
      )}
      {confirming && (
        <ConfirmDialog
          title={archived ? 'Unarchive client?' : 'Archive client?'}
          text={archived ? 'The chat opens for replies again.' : 'The chat stays read-only. A new message from this number reopens it.'}
          confirm={archived ? 'Unarchive' : 'Archive'}
          danger={!archived}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            archive.mutate(!archived);
          }}
        />
      )}
    </div>
  );
}

/** The chat's people panel in a page box. Warns before the tab closes with unsaved changes. */
function PeopleBox({ clientId }: { clientId: string }) {
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', unload);
    return () => window.removeEventListener('beforeunload', unload);
  }, [dirty]);
  // A link inside the portal ("Open chat", Back, the menu) asks first while people changes are not saved.
  const router = useRouter();
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]');
      if (!(a instanceof HTMLAnchorElement) || a.target === '_blank' || a.origin !== window.location.origin) return;
      if (a.pathname === window.location.pathname && a.search === window.location.search) return;
      e.preventDefault();
      e.stopPropagation();
      setLeaveTo(a.pathname + a.search + a.hash);
    };
    document.addEventListener('click', click, true);
    return () => document.removeEventListener('click', click, true);
  }, [dirty]);
  return (
    <div className="f-box flex min-w-0 flex-col !p-0">
      <PeopleSidePanel clientId={clientId} twoColumns="auto" defaultOpen onDirty={setDirty} />
      {leaveTo && (
        <ConfirmDialog
          title="Leave without saving?"
          text="Your changes to the people in this chat are not saved."
          confirm="Leave"
          danger
          onClose={() => setLeaveTo(null)}
          onConfirm={() => {
            const to = leaveTo;
            setLeaveTo(null);
            setDirty(false);
            router.push(to);
          }}
        />
      )}
    </div>
  );
}

function summary(c: DcClientDetail, userId: string | undefined): string {
  const by = !c.createdBy ? 'From a new WhatsApp number' : `Added by ${c.createdBy.id === userId ? 'you' : `${c.createdBy.name}${c.createdBy.team ? ` (${c.createdBy.team})` : ''}`}`;
  const missing = !c.opsManager ? 'no Ops Manager yet' : !c.team && !c.salesTeam ? 'no team or sales team yet' : !c.team ? 'no team yet' : '';
  return [c.projectName, `${by} on ${niceDay(c.createdAt)}`, missing].filter(Boolean).join(' · ');
}

export function ClientPage({ id }: { id: string }) {
  const { user } = useSession();
  const client = useClient(id);
  // Kept here so "Saved." stays when the form starts again from the saved client.
  const update = useUpdateClient(id);
  if (client.isPending) return <PageLoading />;
  if (client.isError) {
    return (
      <div className="space-y-3">
        <BackLink {...BACK} />
        <ErrorState text={errorText(client.error)} onRetry={() => void client.refetch()} />
      </div>
    );
  }
  const c = client.data;
  return (
    <section className="flex flex-col gap-4">
      <PageHeader
        back={BACK}
        title={c.clientLabel}
        subtitle={summary(c, user?.id)}
        actions={
          <>
            <StatusBadge badge={c.badge} />
            {c.can.chat && (
              <Button asChild>
                <Link href={chatHref(c.id)}>Open chat</Link>
              </Button>
            )}
          </>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {/* A new saved version starts the form again from what the server holds. */}
        <Details key={[c.id, c.name, c.whatsappNumber, c.projectName].join('|')} client={c} update={update} />
        {c.can.people && <PeopleBox key={c.id} clientId={c.id} />}
      </div>
    </section>
  );
}
