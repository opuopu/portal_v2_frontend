'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAddBdtOrder, useBdtProfiles } from '@/lib/flow/api';
import { chatPath } from '@/lib/flow/old-links';
import { errorText } from '@/lib/org/org';
import { PageError, PageLoading } from './admin/states';

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
        {hint && <span className="font-normal text-ink-3"> {hint}</span>}
      </label>
      {children}
    </div>
  );
}

/** "1,200.50" and "$1200.5" are both 1200.5; anything else is not an amount. */
export const amountOf = (text: string): number | null => {
  const t = text.trim().replace(/^\$\s*/, '').replace(/,/g, '');
  return /^\d+(\.\d{1,2})?$/.test(t) && Number(t) > 0 ? Number(t) : null;
};

function Form() {
  const router = useRouter();
  const profiles = useBdtProfiles();
  const add = useAddBdtOrder();
  const [profile, setProfile] = useState('');
  const [clientName, setClient] = useState('');
  const [orderId, setOrderId] = useState('');
  const [amount, setAmount] = useState('');
  const [documentUrl, setUrl] = useState('');
  const [error, setError] = useState('');
  if (profiles.isPending) return <PageLoading />;
  if (profiles.isError) return <PageError text="The profiles could not be loaded." onRetry={() => void profiles.refetch()} />;

  const picked = profiles.data.find((p) => p.name.toLowerCase() === profile.trim().toLowerCase());
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (add.isPending) return;
    const value = amountOf(amount);
    if (!picked) return setError('Pick a profile from the list.');
    if (!clientName.trim()) return setError('Enter the client name.');
    if (!orderId.trim()) return setError('Enter the Order ID.');
    if (value === null) return setError('Enter the order amount as a number, for example 250.');
    const link = documentUrl.trim();
    if (link && !/^https?:\/\/\S+$/i.test(link)) return setError('Paste the full link, starting with http:// or https://');
    setError('');
    add.mutate(
      { profileId: picked.id, clientName: clientName.trim(), orderId: orderId.trim(), amount: value, ...(link ? { documentUrl: link } : {}) },
      { onSuccess: (r) => router.push(chatPath(r.projectId)), onError: (err) => setError(errorText(err)) },
    );
  };
  return (
    <form noValidate onSubmit={save} className="flex flex-col gap-4">
      <Field id="bdt-profile" label="Profile">
        <Input id="bdt-profile" list="bdt-profiles" autoComplete="off" placeholder="Search or pick a profile" value={profile} onChange={(e) => setProfile(e.target.value)} />
        <datalist id="bdt-profiles">
          {profiles.data.map((p) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>
      </Field>
      <Field id="bdt-client" label="Client name">
        <Input id="bdt-client" autoComplete="off" maxLength={200} value={clientName} onChange={(e) => setClient(e.target.value)} />
      </Field>
      <Field id="bdt-order" label="Order ID">
        <Input id="bdt-order" autoComplete="off" maxLength={100} value={orderId} onChange={(e) => setOrderId(e.target.value)} />
      </Field>
      <Field id="bdt-amount" label="Order amount" hint="($)">
        <Input id="bdt-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field id="bdt-link" label="SO doc" hint="(special order document link, optional)">
        <Input id="bdt-link" type="url" autoComplete="off" maxLength={2000} placeholder="https://" value={documentUrl} onChange={(e) => setUrl(e.target.value)} />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-late-text">
          {error}
        </p>
      )}
      <Button type="submit" className="w-fit" disabled={add.isPending}>
        {add.isPending ? 'Adding…' : 'Add order'}
      </Button>
    </form>
  );
}

/** ADR 0104: BDT adds a client's order from the Orders page. It starts as WIP and its chat opens at once. */
export function AddOrderDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Add order" onClose={onClose}>
      <Form />
    </Dialog>
  );
}
