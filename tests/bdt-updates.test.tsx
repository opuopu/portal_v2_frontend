import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0123, 0124, 0125: BDT's send form and the one BDT updates page for BDT, the profile holder and the Super Admin.

const { request, requestFull, upload } = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn(), upload: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(''), usePathname: () => '/bdt' }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: upload, openAttachment: vi.fn() }));

import { SendUpdateForm } from '../src/components/bdt-updates/send-update';
import { UpdatesList } from '../src/components/bdt-updates/updates-list';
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
    if (url === '/bdt-updates/profile-options') return [{ id: 'pr1', name: 'shine_studio' }];
    if (url === '/bdt-updates/u1' && opts?.method === 'DELETE') return { id: 'u1' };
    if (url === '/bdt-updates' && opts?.method === 'POST') return { ...update, to: { id: 'h1', name: 'Nadia' } };
    if (url === '/bdt-updates/u1/sent')
      return { ...update, status: 'SENT', sentAt: '2026-12-26T06:00:00.000Z', sentBy: { id: 'h1', name: 'Nadia' }, proof: opts?.body?.proof, proofNote: opts?.body?.note ?? null };
    return null;
  });
  requestFull.mockReset().mockImplementation(async (url: string) => {
    if (url.startsWith('/bdt-updates?'))
      return {
        data: [
          { ...update, canDelete: true },
          { ...update, id: 'u2', kind: 'UPDATE', status: 'SENT', clientName: 'sent client', orderRef: 'FO2', canDelete: false, sentBy: { id: 'h1', name: 'Nadia' }, sentAt: update.createdAt },
          { ...update, id: 'u3', status: 'SENT', clientName: 'done client', orderRef: 'FO3', canDelete: false, links: [{ title: 'Logo files', url: 'https://drive.google.com/drive/folders/abc' }], proof: { key: 'BDT_UPDATE_FILE/h/p.png', name: 'p.png', contentType: 'image/png', size: 1 } },
          { ...update, id: 'u4', clientName: 'their client', orderRef: 'FO4', canDelete: false },
        ],
        meta: { page: 1, limit: 30, total: 4, totalPage: 1 },
      };
    return { data: [], meta: { page: 1, limit: 20, total: 0, totalPage: 0 } };
  });
});
afterEach(cleanup);

describe('Send update', () => {
  const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('switches kind, suggests profiles with their holder, says where it goes, and sends', async () => {
    wrap(<SendUpdateForm />);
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
      body: { kind: 'DELIVERY', profileId: 'pr1', clientName: 'maria', orderRef: 'FO123', amount: 1200.5, message: 'Here is the final logo pack.', file: null, links: [] },
    });
    expect(upload).not.toHaveBeenCalled();
  });

  it('ADR 0133: the round + adds titled link rows, × removes one, a bad link is caught, empty rows are left out', async () => {
    wrap(<SendUpdateForm />);
    fill('Profile', 'shine');
    fireEvent.click(within(await screen.findByRole('listbox', { name: 'Profiles' })).getAllByRole('option')[0]);
    fill('Client name', 'maria');
    fill('Message', 'Logo files are in the folder.');
    const plus = screen.getByRole('button', { name: 'Add a link' });
    fireEvent.click(plus);
    fireEvent.click(plus);
    fireEvent.click(plus);
    expect(screen.getAllByLabelText(/^Link \d title$/)).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Remove link 3' }));
    expect(screen.getAllByLabelText(/^Link \d title$/)).toHaveLength(2);
    fill('Link 1 title', 'Logo files');
    fill('Link 1', 'drive.google.com/folder');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByRole('alert').textContent).toBe('Paste the full link for "Logo files", starting with https://');
    fill('Link 1', 'https://drive.google.com/drive/folders/abc');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Sent to Nadia.'));
    expect(request).toHaveBeenCalledWith('/bdt-updates', expect.objectContaining({ body: expect.objectContaining({ links: [{ title: 'Logo files', url: 'https://drive.google.com/drive/folders/abc' }] }) }));
    expect(screen.queryAllByLabelText(/^Link \d title$/)).toHaveLength(0);
  });
});

describe('BDT: the BDT updates list', () => {
  it('shows WIP, Sent and Delivered, and the trash only on my own WIP', async () => {
    wrap(<UpdatesList view="bdt" />);
    const table = await screen.findByRole('table', { name: 'BDT updates' });
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Kind', 'Client', 'Profile', 'Order ID', 'Amount', 'Sent by', 'Added', 'Status']);
    const row = (client: string) => within(table).getByText(client).closest('tr')!;
    expect(within(row('maria')).getByText('WIP')).toBeTruthy();
    expect(within(row('sent client')).getByText('Sent')).toBeTruthy();
    expect(within(row('done client')).getByText('Delivered')).toBeTruthy();
    expect(within(row('their client')).getByText('WIP')).toBeTruthy();
    expect(within(table).getAllByRole('button', { name: /^Delete update/ }).map((b) => b.getAttribute('aria-label'))).toEqual(['Delete update FO123']);
    expect(String(requestFull.mock.calls[0][0])).toBe('/bdt-updates?page=1&limit=30');
    expect(within(table).queryByRole('button', { name: /open/i })).toBeNull();
  });

  it('filters by status, kind and search', async () => {
    wrap(<UpdatesList view="bdt" />);
    await screen.findByRole('table', { name: 'BDT updates' });
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'DELIVERED' } });
    fireEvent.change(screen.getByLabelText('Filter by kind'), { target: { value: 'DELIVERY' } });
    await waitFor(() => expect(String(requestFull.mock.calls.at(-1)?.[0])).toBe('/bdt-updates?page=1&limit=30&kind=DELIVERY&status=DELIVERED'));
    fireEvent.change(screen.getByLabelText('Search client, Order ID or message'), { target: { value: ' FO3 ' } });
    await waitFor(() => expect(String(requestFull.mock.calls.at(-1)?.[0])).toContain('q=FO3'));
  });

  it('deletes my WIP update after asking once in the app', async () => {
    wrap(<UpdatesList view="bdt" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete update FO123' }));
    expect(screen.queryByRole('dialog', { name: 'maria' })).toBeNull();
    const dialog = screen.getByRole('dialog', { name: 'Delete update' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(request.mock.calls.some(([, o]) => o?.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete update FO123' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete update' })).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Update deleted')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/bdt-updates/u1', { method: 'DELETE' });
  });

  it('a click anywhere on a row opens the popup: message, files with a download icon, the log and the status', async () => {
    wrap(<UpdatesList view="bdt" />);
    const table = await screen.findByRole('table', { name: 'BDT updates' });
    fireEvent.click(within(table).getByText('FO3'));
    const dialog = within(screen.getByRole('dialog', { name: 'done client' }));
    expect(dialog.getByText('Delivery · shine_studio · FO3 · $150 · from Bela')).toBeTruthy();
    expect(dialog.getByText('Here is the final logo pack.')).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'Download logo.pdf' })).toBeTruthy();
    expect(dialog.getByRole('link', { name: 'Open Logo files' }).getAttribute('href')).toBe('https://drive.google.com/drive/folders/abc');
    const log = within(dialog.getByRole('list', { name: 'Log' }));
    expect(log.getByText('Delivery sent by Bela (BDT) to Nadia')).toBeTruthy();
    expect(log.getByRole('button', { name: 'Download proof p.png' })).toBeTruthy();
    expect(dialog.getByText('Delivered')).toBeTruthy();
    expect(dialog.queryByRole('button', { name: /^Mark/ })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(within(table).getByText('maria').closest('tr')!, { key: 'Enter' });
    expect(within(screen.getByRole('dialog', { name: 'maria' })).getByText('Waiting for Nadia to send it.')).toBeTruthy();
  });

  it('Send update opens the send form in a popup', async () => {
    wrap(<UpdatesList view="bdt" />);
    fireEvent.click(screen.getByRole('button', { name: 'Send update' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Send update' }));
    expect(dialog.getByRole('group', { name: 'What are you sending?' })).toBeTruthy();
    expect(dialog.getByLabelText('Profile')).toBeTruthy();
    expect(dialog.getByRole('button', { name: 'Send' })).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Send update' })).toBeNull();
  });
});

describe('Sales: the profiles I hold', () => {
  it('has no profile filter, no send and no trash; Mark delivered asks for proof, then the status changes', async () => {
    wrap(<UpdatesList view="sales" />);
    const table = await screen.findByRole('table', { name: 'BDT updates' });
    expect(screen.queryByLabelText('Filter by profile')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send update' })).toBeNull();
    expect(within(table).queryByRole('button', { name: /^Delete update/ })).toBeNull();
    expect(request.mock.calls.some(([u]) => u === '/bdt-updates/profile-options')).toBe(false);

    fireEvent.click(within(table).getByText('maria').closest('tr')!);
    const view = within(screen.getByRole('dialog', { name: 'maria' }));
    expect(view.getByText('Send it to the client first, then mark it.')).toBeTruthy();
    fireEvent.click(view.getByRole('button', { name: 'Mark delivered' }));
    const step = within(screen.getByRole('dialog', { name: 'Mark delivered' }));
    expect((step.getByRole('button', { name: 'Mark delivered' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(step.getByRole('button', { name: 'Back' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'maria' })).getByRole('button', { name: 'Mark delivered' }));
    const again = within(screen.getByRole('dialog', { name: 'Mark delivered' }));
    const proof = new File(['x'], 'proof.png', { type: 'image/png' });
    fireEvent.change(again.getByLabelText('Proof that it was sent'), { target: { files: [proof] } });
    await again.findByText('proof.png');
    fireEvent.click(again.getByRole('button', { name: 'Mark delivered' }));
    const done = within(await screen.findByRole('dialog', { name: 'maria' }));
    expect(await done.findByText('Delivered')).toBeTruthy();
    expect(done.getByText('Marked delivered by Nadia', { exact: false })).toBeTruthy();
    expect(done.queryByRole('button', { name: 'Mark delivered' })).toBeNull();
    expect(upload).toHaveBeenCalledWith(proof, 'BDT_UPDATE_FILE');
    expect(request).toHaveBeenCalledWith('/bdt-updates/u1/sent', {
      method: 'POST',
      body: { proof: { key: 'BDT_UPDATE_FILE/me/1-proof.png', name: 'proof.png', contentType: 'image/png', size: 1 } },
    });
  });

  it('a WIP Update is marked with Mark sent; a done one has no button', async () => {
    requestFull.mockResolvedValue({
      data: [
        { ...update, id: 'u5', kind: 'UPDATE', clientName: 'wip update' },
        { ...update, id: 'u2', kind: 'UPDATE', status: 'SENT', clientName: 'sent client', sentBy: { id: 'h1', name: 'Nadia' }, sentAt: update.createdAt },
      ],
      meta: { page: 1, limit: 30, total: 2, totalPage: 1 },
    });
    wrap(<UpdatesList view="sales" />);
    const table = await screen.findByRole('table', { name: 'BDT updates' });
    fireEvent.click(within(table).getByText('wip update').closest('tr')!);
    expect(within(screen.getByRole('dialog', { name: 'wip update' })).getByRole('button', { name: 'Mark sent' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(within(table).getByText('sent client').closest('tr')!);
    expect(within(screen.getByRole('dialog', { name: 'sent client' })).queryByRole('button', { name: /^Mark/ })).toBeNull();
  });
});

describe('Super Admin: view only', () => {
  it('sees every update with no send, no trash and no mark buttons', async () => {
    wrap(<UpdatesList view="admin" />);
    const table = await screen.findByRole('table', { name: 'BDT updates' });
    expect(screen.queryByRole('button', { name: 'Send update' })).toBeNull();
    expect(within(table).queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByLabelText('Filter by profile')).toBeTruthy();
    fireEvent.click(within(table).getByText('maria').closest('tr')!);
    const dialog = within(screen.getByRole('dialog', { name: 'maria' }));
    expect(dialog.getByRole('button', { name: 'Download logo.pdf' })).toBeTruthy();
    expect(dialog.getByRole('list', { name: 'Log' })).toBeTruthy();
    expect(dialog.queryByRole('button', { name: /^Mark/ })).toBeNull();
  });
});
