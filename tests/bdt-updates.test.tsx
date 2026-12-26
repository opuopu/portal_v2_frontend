import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0123: BDT's Send update form, and the holder side's Mark sent with proof.

const { request, requestFull, upload } = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn(), upload: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams('') }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: upload, openAttachment: vi.fn() }));

import { SendUpdatePage } from '../src/components/bdt-updates/send-update';
import { BdtUpdateDetail, BdtUpdateList } from '../src/components/bdt-updates/bdt-inbox';
import type { BdtUpdate } from '../src/lib/bdt-updates/api';

const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);
const update: BdtUpdate = {
  id: 'u1',
  kind: 'DELIVERY',
  status: 'OPEN',
  profile: { id: 'pr1', name: 'shine_studio' },
  team: 'Sales A',
  clientName: 'maria',
  orderRef: 'FO123',
  amount: 150,
  message: 'Here is the final logo pack.',
  file: { key: 'BDT_UPDATE_FILE/b/x-logo.pdf', name: 'logo.pdf', contentType: 'application/pdf', size: 100 },
  from: { id: 'b1', name: 'Bela' },
  to: { id: 'h1', name: 'Nadia' },
  createdAt: '2026-12-26T05:00:00.000Z',
  sentAt: null,
  sentBy: null,
  proof: null,
  proofNote: null,
};
const hits = [
  { id: 'pr1', name: 'shine_studio', team: 'Sales A', holder: { id: 'h1', name: 'Nadia' }, goesTo: { id: 'h1', name: 'Nadia', via: 'HOLDER' } },
  { id: 'pr2', name: 'shine_two', team: 'Sales B', holder: null, goesTo: { id: 'l2', name: 'Lina', via: 'TEAM_HEAD' } },
  { id: 'pr3', name: 'shine_none', team: null, holder: null, goesTo: null },
];

beforeEach(() => {
  upload.mockReset().mockResolvedValue('BDT_UPDATE_FILE/me/1-proof.png');
  request.mockReset().mockImplementation(async (url: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
    if (url.startsWith('/bdt-updates/profiles')) return hits;
    if (url === '/bdt-updates' && opts?.method === 'POST') return { ...update, to: { id: 'h1', name: 'Nadia' } };
    if (url === '/bdt-updates/u1/sent')
      return { ...update, status: 'SENT', sentAt: '2026-12-26T06:00:00.000Z', sentBy: { id: 'h1', name: 'Nadia' }, proof: opts?.body?.proof, proofNote: opts?.body?.note ?? null };
    return null;
  });
  requestFull.mockReset().mockImplementation(async (url: string) => {
    if (url.startsWith('/bdt-updates/mine'))
      return {
        data: [update, { ...update, id: 'u2', status: 'SENT', clientName: 'old client', sentBy: { id: 'h1', name: 'Nadia' }, sentAt: update.createdAt }],
        meta: { page: 1, limit: 6, total: 2, totalPage: 1 },
      };
    if (url.startsWith('/bdt-updates/inbox?status=OPEN')) return { data: [update], meta: { page: 1, limit: 20, total: 1, totalPage: 1, counts: { open: 1, sent: 4 } } };
    return { data: [], meta: { page: 1, limit: 20, total: 0, totalPage: 0, counts: { open: 1, sent: 4 } } };
  });
});
afterEach(cleanup);

describe('Send update', () => {
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('switches kind, suggests profiles with their holder, says where it goes, and sends', async () => {
    wrap(<SendUpdatePage />);
    const kinds = within(screen.getByRole('group', { name: 'What are you sending?' }));
    expect(kinds.getByRole('button', { name: /Update/ }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(kinds.getByRole('button', { name: /Delivery/ }));
    expect(kinds.getByRole('button', { name: /Delivery/ }).getAttribute('aria-pressed')).toBe('true');
    expect(kinds.getByRole('button', { name: /Update/ }).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('alert').textContent).toBe('Type the profile name and choose it from the suggestions.');

    fill('Profile', 'shine');
    const options = within(await screen.findByRole('listbox', { name: 'Profiles' })).getAllByRole('option');
    expect(options[0].textContent).toContain('Held by Nadia');
    expect(options[1].textContent).toContain('Nobody holds it');
    fireEvent.click(options[1]);
    expect(screen.getByText('Goes to Lina · Sales B')).toBeTruthy();
    fill('Profile', 'shine');
    fireEvent.click(within(await screen.findByRole('listbox', { name: 'Profiles' })).getAllByRole('option')[2]);
    expect(screen.getByText('This profile has no holder or team leader yet.').getAttribute('role')).toBe('alert');
    fill('Profile', 'shine');
    fireEvent.click(within(await screen.findByRole('listbox', { name: 'Profiles' })).getAllByRole('option')[0]);
    expect(screen.getByText('Held by Nadia')).toBeTruthy();
    expect(screen.getByText('Goes to Nadia · Sales A')).toBeTruthy();

    fill('Client name', ' maria ');
    fill('Order ID', 'FO123');
    fill('Amount ($)', 'abc');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('alert').textContent).toMatch(/^Enter the amount/);
    fill('Amount ($)', '$1,200.50');
    fill('Message', 'Here is the final logo pack.');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Sent to Nadia.'));
    expect(request).toHaveBeenCalledWith('/bdt-updates', {
      method: 'POST',
      body: { kind: 'DELIVERY', profileId: 'pr1', clientName: 'maria', orderRef: 'FO123', amount: 1200.5, message: 'Here is the final logo pack.', file: null },
    });
    expect(upload).not.toHaveBeenCalled();
  });

  it('lists my recent updates with To send and Sent chips', async () => {
    wrap(<SendUpdatePage />);
    const recent = within(screen.getByRole('region', { name: 'My recent updates' }));
    expect(await recent.findByText('To send')).toBeTruthy();
    expect(recent.getByText('Sent')).toBeTruthy();
    expect(recent.getByText('To Nadia', { exact: false })).toBeTruthy();
  });
});

describe('the holder side', () => {
  it('lists To send with its count, and Mark sent asks for proof before it shows Sent', async () => {
    const onSelect = vi.fn();
    wrap(<BdtUpdateList selectedId={null} onSelect={onSelect} />);
    const tabs = within(screen.getByRole('tablist', { name: 'BDT updates' }));
    await waitFor(() => expect(tabs.getByRole('tab', { name: /To send/ }).textContent).toBe('To send1'));
    expect(tabs.getByRole('tab', { name: /Sent/ }).textContent).toContain('4');
    fireEvent.click(await screen.findByRole('button', { name: /maria/ }));
    expect(onSelect).toHaveBeenCalledWith(update);
    cleanup();

    wrap(<BdtUpdateDetail update={update} />);
    expect(screen.getByText('Delivery')).toBeTruthy();
    for (const t of ['shine_studio', 'FO123', '$150', 'Bela (BDT)', 'Here is the final logo pack.', 'logo.pdf']) expect(screen.getByText(t)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy message' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mark sent' }));
    const box = within(screen.getByRole('group', { name: 'Proof of sending' }));
    expect((box.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    const proof = new File(['x'], 'proof.png', { type: 'image/png' });
    fireEvent.change(box.getByLabelText('Proof that it was sent'), { target: { files: [proof] } });
    await box.findByText('proof.png');
    fireEvent.change(box.getByLabelText('Note (optional)'), { target: { value: 'Sent on Fiverr' } });
    fireEvent.click(box.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Sent · proof added')).toBeTruthy();
    expect(upload).toHaveBeenCalledWith(proof, 'BDT_UPDATE_FILE');
    expect(request).toHaveBeenCalledWith('/bdt-updates/u1/sent', {
      method: 'POST',
      body: { proof: { key: 'BDT_UPDATE_FILE/me/1-proof.png', name: 'proof.png', contentType: 'image/png', size: 1 }, note: 'Sent on Fiverr' },
    });
    expect(screen.queryByRole('button', { name: 'Mark sent' })).toBeNull();
  });
});
