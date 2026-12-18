import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-334 / ADR 0071 §6: a Sales member who does not hold the profile sees the server's sentence (it names nobody) with
// the way to My shift instead of an error; /my-work?profile=<id> starts filtered to that profile.

vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn() } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me', employeeId: 'E0' } }) }));

import { api, ApiError } from '../src/lib/api';
import { NotHeld, isNotHeld } from '../src/components/work/work-project';
import { useWorkFilters } from '../src/lib/work/filters';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

afterEach(cleanup);
beforeEach(() => {
  request.mockReset();
  window.localStorage.clear();
});

describe('T-334 · not held', () => {
  it('reads the server code: only a 403 PROFILE_NOT_HELD counts', () => {
    expect(isNotHeld(new ApiError(403, 'Held by Rahim — take the profile to open.', [], null, 'PROFILE_NOT_HELD'))).toBe(true);
    expect(isNotHeld(new ApiError(403, 'You cannot do this.'))).toBe(false);
    expect(isNotHeld(new ApiError(404, 'Project not found', [], null, 'PROFILE_NOT_HELD'))).toBe(false);
    expect(isNotHeld(new Error('x'))).toBe(false);
  });

  it('shows the sentence of the server and the way to My shift, with no name and no error wording', () => {
    const text = 'This client is on a profile you do not hold. Find the profile in My shift to take it.';
    render(<NotHeld message={text} />);
    expect(screen.getByRole('status').textContent).toContain(text);
    expect(screen.getByRole('link', { name: 'Open My shift' }).getAttribute('href')).toBe('/my-shift');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    cleanup();
    render(<NotHeld message="" />);
    expect(screen.getByRole('status').textContent).toContain(text);
  });
});

describe('T-334 · /my-work?profile=', () => {
  const me = { sides: ['SALES'], readOnly: false, teams: [], profiles: [{ id: 'p1', name: 'AppCake', teamId: 't1' }, { id: 'p2', name: 'Other', teamId: 't1' }] };

  it('starts the list on the linked profile, over the remembered selection', async () => {
    request.mockResolvedValue(me);
    window.localStorage.setItem('mywork.profileFilter.me', JSON.stringify(['p2']));
    const qc = client();
    const { result } = renderHook(() => useWorkFilters('mywork', undefined, ['p1']), { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(result.current.profileIds).toEqual(['p1']));
    expect(result.current.apply(new URLSearchParams()).get('profileIds')).toBe('p1');
  });

  it('ignores a profile id that is not one of the person’s profiles', async () => {
    request.mockResolvedValue(me);
    const qc = client();
    const { result } = renderHook(() => useWorkFilters('mywork', undefined, ['nope']), { wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider> });
    await waitFor(() => expect(result.current.ready).toBe(true));
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(result.current.profileIds).toEqual([]);
  });
});
