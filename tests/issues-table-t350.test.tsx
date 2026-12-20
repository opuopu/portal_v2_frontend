import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  const requestFull = async (p: string) => {
    const r = await request(p);
    return r?.paged ?? { data: r, meta: null };
  };
  return { api: { request, requestFull }, ApiError: class extends Error {} };
});

import { api } from '../src/lib/api';
import { IssuesView } from '../src/components/work/issues-page';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const person = { id: 'u', fullName: 'Nadia Rahman' };
const issue = {
  id: 'i1',
  reason: 'CUSTOM',
  reasonLabel: 'Client unhappy',
  summary: 'The client says the logo colours are wrong again.',
  status: 'RESOLVED',
  version: 1,
  createdAt: new Date().toISOString(),
  raisedBy: person,
  resolvedBy: { id: 'r', fullName: 'Karim Ops' },
  resolvedAt: new Date().toISOString(),
  project: { id: 'p1', orderNumber: 'ORD-1', name: 'Harbor Bites', clientName: 'Harbor', profileName: 'X' },
  canChangeStatus: true,
  statusChoices: ['OPEN'],
  files: [
    { key: 'a', name: 'brief.pdf', contentType: 'application/pdf', size: 10, proof: false },
    { key: 'b', name: 'wrong.png', contentType: 'image/png', size: 10, proof: false },
    { key: 'c', name: 'fixed.png', contentType: 'image/png', size: 10, proof: true },
  ],
};
const calls = (prefix: string) => request.mock.calls.map((c) => c[0] as string).filter((u) => u?.startsWith(prefix));

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (url: string) => {
    if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [] };
    if (url.startsWith('/projects?search=')) return [{ id: 'p9', orderNumber: 'ORD-9', clientUserId: 'Acme', profileName: 'shop' }];
    if (url.startsWith('/files/download-url')) return { url: 'https://files.test/x.png' };
    return { paged: { data: { counts: { open: 0, resolved: 1 }, items: [issue] }, meta: { page: 1, limit: 20, total: 1, totalPage: 1 } } };
  });
});
afterEach(cleanup);

describe('Issues table (T-350)', () => {
  it('lists every status change with its person in the activity', async () => {
    const changes = [
      { to: 'WIP', by: { id: 'm', fullName: 'Raju Ahmed' }, at: new Date().toISOString() },
      { to: 'RESOLVED', by: { id: 'r', fullName: 'Karim Ops' }, at: new Date().toISOString() },
    ];
    request.mockImplementation(async (url: string) =>
      url === '/work/me' ? { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [] } : { paged: { data: { counts: { open: 0, resolved: 1 }, items: [{ ...issue, statusChanges: changes }] }, meta: { page: 1, limit: 20, total: 1, totalPage: 1 } } },
    );
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Client unhappy' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/Work started by Raju Ahmed/)).toBeTruthy();
    expect(within(dialog).getAllByText(/Resolved by Karim Ops/)).toHaveLength(1);
  });

  it('shows one compact row and keeps the long text out of the table', async () => {
    wrap(<IssuesView />);
    expect(await screen.findByRole('table', { name: 'Issues' })).toBeTruthy();
    for (const h of ['Issue', 'Client', 'Team', 'Raised by', 'Reply or age', 'Status']) expect(screen.getByRole('columnheader', { name: h })).toBeTruthy();
    expect(screen.getByText('Client unhappy')).toBeTruthy();
    // The client cell reads the client with the order number under it; the order name stays in the tooltip.
    const row = screen.getByRole('row', { name: /Client unhappy/ });
    expect(within(row).getByText('Harbor')).toBeTruthy();
    expect(within(row).getByText('ORD-1')).toBeTruthy();
    expect(screen.queryByText(/logo colours/)).toBeNull();
    expect(screen.queryByText('wrong.png')).toBeNull();
  });

  it('an issue with the reason Custom shows its own text in place of the word', async () => {
    request.mockImplementation(async (url: string) =>
      url === '/work/me'
        ? { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [] }
        : { paged: { data: { counts: { open: 1, resolved: 0 }, items: [{ ...issue, reasonLabel: 'Custom' }] }, meta: { page: 1, limit: 20, total: 1, totalPage: 1 } } },
    );
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: issue.summary }));
    expect(screen.getByRole('dialog', { name: 'Issue' })).toBeTruthy();
    expect(screen.queryByText('Custom')).toBeNull();
  });

  it('a click on the row opens the description, thumbnails, proof, activity and actions', async () => {
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Client unhappy' }));
    const dialog = screen.getByRole('dialog', { name: 'Client unhappy' });
    expect(dialog.textContent).toContain('The client says the logo colours are wrong again.');
    expect(dialog.textContent).toContain('Attachments (2)');
    expect(dialog.textContent).toContain('Proof (1)');
    expect(screen.getByRole('button', { name: 'Open fixed.png' })).toBeTruthy();
    expect(dialog.textContent).toContain('Raised by Nadia Rahman');
    expect(dialog.textContent).toContain('Resolved by Karim Ops');
    expect(screen.getByRole('link', { name: 'Open order' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change status' }));
    expect(await screen.findByRole('dialog', { name: /status/i })).toBeTruthy();
  });

  it('sends the date range and the picked project, and goes back to page 1', async () => {
    wrap(<IssuesView />);
    await screen.findByRole('table', { name: 'Issues' });
    // The rarely used filters sit behind one Filters button.
    fireEvent.click(screen.getByRole('button', { name: /^Filters/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Date range' }));
    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));
    await waitFor(() => expect(calls('/work/issues').at(-1)).toMatch(/from=\d{4}-\d{2}-\d{2}/));
    const from = /from=([\d-]+)/.exec(calls('/work/issues').at(-1)!)![1];
    expect(calls('/work/issues').at(-1)).toMatch(/to=\d{4}-\d{2}-\d{2}/);

    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'ord' } });
    fireEvent.click(await screen.findByRole('button', { name: 'ORD-9 · Acme · shop' }));
    await waitFor(() => expect(calls('/work/issues').at(-1)).toContain('projectId=p9'));
    expect(calls('/work/issues').at(-1)).toContain(`from=${from}`);
    expect(calls('/projects?search=ord')[0]).toBe('/projects?search=ord&limit=8');

    fireEvent.click(screen.getByRole('button', { name: 'Clear project' }));
    await waitFor(() => expect(calls('/work/issues').at(-1)).not.toContain('projectId='));
  });
});
