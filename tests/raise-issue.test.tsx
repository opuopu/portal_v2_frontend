import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', () => ({
  api: { request: vi.fn() },
  ApiError: class extends Error {},
}));

import { RaiseIssueDialog } from '../src/components/chat/raise-issue';
import { api } from '../src/lib/api';
import { buildSummary, suggestedRisk } from '../src/lib/issues/remarks';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const PROJECT = { id: 'p1', orderNumber: 'FO123', clientUserId: 'acme', profileName: 'Top Profile', valueCents: '125000' };

const open = (note = '') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RaiseIssueDialog projectId="p1" initialNote={note} onClose={() => undefined} />
    </QueryClientProvider>,
  );

beforeEach(() => request.mockReset());
afterEach(cleanup);

describe('quick remarks', () => {
  it('builds the summary from the picked remarks, then the note', () => {
    expect(buildSummary(['no-update', 'update'], ' call the client ')).toBe('Need an update. No update for a long time. call the client');
    expect(buildSummary([], '')).toBe('');
  });
  it('suggests the highest risk of the picked remarks', () => {
    expect(suggestedRisk([])).toBeNull();
    expect(suggestedRisk(['update', 'no-update'])).toBe('MEDIUM');
    expect(suggestedRisk(['update', 'quick-update'])).toBe('HIGH');
  });
});

describe('raise issue dialog', () => {
  it('takes the order from the project and cannot be sent without a remark', async () => {
    request.mockResolvedValue(PROJECT);
    open();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect((screen.getByRole('button', { name: 'Raise issue' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('one tap on a remark sets the risk and sends the order, summary and risk', async () => {
    request.mockImplementation(async (path: string) => (path === '/projects/p1' ? PROJECT : { id: 'i1' }));
    open();
    await waitFor(() => expect(request).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Need a quick update, or this may become serious' }));
    expect(screen.getByRole('button', { name: 'High' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Raise issue' }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/issues', {
        method: 'POST',
        body: { orderNumber: 'FO123', summary: 'Need a quick update, or this may become serious', riskLevel: 'HIGH' },
      }),
    );
    expect(await screen.findByText(/The team has been told/)).toBeTruthy();
  });

  it('a risk the person picked is kept when a remark is tapped later, and the link is sent', async () => {
    request.mockImplementation(async (path: string) => (path === '/projects/p1' ? PROJECT : { id: 'i1' }));
    open('Client asked twice');
    await waitFor(() => expect(request).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'Low' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deadline is at risk' }));
    expect(screen.getByRole('button', { name: 'Low' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.change(screen.getByLabelText(/Screenshot or order page link/), { target: { value: 'https://drive.example/x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Raise issue' }));
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/issues', {
        method: 'POST',
        body: { orderNumber: 'FO123', summary: 'Deadline is at risk. Client asked twice', riskLevel: 'LOW', screenshotUrl: 'https://drive.example/x' },
      }),
    );
  });
});
