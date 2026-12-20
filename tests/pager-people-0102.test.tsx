import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ADR 0102: numbered pages under every table, and the Super Admin corrects a person's name.

const { request, requestFull } = vi.hoisted(() => ({ request: vi.fn(), requestFull: vi.fn() }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});

import { pageNumbers, Paged, Pager } from '../src/components/pager';
import { UsersList } from '../src/components/users/users-list';
import { AddTeamMember } from '../src/components/team/team-members';
import type { OrgMe, OrgUnitNode } from '../src/lib/org/org';

const ADMIN: OrgMe = { systemRole: 'SUPER_ADMIN', canInvite: true, canListUsers: true, canBlock: true, canGrantTools: false, canRestore: true, canEditDesignations: true };
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

beforeEach(() => {
  request.mockReset().mockResolvedValue({});
  requestFull.mockReset().mockImplementation(async (url: string) => {
    const page = Number(new URL(`http://x${url}`).searchParams.get('page'));
    return { data: [{ id: `u${page}`, name: `Person ${page}`, employeeId: `E${page}`, designation: null, teamName: null, departmentName: null }], meta: { page, limit: 20, total: 45, totalPage: 3 } };
  });
});
afterEach(cleanup);

describe('Pager', () => {
  it('draws the first, the last and the pages around the current one', () => {
    expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(1, 9)).toEqual([1, 2, null, 9]);
    expect(pageNumbers(5, 9)).toEqual([1, null, 4, 5, 6, null, 9]);
    expect(pageNumbers(4, 9)).toEqual([1, 2, 3, 4, 5, null, 9]);
  });
  it('shows nothing for an empty list', () => {
    const { container } = render(<Pager meta={{ page: 1, limit: 10, total: 0, totalPage: 0 }} onPage={() => undefined} />);
    expect(container.textContent).toBe('');
  });
  it('Paged: stays on a page that exists when the rows become fewer', () => {
    const ui = (n: number) => <Paged rows={Array.from({ length: n }, (_, i) => i)}>{(shown) => <p>{shown.join(',')}</p>}</Paged>;
    const { rerender } = render(ui(25));
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }));
    expect(screen.getByText('20,21,22,23,24')).toBeTruthy();
    rerender(ui(12));
    expect(screen.getByText('10,11')).toBeTruthy();
    rerender(ui(3));
    expect(screen.queryByRole('navigation')).toBeNull();
  });
});

describe('People', () => {
  it('has numbered pages, and a search starts again on page 1', async () => {
    wrap(<UsersList me={ADMIN} units={[]} />);
    await screen.findByText('Person 1');
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }));
    await screen.findByText('Person 3');
    fireEvent.change(screen.getByLabelText('Name or employee ID'), { target: { value: 'rak' } });
    await waitFor(() => expect(requestFull.mock.calls.at(-1)?.[0]).toContain('page=1&'));
    expect(requestFull.mock.calls.at(-1)?.[0]).toContain('q=rak');
  });

  it('shows a person who was just added without a reload', async () => {
    let added = false;
    request.mockImplementation(async (url: string, init?: { method?: string }) => {
      if (url === '/teams/t1/members' && init?.method === 'POST') {
        added = true;
        return { user: { fullName: 'Mitu' }, temporaryPassword: 'x', tempPasswordExpiresAt: new Date().toISOString() };
      }
      return [];
    });
    requestFull.mockImplementation(async () => {
      const names = added ? ['Limon', 'Mitu'] : ['Limon'];
      return { data: names.map((name) => ({ id: name, name, employeeId: `E-${name}`, designation: null, teamName: 'Meta', departmentName: 'Operation' })), meta: { page: 1, limit: 20, total: names.length, totalPage: 1 } };
    });
    const team = { id: 't1', name: 'Meta', type: 'TEAM', parentId: null, departmentKind: null, isActive: true, members: [] } as unknown as OrgUnitNode;
    wrap(
      <>
        <UsersList me={ADMIN} units={[]} />
        <AddTeamMember team={team} startOpen />
      </>,
    );
    await screen.findByText('E-Limon');
    expect(screen.queryByText('E-Mitu')).toBeNull();
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Mitu' } });
    fireEvent.change(screen.getByLabelText('Employee ID'), { target: { value: 'E-Mitu' } });
    fireEvent.submit(screen.getByLabelText('Full name').closest('form')!);
    expect(await screen.findByRole('cell', { name: 'E-Mitu' })).toBeTruthy();
    expect(screen.getByText('1 to 2 of 2')).toBeTruthy();
  });

  it('Edit name saves the corrected name; someone who is not the Super Admin has no such item', async () => {
    wrap(<UsersList me={ADMIN} units={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Person 1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit name' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Edit name' }));
    expect((dialog.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText('Name'), { target: { value: ' Rakib  Hasan ' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/users/u1', { method: 'PATCH', body: { fullName: 'Rakib Hasan' } }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    cleanup();
    wrap(<UsersList me={{ ...ADMIN, canRestore: false }} units={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Actions for Person 1' }));
    expect(screen.queryByRole('menuitem', { name: 'Edit name' })).toBeNull();
  });
});
