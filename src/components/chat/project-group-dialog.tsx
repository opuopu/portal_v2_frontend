'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

type Option = { value: string; count: number };
type Found = { step: 'client' | 'profile'; options: Option[] };

const useDebounced = (value: string, ms = 250) => {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
};

const AMOUNT = /^\d{1,9}(\.\d{1,2})?$/;

/** Written the way the server writes it: no leading zeros, two decimals only when there are cents. */
export const formatAmount = (amount: string): string => {
  const [whole, cents] = amount.split('.');
  const w = whole.replace(/^0+(?=\d)/, '');
  return cents && Number(cents) !== 0 ? `${w}.${cents.padEnd(2, '0')}` : w;
};

/**
 * New group: pick the client, the profile of that client comes from the KAM sheet, then type the amount (the new
 * order is not in the sheet yet). The group is named "client | profile | amount". A client or profile the sheet
 * does not know cannot be picked, so no group can be made for one.
 */
export function ProjectGroupDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [client, setClient] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [q, setQ] = useState('');
  const term = useDebounced(q).trim();

  const found = useQuery({
    queryKey: ['chat', 'client-finder', client, profile ? '' : term],
    enabled: !profile,
    queryFn: () => {
      const params = new URLSearchParams();
      if (client) params.set('client', client);
      if (term) params.set('q', term);
      return api.request<Found>(`/projects/find?${params.toString()}`);
    },
    retry: false,
  });

  const create = useMutation({
    mutationFn: (v: { client: string; profile: string; amount: string }) => api.request<{ conversationId: string; created: boolean; name: string }>('/projects/client-group', { method: 'POST', body: v }),
    onSuccess: (r) => {
      onClose();
      router.push(`/chat/${r.conversationId}`);
    },
  });

  // A client with a single profile in KAM needs no choice: the profile is filled in from the sheet.
  const [auto, setAuto] = useState(false);
  const only = client && !profile && found.data?.step === 'profile' && found.data.options.length === 1 ? found.data.options[0].value : null;
  // Adjusted while rendering (not in an effect): once the profile is set, `only` is null again, so this runs once.
  if (only) {
    setProfile(only);
    setAuto(true);
  }

  const step = !client ? 'client' : !profile ? 'profile' : 'amount';
  const amountOk = AMOUNT.test(amount.trim()) && Number(amount) > 0;
  const preview = client && profile && amountOk ? `${client} | ${profile} | $${formatAmount(amount.trim())}` : null;
  const pickClient = (v: string) => (setClient(v), setProfile(null), setAuto(false), setQ(''));
  const back = () => {
    create.reset();
    setQ('');
    if (profile && !auto) setProfile(null);
    else {
      setProfile(null);
      setClient(null);
      setAuto(false);
    }
  };

  const row = 'flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring';
  return (
    <Dialog title="New group" onClose={onClose}>
      <p className="mb-3 text-sm text-ink-2">Pick the client. The profile comes from the KAM sheet (you choose only if the client has more than one). Then type the amount. A client that is not in the KAM sheet cannot be picked.</p>
      {client && (
        <p className="mb-2 flex flex-wrap items-center gap-2 text-sm">
          <button type="button" className="underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={back}>
            Back
          </button>
          <span className="text-ink-2">
            {client}
            {profile ? ` | ${profile}` : ''}
          </span>
        </p>
      )}
      {step !== 'amount' && (
        <>
          <Input aria-label={step === 'client' ? 'Search clients' : 'Search profiles'} type="search" placeholder={step === 'client' ? 'Search by client name' : 'Search by profile name'} value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <div className="mt-2 max-h-64 overflow-y-auto rounded-lg border border-line">
            {found.isLoading ? (
              <p className="p-3 text-sm text-ink-2">Loading…</p>
            ) : found.isError ? (
              <p role="alert" className="p-3 text-sm text-late-text">The list could not be loaded.</p>
            ) : !found.data || found.data.options.length === 0 ? (
              <p className="p-3 text-sm text-ink-2">Nothing found. If the client is not in the KAM sheet yet, add the order there first.</p>
            ) : (
              <ul aria-label={step === 'client' ? 'Clients' : 'Profiles'} className="divide-y divide-line">
                {found.data.options.map((o) => (
                  <li key={o.value}>
                    <button type="button" className={row} onClick={() => (step === 'client' ? pickClient(o.value) : setProfile(o.value))}>
                      <span className="min-w-0 truncate">{o.value}</span>
                      <span className="shrink-0 text-xs text-ink-2">{o.count} {o.count === 1 ? 'order' : 'orders'}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
      {step === 'amount' && (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (client && profile && amountOk) create.mutate({ client, profile, amount: amount.trim() });
          }}
        >
          <label className="block text-sm" htmlFor="group-amount">
            Amount
          </label>
          <Input id="group-amount" inputMode="decimal" value={amount} onChange={(e) => (create.reset(), setAmount(e.target.value))} placeholder="For example 1200 or 1200.50" autoComplete="off" autoFocus />
          {amount.trim() !== '' && !amountOk && (
            <p role="alert" className="text-sm text-late-text">
              Enter the amount as a number more than zero, with up to 2 decimals.
            </p>
          )}
          <p className="rounded-lg bg-surface px-3 py-2 text-sm text-ink-2">
            Group name: <span className="font-medium text-foreground">{preview ?? `${client} | ${profile} | $…`}</span>
          </p>
          {create.isError && (
            <p role="alert" className="text-sm text-late-text">
              {create.error instanceof Error ? create.error.message : 'The group could not be created.'}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!amountOk || create.isPending}>
              {create.isPending ? 'Creating…' : 'Create group'}
            </Button>
          </div>
        </form>
      )}
      {step !== 'amount' && (
        <div className="mt-4 flex justify-end">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
        </div>
      )}
    </Dialog>
  );
}
