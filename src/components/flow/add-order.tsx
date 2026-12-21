'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useBdtOrder, useSaveBdtOrder } from '@/lib/flow/api';
import { chatPath } from '@/lib/flow/old-links';
import type { BdtOrderEdit, Unit } from '@/lib/flow/types';
import { errorText } from '@/lib/org/org';
import { PageError, PageLoading } from './admin/states';
import { BdtProfilePicker } from './bdt-profile-picker';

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

function Form({ order, onSaved }: { /** Set when an order is edited. */ order?: BdtOrderEdit; onSaved?: () => void }) {
  const router = useRouter();
  const add = useSaveBdtOrder(order?.orderId);
  const [profile, setProfile] = useState<Unit | null>(order?.profile ?? null);
  const [clientName, setClient] = useState(order?.clientName ?? '');
  const [orderId, setOrderId] = useState(order?.orderNumber ?? '');
  const [amount, setAmount] = useState(order ? String(order.amount) : '');
  const [deliveryDate, setDate] = useState(order?.deliveryDate ?? '');
  const [documentUrl, setUrl] = useState(order?.documentUrl ?? '');
  const [error, setError] = useState('');

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (add.isPending) return;
    const value = amountOf(amount);
    if (!profile) return setError('Type the profile name and choose it from the suggestions.');
    if (!clientName.trim()) return setError('Enter the client name.');
    if (value === null) return setError('Enter the order amount as a number, for example 250.');
    const link = documentUrl.trim();
    if (link && !/^https?:\/\/\S+$/i.test(link)) return setError('Paste the full link, starting with http:// or https://');
    setError('');
    add.mutate(
      { profileId: profile.id, clientName: clientName.trim(), ...(orderId.trim() ? { orderId: orderId.trim() } : {}), amount: value, ...(deliveryDate ? { deliveryDate } : {}), ...(link ? { documentUrl: link } : {}) },
      { onSuccess: (r) => (onSaved ? onSaved() : router.push(chatPath(r.projectId))), onError: (err) => setError(errorText(err)) },
    );
  };
  return (
    <form noValidate onSubmit={save} className="flex flex-col gap-4">
      <Field id="bdt-profile" label="Profile">
        <BdtProfilePicker id="bdt-profile" value={profile} onChange={setProfile} />
      </Field>
      <Field id="bdt-client" label="Client name">
        <Input id="bdt-client" autoComplete="off" maxLength={200} value={clientName} onChange={(e) => setClient(e.target.value)} />
      </Field>
      <Field id="bdt-order" label="Order ID" hint="(optional, you can add it later)">
        <Input id="bdt-order" autoComplete="off" maxLength={100} value={orderId} onChange={(e) => setOrderId(e.target.value)} />
      </Field>
      <Field id="bdt-amount" label="Order amount" hint="($)">
        <Input id="bdt-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field id="bdt-date" label="Delivery date" hint="(optional)">
        <div className="flex items-center gap-3">
          <DatePicker id="bdt-date" label="Delivery date" value={deliveryDate} onChange={setDate} />
          {deliveryDate && (
            <button type="button" className="f-link shrink-0 text-sm" onClick={() => setDate('')}>
              Clear
            </button>
          )}
        </div>
      </Field>
      <Field id="bdt-link" label="SO doc" hint="(special order document link, optional)">
        <textarea
          id="bdt-link"
          rows={4}
          autoComplete="off"
          maxLength={2000} placeholder="https://" value={documentUrl} onChange={(e) => setUrl(e.target.value)}
          className="block min-h-[104px] w-full resize-y rounded-md border border-input bg-background px-3 py-2.5 text-sm text-foreground [overflow-wrap:anywhere] placeholder:text-ink-3 focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
        />
      </Field>
      {error && (
        <p role="alert" className="text-sm text-late-text">
          {error}
        </p>
      )}
      <Button type="submit" className="w-fit" disabled={add.isPending}>
        {order ? (add.isPending ? 'Saving…' : 'Save') : add.isPending ? 'Adding…' : 'Add order'}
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

/** ADR 0104: anyone in BDT corrects an order, or fills in the Order ID that was not known at first. */
export function EditOrderDialog({ orderId, onClose, onSaved }: { orderId: string; onClose: () => void; onSaved: () => void }) {
  const order = useBdtOrder(orderId);
  return (
    <Dialog title="Edit order" onClose={onClose}>
      {order.data ? <Form order={order.data} onSaved={onSaved} /> : order.isError ? <PageError text="The order could not be loaded." onRetry={() => void order.refetch()} /> : <PageLoading />}
    </Dialog>
  );
}
