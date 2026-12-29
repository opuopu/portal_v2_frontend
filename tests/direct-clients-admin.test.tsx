import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0140: the Direct Clients admin screens.

const { request, requestFull } = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});

import { PeoplePanel } from '../src/components/direct-clients/people-panel';
import { fillTemplate } from '../src/components/direct-clients/shared';
import { phoneError, splitInternational } from '../src/lib/direct-clients/phone';

const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

const panel = {
  opsManager: { value: { id: 'm1', name: 'Opu' }, editable: false, lockedBy: 'Super Admin or Sales Leader' },
  team: { value: { id: 't1', name: 'Code Crafters' }, editable: false, lockedBy: 'Super Admin' },
  opsPeople: {
    items: [
      { id: 'tl', name: 'Jusef', badge: 'Team Leader', checked: true, fixed: true },
      { id: 'u1', name: 'Raju', badge: 'Member', checked: false, fixed: false },
      { id: 'h1', name: 'Sumon', badge: 'Helper', checked: true, fixed: false },
    ],
    editable: true,
    canAddOtherTeam: false,
  },
  salesTeam: { value: null, editable: false, lockedBy: 'Super Admin or Ops Manager' },
  salesPeople: { items: [], editable: false },
  memberCount: 2,
};

// The server keeps what was saved.
const after = { ...panel, memberCount: 3, opsPeople: { ...panel.opsPeople, items: panel.opsPeople.items.map((p) => ({ ...p, checked: true })) } };

beforeEach(() => {
  let current: unknown = panel;
  request.mockReset().mockImplementation(async (url: string, opts?: { method?: string }) => {
    if (url === '/direct-clients/me') return { roles: ['TEAM_LEADER'] };
    if (opts?.method === 'PUT') current = after;
    return current;
  });
});
afterEach(cleanup);

describe('phone numbers', () => {
  it('reads the country from + and 00, and checks the number', () => {
    expect(splitInternational('+44 7400 123456')).toEqual({ country: 'GB', number: '7400123456' });
    expect(splitInternational('008801712345678')).toEqual({ country: 'BD', number: '1712345678' });
    expect(splitInternational('01712345678')).toBeNull();
    expect(phoneError({ country: 'BD', number: '01712345678' })).toBe('');
    expect(phoneError({ country: 'BD', number: '12' })).toBe('This is not a valid number for Bangladesh');
  });
});

describe('templates', () => {
  it('fills named and numbered placeholders and marks empty ones', () => {
    const t = { id: 't', name: 'Welcome', language: 'en', category: 'UTILITY', variables: ['name', 'project'], body: 'Hi {{1}}, about {{project}}' };
    expect(fillTemplate(t, { name: 'David' })).toBe('Hi David, about [project]');
  });
});

describe('People panel', () => {
  it('shows locks and empty states, and saves only the chosen people', async () => {
    const onSaved = vi.fn();
    wrap(<PeoplePanel clientId="c1" layout="side" onSaved={onSaved} />);
    expect(await screen.findByText('Super Admin or Sales Leader')).toBeTruthy();
    expect(screen.getByText('None yet — can be added any time')).toBeTruthy();
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect((screen.getByRole('checkbox', { name: /Jusef/ }) as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox', { name: /Raju/ }));
    fireEvent.click(save);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(request).toHaveBeenCalledWith('/direct-clients/c1/people', {
      method: 'PUT',
      body: { opsManagerId: 'm1', teamId: 't1', salesTeamId: null, opsMemberIds: ['u1'], otherTeamIds: ['h1'], salesMemberIds: [] },
    });
    expect(await screen.findByText('Saved.')).toBeTruthy();
  });
});
