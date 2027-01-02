import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('@/lib/api', async (real) => ({ ...(await real<typeof import('@/lib/api')>()), api: { request: (path: string) => request(path) } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/org/org', () => ({ errorText: () => '', useOrgTree: () => ({ data: { units: [] } }) }));

import { ProjectDetail } from '../src/components/projects/project-detail';

afterEach(cleanup);

const project = (instructionUrl: string | null) => ({
  id: 'p1',
  orderNumber: 'FO123',
  orderDate: '2026-11-01T00:00:00.000Z',
  profileName: 'app_oreo',
  clientUserId: 'client_1',
  orderLink: null,
  instructionUrl,
  valueCents: null,
  category: null,
  status: 'ACTIVE',
  deadlineAt: null,
  notInSheetAt: null,
  team: { id: 't1', name: 'Team Astra' },
  serviceLine: { id: 's1', name: 'Web' },
  salesPerson: null,
  assignees: [],
});

describe('project detail without an instruction sheet', () => {
  it.each([null, ''])('says "Not found yet" for %j', async (url) => {
    request.mockImplementation(async (path: string) => (path === '/projects/p1' ? project(url) : null));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ProjectDetail id="p1" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Not found yet')).toBeTruthy();
  });
});
