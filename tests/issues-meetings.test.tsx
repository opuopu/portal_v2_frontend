import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search), usePathname: () => window.location.pathname, useRouter: () => ({ push: () => undefined, replace: (to: string) => window.history.replaceState(null, '', to) }) }));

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
  // A reply shaped { paged: { data, meta } } carries paging meta; anything else is plain data.
  const requestFull = async (p: string) => {
    const r = await request(p);
    return r?.paged ?? { data: r, meta: null };
  };
  return { api: { request, requestFull }, ApiError: class extends Error {} };
});

import { api } from '../src/lib/api';
import { ChangeStatusDialog, RaiseIssueForm } from '../src/components/work/work-dialogs';
import { IssuesView } from '../src/components/work/issues-page';
import { IssueFiles } from '../src/components/work/issue-files';
import { uploadAttachment } from '../src/lib/update-sheet/files';
import { MeetingsView } from '../src/components/work/meetings-page';
import { ProjectPane } from '../src/components/work/work-project';
import type { IssueRow, ProjectView } from '../src/lib/work/v2';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const upload = uploadAttachment as unknown as ReturnType<typeof vi.fn>;
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => request.mockReset());
afterEach(cleanup);

describe('raise issue', () => {
  it('needs a file, and remarks for Custom but not for the other reasons', async () => {
    wrap(<RaiseIssueForm projectId="p1" onClose={() => {}} onDone={() => {}} />);
    const submit = screen.getByRole('button', { name: 'Raise issue' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Client may cancel' }));
    // ADR 0103: nothing is raised without a screenshot or a file.
    expect(submit.disabled).toBe(true);
    fireEvent.drop(document.querySelector('[data-issue-drop]') as HTMLElement, { dataTransfer: { files: [new File(['x'], 'shot.png', { type: 'image/png' })] } });
    await waitFor(() => expect(submit.disabled).toBe(false));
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
    // Resolved is what people come here for, so it is picked first.
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('RESOLVED');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'WIP' } });
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Note (required)'), { target: { value: 'Working on it' } });
    expect(save.disabled).toBe(false);
    fireEvent.click(save);
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(request).toHaveBeenCalledWith('/issues/i1/status', { method: 'POST', body: { status: 'WIP', note: 'Working on it', version: 2, attachments: [] } });
  });

  // ADR 0080: Resolved needs the note and a screenshot as proof.
  // ADR 0084: an image or a file counts as proof.
  it('Resolve stays disabled until there is a note and a file, then uploads it as proof', async () => {
    request.mockResolvedValue({});
    upload.mockResolvedValue('ISSUE_ATTACHMENT/u1/k-fixed.png');
    const done = vi.fn();
    wrap(<ChangeStatusDialog issue={{ ...issue, statusChoices: ['RESOLVED', 'WIP'] } as IssueRow} onClose={() => {}} onDone={done} />);
    const save = screen.getByRole('button', { name: 'Resolve' }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText('What was done (required)'), { target: { value: 'Sent the fixed logo' } });
    expect(save.disabled).toBe(true);
    const input = screen.getByLabelText('Choose files') as HTMLInputElement;
    expect(input.accept).toContain('pdf');
    fireEvent.change(input, { target: { files: [new File(['x'], 'fixed.png', { type: 'image/png' })] } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledWith(expect.any(File), 'ISSUE_ATTACHMENT');
    expect(request).toHaveBeenCalledWith('/issues/i1/status', {
      method: 'POST',
      body: {
        status: 'RESOLVED',
        note: 'Sent the fixed logo',
        version: 2,
        attachments: [{ key: 'ISSUE_ATTACHMENT/u1/k-fixed.png', name: 'fixed.png', contentType: 'image/png', size: 1 }],
      },
    });
  });
});

describe('issue files (ADR 0080)', () => {
  it('Raise issue takes dropped files and sends them with the issue', async () => {
    request.mockResolvedValue({});
    upload.mockResolvedValue('ISSUE_ATTACHMENT/u1/k-shot.png');
    const done = vi.fn();
    wrap(<RaiseIssueForm projectId="p1" onClose={() => {}} onDone={done} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Client may cancel' }));
    const drop = document.querySelector('[data-issue-drop]') as HTMLElement;
    fireEvent.drop(drop, { dataTransfer: { files: [new File(['xy'], 'shot.png', { type: 'image/png' })] } });
    expect(await screen.findByRole('button', { name: 'Remove shot.png' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Raise issue' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(request).toHaveBeenCalledWith('/work/projects/p1/issues', {
      method: 'POST',
      body: { reason: 'CLIENT_MAY_CANCEL', attachments: [{ key: 'ISSUE_ATTACHMENT/u1/k-shot.png', name: 'shot.png', contentType: 'image/png', size: 2 }] },
    });
  });

  it('the issue card shows the files, the proof under its own label', () => {
    render(
      <IssueFiles
        files={[
          { key: 'a', name: 'brief.pdf', contentType: 'application/pdf', size: 10, proof: false },
          { key: 'b', name: 'fixed.png', contentType: 'image/png', size: 10, proof: true },
        ]}
      />,
      { wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider> },
    );
    expect(screen.getByText('brief.pdf')).toBeTruthy();
    expect(screen.getByText('Proof')).toBeTruthy();
    expect(screen.getByText('fixed.png')).toBeTruthy();
  });
});

describe('meetings page', () => {
  it('shows the upcoming and past counts in the filter and Reschedule only when allowed', async () => {
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
    request.mockResolvedValue({
      counts: { upcoming: 2, past: 5 },
      items: [
        {
          id: 'm1',
          scheduledAt: soon,
          note: 'Zoom link',
          scheduledBy: { id: 'u', fullName: 'Nadia Rahman' },
          project: { id: 'p1', orderNumber: 'ORD-1', clientName: 'Harbor Bites', profileName: 'X' },
          canChange: true,
        },
        {
          id: 'm2',
          scheduledAt: soon,
          note: null,
          scheduledBy: { id: 'u', fullName: 'Nadia Rahman' },
          project: { id: 'p2', orderNumber: 'ORD-2', clientName: 'Acme', profileName: 'Y' },
          canChange: false,
        },
      ],
    });
    wrap(<MeetingsView />);
    expect(await screen.findByRole('tab', { name: /^Upcoming\s*2$/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Completed\s*5$/ })).toBeTruthy();
    // T-351: the table has a View details button per row; Reschedule and Cancel meeting are in the dialog, only on a meeting the person may change.
    expect(screen.getAllByRole('button', { name: /^View details of/ })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^View details of/ })[1]);
    expect(screen.queryByRole('button', { name: 'Reschedule' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getAllByRole('button', { name: /^View details of/ })[0]);
    expect(screen.getAllByRole('button', { name: 'Reschedule' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Cancel meeting' })).toHaveLength(1);
    expect(screen.getAllByText('Nadia Rahman').length).toBeGreaterThan(0);
  });
});

// T-323: numbered pages on both lists.
describe('paged lists', () => {
  const person = { id: 'u', fullName: 'Nadia Rahman' };
  const pageOf = (url = '') => Number(new URL(`http://x${url}`).searchParams.get('page'));
  const calls = (prefix: string) => request.mock.calls.map((c) => c[0] as string).filter((u) => u?.startsWith(prefix));
  const issue = (id: string) => ({
    id,
    reason: 'CUSTOM',
    reasonLabel: `Issue ${id}`,
    summary: null,
    status: 'OPEN',
    version: 1,
    createdAt: new Date().toISOString(),
    raisedBy: person,
    resolvedBy: null,
    resolvedAt: null,
    project: { id: 'p1', orderNumber: 'ORD-1', name: 'Harbor Bites', clientName: 'Harbor', profileName: 'X' },
    canChangeStatus: true,
  });
  const meeting = (id: string, at: number) => ({
    id,
    scheduledAt: new Date(at).toISOString(),
    note: null,
    scheduledBy: person,
    project: { id, orderNumber: id, name: `Project ${id}`, clientName: `Client ${id}`, profileName: 'Y' },
    canChange: true,
  });

  it('issues: the Pager shows, changes the page, scrolls up, and a filter change goes back to page 1', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    request.mockImplementation(async (url?: string) => {
      if (url === '/work/me') return { sides: ['SALES'], readOnly: false, teams: [], profiles: [] };
      const page = pageOf(url);
      return { paged: { data: { counts: { open: 45, resolved: 7 }, items: [issue(`i${page}`)] }, meta: { page, limit: 20, total: 45, totalPage: 3 } } };
    });
    wrap(<IssuesView />);
    expect(await screen.findByText('Issue i1')).toBeTruthy();
    expect(screen.getByText('Page 1 of 3')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Previous' }) as HTMLButtonElement).disabled).toBe(true);
    // The pill counts are the whole set, not the page.
    expect(screen.getByRole('tab', { name: /^Open\s*45$/ })).toBeTruthy();
    expect(calls('/work/issues')).toEqual(['/work/issues?filter=open&page=1&limit=10']);
    // T-350: one table row (type, project, who and when); the actions sit in the details dialog.
    expect(screen.getByText('Harbor')).toBeTruthy();
    expect(screen.getByText('Nadia Rahman')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Issue i1' }));
    expect(screen.getByRole('link', { name: 'Open order' }).getAttribute('href')).toBe('/orders/p1');
    expect(screen.getByRole('button', { name: 'Change status' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Issue i2')).toBeTruthy();
    expect(screen.queryByText('Issue i1')).toBeNull();
    expect(screen.getByText('Page 2 of 3')).toBeTruthy();
    expect(scroll).toHaveBeenCalled();
    expect(calls('/work/issues').at(-1)).toBe('/work/issues?filter=open&page=2&limit=10');

    fireEvent.click(screen.getByRole('tab', { name: /^Resolved/ }));
    await waitFor(() => expect(calls('/work/issues').at(-1)).toBe('/work/issues?filter=resolved&page=1&limit=10'));
    expect(await screen.findByText('Page 1 of 3')).toBeTruthy();
  });

  it('issues: a single page shows the count and no page buttons', async () => {
    request.mockImplementation(async (url: string) =>
      url === '/work/me'
        ? { sides: ['SALES'], readOnly: false, teams: [], profiles: [] }
        : { paged: { data: { counts: { open: 1, resolved: 0 }, items: [issue('i1')] }, meta: { page: 1, limit: 20, total: 1, totalPage: 1 } } },
    );
    wrap(<IssuesView />);
    await screen.findByText('Issue i1');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).toBeNull();
    expect(screen.getByText('1 to 1 of 1')).toBeTruthy();
  });

  it('issues: a member gets only Start work; a Leader also changes the status (ADR 0102 §16)', async () => {
    const list = (statusChoices: string[]) =>
      request.mockImplementation(async (url: string) => {
        if (!url) return {};
        if (url === '/work/me') return { sides: ['OPERATION'], readOnly: false, teams: [], profiles: [] };
        if (url.startsWith('/work/issues?')) return { paged: { data: { counts: { open: 1, resolved: 0 }, items: [{ ...issue('i1'), statusChoices }] }, meta: { page: 1, limit: 20, total: 1, totalPage: 1 } } };
        return {};
      });
    list(['WIP']);
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Issue i1' }));
    expect(screen.queryByRole('button', { name: 'Change status' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start work' }));
    await waitFor(() => expect(request.mock.calls.some(([url, o]) => url === '/issues/i1/status' && (o as { body: { status: string } }).body.status === 'WIP')).toBe(true));
    cleanup();

    list(['WIP', 'RESOLVED', 'CANCELLED']);
    wrap(<IssuesView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Issue i1' }));
    expect(screen.getByRole('button', { name: 'Start work' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change status' })).toBeTruthy();
  });

  it('meetings: a table, and the Pager changes the page', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const now = Date.now();
    const day = 86_400_000;
    request.mockImplementation(async (url?: string) => {
      if (url === '/work/me') return { sides: ['SALES'], readOnly: false, teams: [], profiles: [] };
      if (!url?.startsWith('/work/meetings?')) return [];
      const page = pageOf(url);
      const items = page === 1 ? [meeting('a', now + 60_000), meeting('b', now + day + 60_000), meeting('c', now + day + 120_000)] : [meeting('d', now + 9 * day)];
      return { paged: { data: { counts: { upcoming: 21, past: 0 }, items }, meta: { page, limit: 20, total: 21, totalPage: 2 } } };
    });
    wrap(<MeetingsView />);
    expect(await screen.findByText('Client a')).toBeTruthy();
    // ADR 0100: one card per meeting (a list), not table rows.
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('tab', { name: /^Upcoming\s*21$/ })).toBeTruthy();
    expect(screen.getByText('Page 1 of 2')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('Client d')).toBeTruthy();
    expect(screen.queryByText('Client a')).toBeNull();
    expect(calls('/work/meetings?').at(-1)).toBe('/work/meetings?when=upcoming&page=2&limit=10');
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('tab', { name: /^Completed/ }));
    await waitFor(() => expect(calls('/work/meetings?').at(-1)).toBe('/work/meetings?when=past&page=1&limit=10'));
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
