import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const request = vi.fn();
vi.mock('../src/lib/api', async (actual) => {
  const real = await actual<typeof import('../src/lib/api')>();
  return { ...real, api: { request: (...args: unknown[]) => request(...args) } };
});
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ status: 'authenticated', user: { id: 'me', name: 'Roni Hasan' } }) }));

import { ApiError } from '../src/lib/api';
import { ChangeLead } from '../src/components/team/team-lead';

const show = (props: Partial<React.ComponentProps<typeof ChangeLead>> = {}) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ChangeLead teamId="t1" teamName="Alpha" startOpen {...props} />
    </QueryClientProvider>,
  );
const saves = () => request.mock.calls.filter((c) => c[0] === '/org-units/t1/lead');
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const pick = async (label: string) => {
  fireEvent.change(screen.getByLabelText(label), { target: { value: 'San' } });
  fireEvent.click(await screen.findByRole('button', { name: /^Sanjid Ahmed/ }));
};

beforeEach(() => {
  request.mockReset();
  request.mockImplementation((path: string) => Promise.resolve(path.startsWith('/memberships/candidates') ? [{ id: 'u2', employeeId: 'E2', fullName: 'Sanjid Ahmed' }] : {}));
});
afterEach(cleanup);

describe('take the lead', () => {
  it('says what changes, then saves the viewer as Lead', async () => {
    show({ canTakeLead: true, currentLead: 'Nadia Karim' });
    expect(screen.getByText('or choose a team member')).toBeTruthy();
    click('Take the lead');
    expect(saves()).toHaveLength(0);
    expect(screen.getByText('Nadia Karim becomes a member')).toBeTruthy();
    expect(screen.getByText("You join this team's client chats as Team leader.")).toBeTruthy();
    click('Take the lead');
    await waitFor(() => expect(saves()).toHaveLength(1));
    expect(saves()[0][1]).toEqual({ method: 'PATCH', body: { userId: 'me' } });
  });

  it('an old Lead who is a Manager leaves the team', () => {
    show({ canTakeLead: true, currentLead: 'Nadia Karim', currentLeadIsManager: true });
    click('Take the lead');
    expect(screen.getByText('Nadia Karim leaves this team')).toBeTruthy();
    expect(screen.queryByText(/becomes a member/)).toBeNull();
  });

  it('a team with no Lead has no "becomes a member" line', () => {
    show({ canTakeLead: true, hasLead: false });
    click('Take the lead');
    expect(screen.getByText('This team has no Lead now.')).toBeTruthy();
    expect(screen.queryByText(/becomes a member/)).toBeNull();
  });

  it('is off while saving, so a second click does nothing', async () => {
    request.mockImplementation(() => new Promise(() => undefined));
    show({ canTakeLead: true, currentLead: 'Nadia Karim' });
    click('Take the lead');
    click('Take the lead');
    const saving = (await screen.findByRole('button', { name: 'Saving…' })) as HTMLButtonElement;
    expect(saving.disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Back' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(saving);
    expect(saves()).toHaveLength(1);
  });

  it.each([
    [409, 'The Lead of this team changed a moment ago. Close and open it again to see who leads it now.'],
    [403, "You can no longer change this team's Lead. It may have moved to another line."],
  ])('explains a %i and offers only Close', async (status, text) => {
    request.mockRejectedValue(new ApiError(status, 'x'));
    show({ canTakeLead: true, currentLead: 'Nadia Karim' });
    click('Take the lead');
    click('Take the lead');
    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
  });
});

describe('choosing a person', () => {
  it('a Lead handing over is told they leave the team', async () => {
    show({ iLead: true, currentLead: 'Roni Hasan' });
    expect(screen.getByText('You lead this team.')).toBeTruthy();
    await pick('Give the lead to a team member');
    expect(screen.getByText('You leave this team')).toBeTruthy();
    click('Make Lead');
    await waitFor(() => expect(saves()[0][1]).toEqual({ method: 'PATCH', body: { userId: 'u2' } }));
  });

  it('confirms first, and Back returns to the search', async () => {
    show({ currentLead: 'Nadia Karim' });
    await pick('Team Lead (name or employee ID)');
    expect(screen.getByText('Nadia Karim becomes a member')).toBeTruthy();
    expect(saves()).toHaveLength(0);
    click('Back');
    expect(screen.getByLabelText('Team Lead (name or employee ID)')).toBeTruthy();
  });
});

describe('adding an Operations Manager', () => {
  it('confirms first and says they keep their team', async () => {
    request.mockImplementation((path: string) => Promise.resolve(path.startsWith('/memberships/candidates') ? [{ id: 'u2', employeeId: 'E2', fullName: 'Sanjid Ahmed', leadsTeam: 'Alpha' }] : {}));
    show({ teamName: 'Design', who: 'Operations Manager', several: true });
    await pick('Operations Manager');
    expect(screen.getByText('Sanjid Ahmed becomes an Operations Manager of Design.')).toBeTruthy();
    expect(screen.getByText('Sanjid Ahmed stays Lead of Alpha.')).toBeTruthy();
    expect(saves()).toHaveLength(0);
    click('Make Operations Manager');
    await waitFor(() => expect(saves()).toHaveLength(1));
  });
});
