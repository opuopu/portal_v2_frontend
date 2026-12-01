import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
vi.mock('../src/lib/api', () => {
  const request = vi.fn();
  return { api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: null }) }, ApiError: class extends Error {}  };
});

import { api } from '../src/lib/api';
import { ChangeStatusDialog, RaiseIssueForm } from '../src/components/work/work-dialogs';
import { MeetingsView } from '../src/components/work/meetings-page';
import { ProjectPane } from '../src/components/work/work-project';
import type { IssueRow, ProjectView } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => request.mockReset());
afterEach(cleanup);

describe('raise issue', () => {
  it('needs remarks for Custom but not for the other reasons', () => {
    wrap(<RaiseIssueForm projectId="p1" onClose={() => {}} onDone={() => {}} />);
    const submit = screen.getByRole('button', { name: 'Raise issue' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Client may cancel' }));
    expect(submit.disabled).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: 'Custom' }));
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Remarks (required)'), { target: { value: 'Needs a call' } });
    expect(submit.disabled).toBe(false);
  });
});

describe('change issue status', () => {
  const issue = { id: 'i1', status: 'OPEN', version: 2 } as IssueRow;
  it('keeps Save disabled without a note and sends status, note and version', async () => {
    request.mockResolvedValue({});
    const done = vi.fn();
    wrap(<ChangeStatusDialog issue={issue} onClose={() => {}} onDone={done} />);
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'WIP' } });
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Note (required)'), { target: { value: 'Working on it' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(request).toHaveBeenCalledWith('/issues/i1/status', { method: 'POST', body: { status: 'WIP', note: 'Working on it', version: 2 } });
  });
});

describe('meetings page', () => {
  it('shows the upcoming and past counts in the filter and Reschedule only when allowed', async () => {
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
    request.mockResolvedValue({
      counts: { upcoming: 2, past: 5 },
      items: [
        { id: 'm1', scheduledAt: soon, note: 'Zoom link', scheduledBy: { id: 'u', fullName: 'Nadia Rahman' }, project: { id: 'p1', orderNumber: 'ORD-1', clientName: 'Harbor Bites', profileName: 'X' }, canChange: true },
        { id: 'm2', scheduledAt: soon, note: null, scheduledBy: { id: 'u', fullName: 'Nadia Rahman' }, project: { id: 'p2', orderNumber: 'ORD-2', clientName: 'Acme', profileName: 'Y' }, canChange: false },
      ],
    });
    wrap(<MeetingsView />);
    expect(await screen.findByRole('tab', { name: 'Upcoming · 2' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Past · 5' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Reschedule' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Cancel meeting' })).toHaveLength(1);
    expect(screen.getAllByText('Scheduled by Nadia Rahman')).toHaveLength(2);
  });
});

describe('project header buttons', () => {
  const view = (mySide: 'SALES' | 'OPERATION'): ProjectView => ({
    project: { id: 'p1', orderNumber: 'ORD-1', clientName: 'Harbor Bites', profileName: 'X', status: 'WIP', dueAt: null, operationTeam: 'Ops A', salesTeam: 'Sales A' },
    mySide,
    readOnly: false,
    issueOpen: false,
    nextMeeting: null,
    lastEventId: '0',
    syncedAt: new Date().toISOString(),
    items: [],
    events: [],
  });
  const open = async (side: 'SALES' | 'OPERATION') => {
    request.mockImplementation(async (path?: string) => (path?.startsWith('/work/projects/p1') ? view(side) : { OPERATION: [], SALES: [] }));
    wrap(<ProjectPane projectId="p1" focusId={null} notify={() => {}} offline={false} onBack={() => {}} />);
    await screen.findByText('Harbor Bites');
  };

  it('shows Raise issue and Schedule meeting for Sales', async () => {
    await open('SALES');
    expect(screen.getByRole('button', { name: 'Raise issue' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Schedule meeting' })).toBeTruthy();
  });

  it('hides them for Operation', async () => {
    await open('OPERATION');
    expect(screen.queryByRole('button', { name: 'Raise issue' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Schedule meeting' })).toBeNull();
  });
});
