import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssigneeList, ProjectRow, ProjectTable, StaleBanner, StatusTabs, SyncNote } from '../src/components/projects/project-parts';
import { deadlineLabel, formatMoney, type Project, type StatusCounts } from '../src/lib/projects/types';

afterEach(cleanup);

const person = (id: string, name: string) => ({ id, name, employeeId: `E${id}`, designation: null, teamName: null, departmentName: null });
const project = (extra: Partial<Project> = {}): Project => ({
  id: 'p1',
  orderNumber: 'FO123',
  orderDate: '2026-11-01T00:00:00.000Z',
  profileName: 'app_oreo',
  clientUserId: 'client_1',
  orderLink: null,
  instructionUrl: null,
  category: 'Logo',
  status: 'WIP',
  valueCents: '125050',
  deadlineAt: '2026-11-26T12:00:00.000Z',
  lastSyncedAt: '2026-11-26T09:00:00.000Z',
  notInSheetAt: null,
  team: { id: 't1', name: 'FSD Team 4' },
  serviceLine: { id: 's1', name: 'FSD' },
  salesPerson: person('s', 'Sam Sales'),
  assignees: [],
  assignedToMe: false,
  openIssues: 0,
  ...extra,
});

describe('formatting', () => {
  it('shows cents as dollars and a dash when there is no value', () => {
    expect(formatMoney('125050')).toBe('$1,250.50');
    expect(formatMoney('5')).toBe('$0.05');
    expect(formatMoney(null)).toBe('—');
  });

  it('counts down to the deadline and marks a late one', () => {
    const now = new Date('2026-11-26T10:00:00.000Z');
    expect(deadlineLabel('2026-11-26T12:00:00.000Z', now)).toEqual({ text: 'In 2 h', late: false });
    expect(deadlineLabel('2026-11-26T09:00:00.000Z', now)).toEqual({ text: 'Late by 1 h', late: true });
    expect(deadlineLabel('2026-11-26T10:20:00.000Z', now).text).toBe('In 20 min');
    expect(deadlineLabel('2026-12-06T10:00:00.000Z', now).text).toBe('In 10 d');
    expect(deadlineLabel(null, now)).toEqual({ text: 'No deadline', late: false });
  });
});

describe('sync warning (KAM-10)', () => {
  it('shows nothing while the data is fresh', () => {
    const { container } = render(<StaleBanner status={{ registered: true, lastSyncAt: '2026-11-26T10:00:00.000Z', stale: false }} />);
    expect(container.innerHTML).toBe('');
  });

  it('warns when the data is stale and when it has never synced', () => {
    render(<StaleBanner status={{ registered: true, lastSyncAt: '2026-11-26T10:00:00.000Z', stale: true }} />);
    expect(screen.getByRole('status').textContent).toContain('may be out of date');
    cleanup();
    render(<StaleBanner status={{ registered: true, lastSyncAt: null, stale: true }} />);
    expect(screen.getByRole('status').textContent).toContain('has not synced yet');
  });

  it('says so when no sheet is registered', () => {
    render(<StaleBanner status={{ registered: false, lastSyncAt: null, stale: true }} />);
    expect(screen.getByRole('status').textContent).toContain('No sheet is registered');
  });
});

describe('status tabs', () => {
  const counts: StatusCounts = { NRA: 1, WIP: 5, DELIVERED: 9, REVISION: 0, ISSUES: 2, CANCELLED: 3, MAINTENANCE: 4 };

  it('shows a count on every tab and the total on All', () => {
    render(<StatusTabs counts={counts} value="" onChange={() => {}} />);
    expect(screen.getByRole('tablist', { name: 'Status' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^All\s*24$/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^WIP\s*5$/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Revision\s*0$/ })).toBeTruthy();
    // T-322: Open is every status but Delivered and Cancelled (1 + 5 + 0 + 2 + 4).
    expect(screen.getByRole('tab', { name: /^Open\s*12$/ })).toBeTruthy();
    // ADR 0088: Maintenance (once Sales' My Work list) is a pill here.
    expect(screen.getByRole('tab', { name: /^Maintenance\s*4$/ })).toBeTruthy();
    // The tabs are All, Open, NRA, WIP, Revision, Delivered, Cancelled and Maintenance; there is no Issues tab.
    expect(screen.getAllByRole('tab').map((b) => (b.textContent ?? '').replace(/\s*\d+$/, ''))).toEqual(['All', 'Open', 'NRA', 'WIP', 'Revision', 'Delivered', 'Cancelled', 'Maintenance']);
  });

  it('shows the tabs without counts until the counts arrive', () => {
    render(<StatusTabs counts={undefined} value="" onChange={() => {}} />);
    expect(screen.getAllByRole('tab').map((b) => b.textContent)).toEqual(['All', 'Open', 'NRA', 'WIP', 'Revision', 'Delivered', 'Cancelled', 'Maintenance']);
  });

  it('marks the chosen tab and reports a click', () => {
    const onChange = vi.fn();
    render(<StatusTabs counts={counts} value="WIP" onChange={onChange} />);
    expect(screen.getByRole('tab', { name: /^WIP/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: /^Delivered/ }));
    expect(onChange).toHaveBeenCalledWith('DELIVERED');
    fireEvent.click(screen.getByRole('tab', { name: /^All/ }));
    expect(onChange).toHaveBeenCalledWith('');
  });
});

describe('sync note in the page header', () => {
  const now = new Date('2026-11-26T10:30:00');

  it('shows the last sync time while the data is fresh', () => {
    render(<SyncNote status={{ registered: true, lastSyncAt: new Date('2026-11-26T10:00:00').toISOString(), stale: false }} now={now} />);
    expect(screen.getByText(/^Sheet synced/)).toBeTruthy();
  });

  it('stays out of the way when the banner is showing', () => {
    const a = render(<SyncNote status={{ registered: true, lastSyncAt: '2026-11-26T10:00:00.000Z', stale: true }} now={now} />);
    expect(a.container.innerHTML).toBe('');
    const b = render(<SyncNote status={{ registered: false, lastSyncAt: null, stale: true }} now={now} />);
    expect(b.container.innerHTML).toBe('');
    const c = render(<SyncNote status={undefined} now={now} />);
    expect(c.container.innerHTML).toBe('');
  });
});

describe('project table', () => {
  it('names the five columns and holds the rows', () => {
    render(
      <ProjectTable>
        <ProjectRow project={project()} now={new Date('2026-11-26T10:00:00.000Z')} />
      </ProjectTable>,
    );
    for (const h of ['Client', 'Profile', 'Value', 'Status', 'Deadline']) expect(screen.getByText(h)).toBeTruthy();
    expect(screen.getByRole('list', { name: 'Projects' }).querySelectorAll('a').length).toBe(1);
  });
});

describe('project row', () => {
  it('shows only the client, profile, amount, phase and deadline', () => {
    render(
      <ul>
        <ProjectRow
          project={project({ openIssues: 2, assignees: [person('a', 'Dev One')], assignedToMe: true })}
          now={new Date('2026-11-26T10:00:00.000Z')}
        />
      </ul>,
    );
    const text = screen.getByRole('link').textContent ?? '';
    expect(text).toContain('client_1');
    expect(text).toContain('app_oreo');
    expect(text).toContain('$1,250.50');
    expect(text).toContain('WIP');
    expect(text).toContain('In 2 h');
    for (const extra of ['#FO123', 'FSD Team 4', 'open issue', 'Dev One', 'Assigned to you', 'Not in sheet']) expect(text).not.toContain(extra);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/projects/p1');
  });

  it('marks a late deadline', () => {
    render(
      <ul>
        <ProjectRow project={project()} now={new Date('2026-11-27T12:00:00.000Z')} />
      </ul>,
    );
    expect(screen.getByText(/Late by/).className).toContain('text-late-text');
  });
});

describe('assignee list', () => {
  it('says when nobody is assigned', () => {
    render(<AssigneeList assignees={[]} canAssign onRemove={() => {}} />);
    expect(screen.getByText('Nobody is assigned yet.')).toBeTruthy();
  });

  it('offers Remove only to people who may assign', () => {
    const onRemove = vi.fn();
    const { rerender } = render(<AssigneeList assignees={[person('a', 'Dev One')]} canAssign onRemove={onRemove} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dev One' }));
    expect(onRemove).toHaveBeenCalledWith('a');
    rerender(<AssigneeList assignees={[person('a', 'Dev One')]} canAssign={false} onRemove={onRemove} />);
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });
});
