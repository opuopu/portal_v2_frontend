import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));
vi.mock('../src/lib/auth/access', () => ({ useAccess: vi.fn() }));

import { ProblemCountView } from '../src/components/sync/problem-count';
import { SheetProblems } from '../src/components/sync/sheet-problems';
import { api } from '../src/lib/api';
import { useAccess } from '../src/lib/auth/access';
import { allInstructions, instructionFor } from '../src/lib/sync/instructions';

const requestFull = api.requestFull as unknown as ReturnType<typeof vi.fn>;
const request = api.request as unknown as ReturnType<typeof vi.fn>;
const access = useAccess as unknown as ReturnType<typeof vi.fn>;

const issue = (over: Record<string, unknown> = {}) => ({ id: 'i1', sheetRow: 57, orderNumber: 'FO9', reason: 'UNKNOWN_TEAM', detail: 'Ghost Team | Ann', firstSeenAt: '2026-11-26T08:00:00Z', resolvedAt: null, ...over });

describe('instructions for the sheet', () => {
  it('tells the person what to write, per reason', () => {
    expect(instructionFor(issue())).toBe('Row 57, order FO9: Delivered By "Ghost Team | Ann" matches no team. Write it as "Team Name | Person" using the team\'s exact name from the portal, or ask a Head to map the text.');
    expect(instructionFor(issue({ reason: 'UNKNOWN_EMPLOYEE', detail: 'E999' }))).toContain('employee ID "E999" is not in the portal');
    expect(instructionFor(issue({ reason: 'MISSING_REQUIRED_VALUE', detail: 'Client User ID' }))).toContain('fill in the empty cell: Client User ID');
    expect(instructionFor(issue({ reason: 'MISSING_REQUIRED_VALUE', detail: 'Client User ID, Profile Name' }))).toContain('empty cells: Client User ID, Profile Name');
    expect(instructionFor(issue({ reason: 'BAD_VALUE', detail: 'Order status: Done' }))).toContain('NRA, WIP, Delivered, Revision, Issues or Cancelled');
    expect(instructionFor(issue({ reason: 'BAD_VALUE', detail: 'Delivered Amount: lots' }))).toContain('$1,250.50');
    expect(instructionFor(issue({ reason: 'DUPLICATE_ORDER_NUMBER', detail: null }))).toContain('already used on an earlier row');
    expect(instructionFor(issue({ reason: 'MISSING_INSTRUCTION_SHEET', detail: 'Instruction Sheet is empty' }))).toContain('Instruction Sheet link is empty');
    expect(instructionFor(issue({ reason: 'BAD_AMOUNT', detail: 'Delivered Amount: lots' }))).toContain('$1,250.50');
  });

  it('says when no sheet change is needed', () => {
    expect(instructionFor(issue({ detail: 'Loose Team | Bob (the team has no service line)' }))).toContain('No sheet change is needed');
    expect(instructionFor(issue({ detail: 'Shared | Ann (more than one team has this name; map the text)' }))).toContain('No sheet change is needed');
  });

  it('names the owner of a row, or just the ID when the person is not in the portal', () => {
    expect(allInstructions([issue({ owner: { employeeId: 'E100', fullName: 'Sam Seller' } })])).toContain('Owner: Sam Seller (E100).');
    expect(allInstructions([issue({ owner: { employeeId: 'E999', fullName: null } })])).toContain('Owner: E999.');
    expect(allInstructions([issue({ owner: null })])).not.toContain('Owner');
  });

  it('joins every row into one message, and is empty when nothing waits', () => {
    expect(allInstructions([issue(), issue({ sheetRow: 60, orderNumber: null, reason: 'BAD_VALUE', detail: null })]).split('\n')).toHaveLength(3);
    expect(allInstructions([])).toBe('');
  });
});

describe('sheet problems page', () => {
  const show = () =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SheetProblems />
      </QueryClientProvider>,
    );
  beforeEach(() => {
    requestFull.mockReset();
    request.mockReset();
    request.mockResolvedValue([{ id: 's1', isCurrent: true, spreadsheetId: 'abc123' }]);
  });
  afterEach(cleanup);

  it('refuses people who may not see it and never asks the server', () => {
    access.mockReturnValue({ isLoading: false, data: { capabilities: {} } });
    show();
    expect(screen.getByText(/You cannot open the sheet problems/)).toBeTruthy();
    expect(requestFull).not.toHaveBeenCalled();
  });

  it('lists each row with its instruction, a sheet link, and filters by reason', async () => {
    access.mockReturnValue({ isLoading: false, data: { capabilities: { canRegisterSheet: true } } });
    requestFull.mockResolvedValue({ data: [issue({ owner: { employeeId: 'E100', fullName: 'Sam Seller' } })], meta: { page: 1, limit: 50, total: 1, totalPage: 1 } });
    show();
    expect(await screen.findByText(/matches no team/)).toBeTruthy();
    expect(screen.getByText('1 row waiting')).toBeTruthy();
    expect(screen.getByText('Owner: Sam Seller (E100)')).toBeTruthy();
    expect((await screen.findByRole('link', { name: 'Open the sheet' })).getAttribute('href')).toBe('https://docs.google.com/spreadsheets/d/abc123/edit');
    expect(requestFull).toHaveBeenCalledWith('/sync-issues?page=1&limit=50&scope=main');
    fireEvent.click(screen.getByRole('button', { name: 'Instruction sheet missing' }));
    await waitFor(() => expect(requestFull).toHaveBeenLastCalledWith('/sync-issues?page=1&limit=50&reason=MISSING_INSTRUCTION_SHEET'));
    fireEvent.click(screen.getByRole('button', { name: 'Other problems' }));
    await waitFor(() => expect(requestFull).toHaveBeenLastCalledWith('/sync-issues?page=1&limit=50&scope=other'));
  });

  it('says so when every row imported', async () => {
    access.mockReturnValue({ isLoading: false, data: { capabilities: { canMapTeamNames: true } } });
    requestFull.mockResolvedValue({ data: [], meta: { page: 1, limit: 50, total: 0, totalPage: 0 } });
    show();
    expect(await screen.findByText('Nothing is waiting. Every row imported.')).toBeTruthy();
  });
});

describe('problem count', () => {
  afterEach(cleanup);
  it('shows the number, and nothing for zero', () => {
    render(<ProblemCountView count={3} />);
    expect(screen.getByTestId('problem-count').textContent).toBe('3 not imported');
    cleanup();
    const { container } = render(<ProblemCountView count={0} />);
    expect(container.textContent).toBe('');
  });
});
