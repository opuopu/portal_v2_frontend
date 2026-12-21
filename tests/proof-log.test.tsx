import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0103: the Proof log page.

vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));
vi.mock('../src/lib/api', () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  return { ApiError, api: { request: vi.fn(), requestFull: vi.fn() } };
});

import { api } from '../src/lib/api';
import { ProofLogView } from '../src/components/flow/proof-log';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const requestFull = (api as unknown as { requestFull: ReturnType<typeof vi.fn> }).requestFull;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const meta = { page: 1, limit: 20, total: 1, totalPage: 1 };
const person = (fullName: string) => ({ id: fullName, fullName });
const file = (name: string) => ({ key: `X/${name}`, name, contentType: 'image/png', size: 2048 });

beforeEach(() => {
  request.mockReset();
  requestFull.mockReset();
  request.mockResolvedValue(null);
});
afterEach(cleanup);

describe('Proof log', () => {
  it('shows each sent message with who wrote, checked and sent it, and the files behind it', async () => {
    requestFull.mockImplementation(async (path: string) =>
      path.includes('kind=sent')
        ? {
            data: {
              kind: 'sent',
              items: [
                {
                  id: '1',
                  sentAt: '2026-12-20T10:00:00Z',
                  sentBy: person('Rina'),
                  proof: file('sent.png'),
                  project: { id: 'p1', name: 'aurora', clientUserId: 'aurora_home', profileName: 'web_harbor' },
                  orderNumber: 'FO1',
                  message: { id: 'm1', kind: 'WORK_UPDATE', delivery: true, body: 'Your website is complete', writtenBy: person('Tanim'), writtenAt: '2026-12-20T09:00:00Z', qcBy: person('Imran'), qcAt: '2026-12-20T09:30:00Z', files: [file('home.png')] },
                },
              ],
            },
            meta,
          }
        : { data: { kind: 'issues', items: [] }, meta: { ...meta, total: 0 } },
    );
    wrap(<ProofLogView />);
    const row = await screen.findByRole('listitem');
    expect(within(row).getByText('Delivery')).toBeTruthy();
    expect(within(row).getByText('Your website is complete')).toBeTruthy();
    expect(within(row).getByText(/Written by Tanim/)).toBeTruthy();
    expect(within(row).getByText(/Passed QC by Imran/)).toBeTruthy();
    expect(within(row).getByText(/Sent by Rina/)).toBeTruthy();
    expect(within(row).getByText('Attached by Operation')).toBeTruthy();
    expect(within(row).getByText('Proof from Sales')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Issues' }));
    await waitFor(() => expect(requestFull).toHaveBeenCalledWith(expect.stringContaining('kind=issues')));
    expect(await screen.findByText('No issues yet.')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'BD requests' })).toBeNull();
  });
});
