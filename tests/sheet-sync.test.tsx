import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AliasList, IssueRows, SourceList, StatusPanel, UnmappedList } from '../src/components/sync/sync-parts';
import { teamOptions } from '../src/components/sync/sync-page';
import type { OrgUnitNode } from '../src/lib/org/org';
import { monthLabel, reasonLabel } from '../src/lib/sync/types';

afterEach(cleanup);

describe('sync status panel', () => {
  const status = { registered: true, month: '2026-11-01T00:00:00.000Z', tabName: 'Income November 2026', lastSyncAt: '2026-11-26T10:00:00.000Z', stale: false };

  it('shows the month, the tab and when it last synced', () => {
    render(<StatusPanel status={status} onSyncStatus={() => {}} />);
    expect(screen.getByText('November 2026')).toBeTruthy();
    expect(screen.getByText('Income November 2026')).toBeTruthy();
  });

  it('shows the address the sheet must be shared with, also before a tab is registered (ADR 0117)', () => {
    const email = 'portal-reader@example.iam.gserviceaccount.com';
    const { rerender } = render(<StatusPanel status={{ ...status, serviceAccountEmail: email }} onSyncStatus={() => {}} />);
    expect(screen.getByText(email)).toBeTruthy();
    rerender(<StatusPanel status={{ registered: false, lastSyncAt: null, stale: true, serviceAccountEmail: email }} onSyncStatus={() => {}} />);
    expect(screen.getByText(email)).toBeTruthy();
    rerender(<StatusPanel status={status} onSyncStatus={() => {}} />);
    expect(screen.queryByText(/Share the KAM sheet/)).toBeNull();
  });

  it('offers Sync status now only to people who may (ADR 0058)', () => {
    const onSyncStatus = vi.fn();
    const { rerender } = render(<StatusPanel status={{ ...status, canSyncStatus: true }} onSyncStatus={onSyncStatus} />);
    expect(screen.getByText(/only updates projects that are already in the portal/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Update order statuses' }));
    expect(onSyncStatus).toHaveBeenCalledTimes(1);
    rerender(<StatusPanel status={{ ...status, canSyncStatus: false }} onSyncStatus={onSyncStatus} />);
    expect(screen.queryByRole('button', { name: 'Update order statuses' })).toBeNull();
  });

  it('marks out-of-date data and shows the last error with what it means', () => {
    render(
      <StatusPanel
        status={{ ...status, stale: true, lastError: 'Missing required column(s): Delivered By' }}
        onSyncStatus={() => {}}
      />,
    );
    expect(screen.getByText(/out of date/)).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('Missing required column(s): Delivered By');
    expect(screen.getByRole('alert').textContent).toContain('last good data');
  });

  it('says so when no sheet is registered, and hides Sync status now', () => {
    render(<StatusPanel status={{ registered: false, lastSyncAt: null, stale: true, canSyncStatus: true }} onSyncStatus={() => {}} />);
    expect(screen.getByText(/No sheet is registered/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Update order statuses' })).toBeNull();
  });

  it('shows the message after a click', () => {
    render(<StatusPanel status={{ ...status, canSyncStatus: true }} onSyncStatus={() => {}} message="Status synced. 4 projects changed." />);
    expect(screen.getByRole('status').textContent).toBe('Status synced. 4 projects changed.');
  });
});

describe('registered sheets', () => {
  it('lists each month, marks the current one and says when nothing is registered', () => {
    const { rerender } = render(<SourceList sources={[]} />);
    expect(screen.getByText('No sheet has been registered yet.')).toBeTruthy();
    rerender(
      <SourceList
        sources={[
          { id: '1', month: '2026-11-01T00:00:00.000Z', spreadsheetId: 'x', tabName: 'Nov tab', isCurrent: true, lastSyncAt: null, lastError: null },
          { id: '2', month: '2026-10-01T00:00:00.000Z', spreadsheetId: 'x', tabName: 'Oct tab', isCurrent: false, lastSyncAt: null, lastError: null },
        ]}
      />,
    );
    const items = screen.getAllByRole('row').slice(1);
    expect(items[0].textContent).toContain('November 2026');
    expect(items[0].textContent).toContain('Current');
    expect(items[1].textContent).not.toContain('Current');
  });

  it('reads the month at UTC so it never shifts a day', () => {
    expect(monthLabel('2026-12-01T00:00:00.000Z')).toBe('December 2026');
  });
});

describe('unmapped team names', () => {
  it('offers only Operation teams to map to', () => {
    const unit = (id: string, name: string, type: string, parentId: string | null, departmentKind: string | null = null) => ({ id, name, type, parentId, departmentKind, isActive: true });
    const units = [
      unit('o', 'Operation', 'DEPARTMENT', null, 'OPERATION'),
      unit('s', 'Sales', 'DEPARTMENT', null, 'SALES'),
      unit('l', 'App Development', 'SERVICE_LINE', 'o'),
      unit('t1', 'Code Crafters', 'TEAM', 'l'),
      unit('t2', 'Old Sales', 'TEAM', 's'),
    ] as unknown as OrgUnitNode[];
    expect(teamOptions(units)).toEqual([{ id: 't1', label: 'Code Crafters (App Development)' }]);
  });

  it('shows each text once with the number of rows waiting and an action', () => {
    render(
      <UnmappedList
        items={[
          { text: 'Ghost Team | Sam', rowCount: 3 },
          { text: 'Other | Lee', rowCount: 1 },
        ]}
        renderAction={(t) => <button>Map {t}</button>}
      />,
    );
    expect(screen.getByText('3 rows')).toBeTruthy();
    expect(screen.getByText('1 row')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Map Ghost Team | Sam' })).toBeTruthy();
  });

  it('says when everything is mapped', () => {
    render(<UnmappedList items={[]} renderAction={() => null} />);
    expect(screen.getByText("Every team name in this month's sheet is in the portal.")).toBeTruthy();
  });
});

describe('rows not imported', () => {
  const issue = { id: 'i', sheetRow: 14, orderNumber: 'FO1', reason: 'BAD_VALUE', detail: 'Deli_Last_Time: Nov 26', firstSeenAt: '2026-11-26T09:00:00.000Z', resolvedAt: null };

  it('shows the reason, the row, the detail and what to do', () => {
    render(<IssueRows issues={[issue]} />);
    const text = screen.getAllByRole('row')[1].textContent ?? '';
    expect(text).toContain('A value cannot be read');
    expect(text).toContain('row 14');
    expect(text).toContain('#FO1');
    expect(text).toContain('Deli_Last_Time: Nov 26');
    expect(text).toContain('Correct the value in the sheet');
  });

  it('has a plain label for every reason and a message when nothing waits', () => {
    expect(reasonLabel('UNKNOWN_TEAM')).toBe('Team name not mapped');
    expect(reasonLabel('SOMETHING_NEW')).toBe('SOMETHING_NEW');
    render(<IssueRows issues={[]} />);
    expect(screen.getByText(/Every row imported/)).toBeTruthy();
  });
});

describe('mapped team names', () => {
  it('lists each mapping and removes one on request', () => {
    const onRemove = vi.fn();
    render(<AliasList aliases={[{ id: 'a1', text: 'fsd team 4 | rifat', createdAt: '2026-11-01T00:00:00.000Z', team: { id: 't', name: 'FSD Team 4' } }]} onRemove={onRemove} />);
    expect(screen.getAllByRole('row')[1].textContent).toContain('Goes to FSD Team 4');
    fireEvent.click(screen.getByRole('button', { name: 'Actions for fsd team 4 | rifat' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    expect(onRemove).toHaveBeenCalledWith('a1');
  });
});
