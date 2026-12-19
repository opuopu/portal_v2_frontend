import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) }, ApiError: class extends Error {}  };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));

import { api } from '../src/lib/api';
import { SendAsUpdateDialog } from '../src/components/chat/send-as-update';
import { IssuesView } from '../src/components/work/issues-page';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => request.mockReset());
afterEach(cleanup);

describe('send as update', () => {
  it.each([
    ['OPERATION', 'WORK_UPDATE'],
    ['SALES', 'CLIENT_MESSAGE'],
  ])('a %s person posts a %s item to the project', async (side, kind) => {
    request.mockImplementation(async (path: string) => (path === '/work/me' ? { sides: [side], readOnly: false, teams: [] } : {}));
    wrap(<SendAsUpdateDialog projectId="p1" text="Shipped the proof" onClose={() => {}} />);
    const send = await screen.findByRole('button', { name: 'Send' });
    fireEvent.click(send);
    await waitFor(() =>
      expect(request).toHaveBeenCalledWith('/work/projects/p1/items', { method: 'POST', body: { kind, body: 'Shipped the proof' } }),
    );
  });

  it('shows no form for a person with no side', async () => {
    request.mockResolvedValue({ sides: [], readOnly: true, teams: [] });
    wrap(<SendAsUpdateDialog projectId="p1" text="hello there" onClose={() => {}} />);
    await screen.findByText(/cannot send updates/);
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  });
});

describe('issues page', () => {
  it('filters by project', async () => {
    request.mockResolvedValue({ counts: { open: 0, resolved: 0 }, items: [] });
    wrap(<IssuesView projectId="p9" />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/issues?filter=open&projectId=p9&page=1&limit=10'));
  });
});
