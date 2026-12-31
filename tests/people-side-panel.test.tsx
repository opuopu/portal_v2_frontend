import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OptionGroup, PeoplePanelData } from '../src/lib/direct-clients/people-panel-state';
import { superAdminPanel } from './people-panel-fixture';

// The "People in this chat" panel beside a Direct Clients chat.

const { request, push } = vi.hoisted(() => ({ request: vi.fn(), push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request } };
});

import { ApiError } from '../src/lib/api/client';
import { ClientPage } from '../src/components/direct-clients/client-page';
import { CONFLICT_TEXT, PeopleAside, PeopleSidePanel, SAVED_TOAST } from '../src/components/direct-clients/chat/people-side-panel';

const OPTIONS: Record<string, OptionGroup[]> = {
  managers: [
    {
      id: 'all',
      title: 'Ops Managers',
      items: [
        { id: 'm1', name: 'Md Nur Mohammod', sub: '2 teams', auto: false, locked: false },
        { id: 'm2', name: 'Anisur Rahman', sub: '1 team', auto: false, locked: false },
        { id: 'm3', name: 'Faruk Ahmed', sub: '1 team', auto: false, locked: false },
      ],
    },
  ],
  opsMembers: [
    {
      id: 't1',
      title: 'Neural Nexus',
      items: [
        { id: 'tl1', name: 'Hasibul Hasan Shanto', sub: 'Team Leader', auto: true, locked: false },
        { id: 'u1', name: 'Sadia Islam', sub: 'Member', auto: false, locked: false },
        { id: 'u2', name: 'Rakib Akter', sub: 'Member', auto: false, locked: false },
        { id: 'u5', name: 'Tania Hasan', sub: 'Member', auto: false, locked: false },
      ],
    },
  ],
};

const CLIENT = {
  id: 'c1',
  clientLabel: 'David Miller',
  name: 'David Miller',
  projectName: 'Website',
  whatsappNumber: null,
  countryCode: null,
  reachability: 'OK',
  status: 'ACTIVE',
  badge: 'ACTIVE',
  opsManager: { id: 'm1', name: 'Md Nur Mohammod' },
  team: { id: 't1', name: 'Neural Nexus' },
  salesTeam: null,
  createdBy: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  can: { editFields: false, archive: false, people: true, chat: false },
};

let panel: PeoplePanelData;
let putResult: () => Promise<unknown>;

beforeEach(() => {
  panel = superAdminPanel();
  putResult = async () => ({ ...panel, version: 5 });
  push.mockReset();
  window.localStorage.clear();
  request.mockReset().mockImplementation(async (url: string, opts?: { method?: string }) => {
    if (opts?.method === 'PUT') return putResult();
    if (url.includes('/people-panel/options')) {
      const kind = new URL(url, 'http://x').searchParams.get('kind') ?? '';
      return { groups: OPTIONS[kind] ?? [] };
    }
    if (url.endsWith('/people-panel')) return panel;
    if (url === '/direct-clients/c1') return CLIENT;
    throw new Error(`unexpected ${url}`);
  });
});
afterEach(cleanup);

const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);
const show = async () => {
  wrap(<PeopleSidePanel clientId="c1" twoColumns={false} onDirty={() => {}} />);
  await screen.findByText('In this chat · 10');
};
const openOps = () => fireEvent.click(screen.getByRole('button', { name: /Operations/ }));
const puts = () => request.mock.calls.filter(([, o]) => o?.method === 'PUT');
const inChat = () => within(screen.getByRole('list', { name: 'In this chat' }));

describe('People panel: Super Admin', () => {
  it('starts with both sections closed, with one-line summaries', async () => {
    await show();
    expect(screen.getByRole('button', { name: /Operations/ }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('2 managers · 2 teams · 3 members')).toBeTruthy();
    expect(screen.getByText('1 team · 1 member')).toBeTruthy();
    expect(screen.getByText('No changes')).toBeTruthy();
  });

  it('Cancel and Esc undo a dropdown, Done keeps it, and nothing is sent before Save', async () => {
    await show();
    openOps();
    const choose = () => fireEvent.click(screen.getByRole('button', { name: 'Choose Ops Manager' }));

    choose();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Faruk Ahmed/ }));
    expect(screen.getByText('Changed here: +1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('button', { name: 'Remove Faruk Ahmed' })).toBeNull();

    choose();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Faruk Ahmed/ }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: 'Remove Faruk Ahmed' })).toBeNull();

    choose();
    fireEvent.click(await screen.findByRole('checkbox', { name: /Faruk Ahmed/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByRole('button', { name: 'Remove Faruk Ahmed' })).toBeTruthy();
    expect(screen.getByText('1 change')).toBeTruthy();
    expect(inChat().getByText('Faruk Ahmed')).toBeTruthy();
    expect(puts()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(SAVED_TOAST);
    expect(puts()).toHaveLength(1);
    expect(puts()[0]).toEqual([
      '/direct-clients/c1/people-panel',
      { method: 'PUT', body: { version: 4, managerIds: ['m1', 'm2', 'm3'], opsTeamIds: ['t1', 't2'], opsMemberIds: ['u1', 'u2', 'u9'], salesTeamIds: ['s1'], salesMemberIds: ['v1'], otherIds: [] } },
    ]);
  });

  it('brings an open dropdown, with Cancel and Done, into view', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await show();
    openOps();
    fireEvent.click(screen.getByRole('button', { name: 'Choose Ops Manager' }));
    await screen.findByRole('checkbox', { name: /Faruk Ahmed/ });
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    expect(scroll.mock.instances.at(-1)).toBe(screen.getByRole('listbox', { name: 'Ops Manager' }));
  });

  it('shows the team leader as Auto in the members list', async () => {
    await show();
    openOps();
    fireEvent.click(screen.getByRole('button', { name: 'Choose Members' }));
    const leader = (await screen.findByRole('checkbox', { name: /Hasibul Hasan Shanto/ })) as HTMLInputElement;
    expect(leader.checked).toBe(true);
    expect(leader.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getAllByRole('button', { name: 'Remove Tania Hasan' })).toHaveLength(2);
  });

  it('asks before a cascade, with the exact names, and Undo per change restores what it needs', async () => {
    await show();
    openOps();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Neural Nexus' }));
    const dialog = screen.getByRole('dialog', { name: 'Remove operation team Neural Nexus?' });
    expect(dialog.textContent).toContain('This also takes out: Hasibul Hasan Shanto (leader), Sadia Islam. Nothing changes until you press Save.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(screen.getByText('No changes')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Neural Nexus' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('2 changes')).toBeTruthy();
    // Rakib is also in Team Meta Ads, so he stays.
    expect(inChat().getAllByText('Will leave on Save')).toHaveLength(2);
    expect(inChat().getAllByText('Rakib Akter')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    const list = within(screen.getByRole('list', { name: 'Unsaved changes' }));
    expect(list.getByText('Operation team Neural Nexus removed')).toBeTruthy();
    const sadia = list.getByText('Member Sadia Islam removed').closest('li')!;
    fireEvent.click(within(sadia).getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('No changes')).toBeTruthy();
    expect(puts()).toHaveLength(0);
  });

  it('Discard drops every change; a member leaves without a dialog', async () => {
    await show();
    fireEvent.click(inChat().getByRole('button', { name: 'Remove Nusrat Jahan' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('1 change')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByText('No changes')).toBeTruthy();
  });

  it('a 409 keeps the unsaved changes and says to reload; a 403 shows its message', async () => {
    await show();
    putResult = async () => {
      throw new ApiError(409, 'Version changed');
    };
    fireEvent.click(inChat().getByRole('button', { name: 'Remove Nusrat Jahan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toContain(CONFLICT_TEXT);
    expect(screen.getByText('1 change')).toBeTruthy();
    expect(inChat().getByText('Will leave on Save')).toBeTruthy();

    putResult = async () => {
      throw new ApiError(403, 'You can only change your own teams.');
    };
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('You can only change your own teams.'));
  });

  it('shows a manager’s team line and the Auto badge colours per role', async () => {
    await show();
    const row = (name: string) => inChat().getByText(name).closest('li')!;
    expect(row('Md Nur Mohammod').textContent).toContain('Ops Manager · Neural Nexus');
    expect(within(row('Md Nur Mohammod')).getByText('Auto').parentElement!.className).toContain('bg-chip-done-bg');
    expect(within(row('Hasibul Hasan Shanto')).getByText('Auto').parentElement!.className).toContain('bg-chip-ack-bg');
    expect(within(row('Jubeyar Hossain')).getByText('Auto').parentElement!.className).toContain('bg-chip-new-bg');
    expect(within(row('Super Admin')).getByText('Always').parentElement!.className).toContain('bg-subtle');
  });

  it('greys out an inactive person and lists a person in two teams once', async () => {
    await show();
    const karim = inChat().getByText('Karim Uddin').closest('li')!;
    expect(karim.textContent).toContain('Inactive');
    expect(karim.className).toContain('opacity-60');
    const rakib = inChat().getAllByText('Rakib Akter');
    expect(rakib).toHaveLength(1);
    expect(rakib[0].closest('li')!.textContent).toContain('Member · Neural Nexus · Team Meta Ads');
  });
});

describe('People panel: other roles', () => {
  it('Ops Manager: own name locked, other manager’s team locked, sales members read-only', async () => {
    panel = {
      ...superAdminPanel(),
      role: 'OPS_MANAGER',
      can: { managers: 'self', opsTeams: 'own', opsMembers: 'own', salesTeams: 'one', salesMembers: 'none' },
    };
    panel.managers[1].locked = true;
    panel.opsTeams[1].locked = true;
    await show();
    openOps();
    expect(screen.getByText("You are this chat's Ops Manager. Only Super Admin adds another manager.")).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose Ops Manager' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Md Nur Mohammod' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Neural Nexus' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove Team Meta Ads' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Sales/ }));
    expect(screen.getByText("Only Super Admin or that team's Sales Leader picks Sales members.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose Sales team' })).toBeTruthy();
  });

  it('Sales Leader: everything read-only except own sales members', async () => {
    panel = { ...superAdminPanel(), role: 'SALES_LEADER', can: { managers: 'none', opsTeams: 'none', opsMembers: 'none', salesTeams: 'none', salesMembers: 'own' } };
    await show();
    openOps();
    expect(screen.getByText('Set by Super Admin.')).toBeTruthy();
    expect(screen.getByText('Only Super Admin or the Ops Manager changes Operation teams.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Choose/ })).toBeNull();
    expect(screen.queryByText('Add someone from another team')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Sales/ }));
    expect(screen.getByText('Set by Super Admin or the Ops Manager.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Choose Sales members' })).toBeTruthy();
  });

  it('read-only: no Save, no remove buttons', async () => {
    panel = { ...superAdminPanel(), role: 'READ_ONLY', can: { managers: 'none', opsTeams: 'none', opsMembers: 'none', salesTeams: 'none', salesMembers: 'none' } };
    panel.inChat = panel.inChat.map((p) => ({ ...p, removable: false }));
    await show();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(inChat().queryAllByRole('button', { name: /^Remove/ })).toHaveLength(0);
  });
});

describe('People panel: contact details', () => {
  const person = (userId: string, name: string, extra: Partial<{ sub: string; granted: boolean; byRole: boolean; locked: boolean }> = {}) => ({ userId, name, sub: 'Member · Neural Nexus', granted: false, byRole: false, locked: false, ...extra });
  const withContact = (can: 'any' | 'own' | 'none') => ({
    ...superAdminPanel(),
    contact: {
      can,
      people: [person('m1', 'Md Nur Mohammod', { sub: 'Ops Manager', byRole: true }), person('u1', 'Sadia Islam', { granted: true }), person('u2', 'Rakib Akter'), person('v1', 'Nusrat Jahan', { sub: 'Sales · Fiverr Sales A', locked: true })],
    },
  });
  const openContact = async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: /Contact details/ }));
  };
  const viewers = () => within(screen.getByRole('list', { name: 'People who see contact details' }));
  const search = (value: string) => fireEvent.change(screen.getByRole('searchbox', { name: 'Search members to give access' }), { target: { value } });
  const results = () => within(screen.getByRole('list', { name: 'Search results' }));
  const save = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(SAVED_TOAST);
    return (puts()[0][1] as { body: Record<string, unknown> }).body;
  };

  it('search filters by name and team, and says who cannot be changed', async () => {
    panel = withContact('own');
    await openContact();
    expect(screen.getByText('2 see them')).toBeTruthy();
    search('rakib');
    expect(results().getAllByRole('listitem')).toHaveLength(1);
    search('fiverr');
    expect(results().getByText('Not your team')).toBeTruthy();
    search('md nur');
    expect(results().getByText('Sees by role')).toBeTruthy();
    expect(results().queryByRole('button')).toBeNull();
  });

  it('gives, removes and undoes access, then sends the full list in one PUT', async () => {
    panel = withContact('any');
    await openContact();
    search('rakib');
    fireEvent.click(results().getByRole('button', { name: 'Give access: Rakib Akter' }));
    expect(viewers().getByText('Rakib Akter').closest('li')!.textContent).toContain('· gets access on Save');
    fireEvent.click(viewers().getByRole('button', { name: 'Remove contact access for Sadia Islam' }));
    expect(viewers().getByText('Loses access on Save')).toBeTruthy();
    expect(screen.getByText('2 changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(within(screen.getByRole('list', { name: 'Unsaved changes' })).getByText('Contact access: Rakib Akter')).toBeTruthy();
    fireEvent.click(viewers().getByRole('button', { name: 'Undo' }));
    expect(screen.getByText('1 change')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(screen.getByText('No changes')).toBeTruthy();
    fireEvent.click(results().getByRole('button', { name: 'Give access: Rakib Akter' }));
    expect((await save()).contactIds).toEqual(['u1', 'u2']);
    expect(puts()).toHaveLength(1);
  });

  it('leaves contactIds out when only the people changed', async () => {
    panel = withContact('any');
    await show();
    fireEvent.click(inChat().getByRole('button', { name: 'Remove Nusrat Jahan' }));
    expect(await save()).not.toHaveProperty('contactIds');
  });

  it('read-only: the list only, no search and no remove', async () => {
    panel = { ...withContact('none'), role: 'READ_ONLY', can: { managers: 'none', opsTeams: 'none', opsMembers: 'none', salesTeams: 'none', salesMembers: 'none' } };
    await openContact();
    expect(viewers().getByText('Sadia Islam')).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(viewers().queryByRole('button')).toBeNull();
  });
});

describe('People panel: on the client page', () => {
  it('starts open, warns before the tab closes only while unsaved, and reads the client again after Save', async () => {
    wrap(<ClientPage id="c1" />);
    await screen.findByText('In this chat · 10');
    expect(screen.getByRole('button', { name: /Operations/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: /^Sales1 team/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByText('Add someone from another team')).toBeNull();
    const leaving = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(leaving()).toBe(false);
    fireEvent.click(inChat().getByRole('button', { name: 'Remove Nusrat Jahan' }));
    expect(leaving()).toBe(true);
    const reads = () => request.mock.calls.filter(([url]) => url === '/direct-clients/c1').length;
    const before = reads();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText(SAVED_TOAST);
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    await waitFor(() => expect(leaving()).toBe(false));
  });
});

describe('People panel: leaving with unsaved changes', () => {
  it('asks "Discard your changes?" before following a link out of the chat', async () => {
    wrap(
      <>
        <a href="/direct-clients/chats/c2">Another chat</a>
        <PeopleAside clientId="c1" onClose={() => {}} onDirty={() => {}} />
      </>,
    );
    await screen.findByText('In this chat · 10');
    fireEvent.click(screen.getByRole('link', { name: 'Another chat' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(inChat().getByRole('button', { name: 'Remove Nusrat Jahan' }));
    fireEvent.click(screen.getByRole('link', { name: 'Another chat' }));
    const dialog = screen.getByRole('dialog', { name: 'Discard your changes?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(push).toHaveBeenCalledWith('/direct-clients/chats/c2');
  });
});
