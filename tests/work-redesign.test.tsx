import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined, replace: (to: string) => window.history.replaceState(null, '', to) }) }));
vi.mock('../src/lib/auth/session', async (orig) => ({ ...(await orig<typeof import('../src/lib/auth/session')>()), useSession: () => ({ user: { id: 'me' } }) }));

// T-199 / ADR 0042 (sections B, C, D) and ADR 0043 (mute): the project header, the history look, the mute toggle.

afterEach(() => cleanup());

const at = (min: number) => `2026-11-30T10:${String(min).padStart(2, '0')}:00.000Z`;
const item = (id: string, over: Record<string, unknown> = {}) => ({
  id, kind: 'WORK_UPDATE', fromSide: 'OPERATION', body: `body ${id}`, readyToShare: false, status: 'NEW', statusChangedAt: null, openedByReceiver: true,
  createdAt: at(1), createdBy: { id: 'u2', fullName: 'Rakib Hasan' }, owner: null, attachments: [], mine: false, canSetStatus: false, canTakeOver: false, canCancel: false, ...over,
});
const view = (over: Record<string, unknown> = {}) => ({
  project: { id: 'p1', orderNumber: 'ORD-1', clientName: 'Maria99', profileName: 'Logo', status: 'WIP', dueAt: null, operationTeam: 'Ops A', salesTeam: 'Sales A', name: 'Maria99 | Logo' },
  mySide: 'SALES', readOnly: false, issueOpen: false, nextMeeting: null, lastEventId: '5', syncedAt: new Date().toISOString(), canClose: true,
  items: [item('a'), item('b', { mine: true, fromSide: 'SALES', createdBy: { id: 'me', fullName: 'Nadia Rahman' }, createdAt: at(2) })],
  events: [{ id: '3', itemId: null, type: 'ISSUE_RAISED', meta: { reason: 'LONG_NO_UPDATE', byName: 'Nadia' }, at: at(3), actor: { id: 'me', fullName: 'Nadia Rahman', side: 'SALES' } }],
  ...over,
});

async function mount(start: string[] = []) {
  const muted = [...start];
  vi.resetModules();
  vi.doMock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
  const request = vi.fn(async (path: string, init?: { method?: string }) => {
    if (path === '/notifications/mutes' && !init?.method) return { projectIds: muted };
    if (path.startsWith('/notifications/mutes/')) {
      if (init?.method === 'PUT') muted.push('p1');
      else muted.splice(0, muted.length);
      return { projectId: 'p1', muted: init?.method === 'PUT' };
    }
    if (path === '/work/quick-phrases') return { SALES: [], OPERATION: [] };
    if (path === '/notifications/read-item') return { count: 0 };
    return view();
  });
  vi.doMock('../src/lib/api', () => ({ api: { request, requestFull: async (p: string) => ({ data: await request(p), meta: { nextCursor: null } }) } }));
  const { ProjectPane } = await import('../src/components/work/work-project');
  Element.prototype.scrollIntoView = () => {};
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ProjectPane projectId="p1" focusId={null} notify={vi.fn()} offline={false} onBack={() => {}} />
    </QueryClientProvider>,
  );
  return request;
}

describe('project header', () => {
  it('shows the teams and status as chips, and the view switch is a segmented control', async () => {
    await mount();
    expect((await screen.findByRole('heading', { level: 2 })).textContent).toBe('Maria99 || Logo');
    expect(screen.queryByText(/^Synced/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/Synced Synced/);
    // ADR 0100: the teams sit behind Details; Full log is a toggle button.
    expect(screen.queryByText('Ops A')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Details/ }));
    expect(screen.getByText('Ops A')).toBeTruthy();
    const toggle = screen.getByRole('button', { name: 'Full log' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Back to messages' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('has the chat wallpaper behind the thread, with no gradient', async () => {
    await mount();
    await screen.findByText('body a');
    const scroller = screen.getByText('body a').closest('.overflow-y-auto') as HTMLElement;
    expect(scroller.className).toContain('wa-wallpaper');
    expect(scroller.className).not.toContain('radial-gradient');
  });
});

describe('history look', () => {
  it('puts mine on the right in green and others on the left in white, no border; the name carries the side colour', async () => {
    await mount();
    const theirs = (await screen.findByText('body a')).closest('.bubble-shadow') as HTMLElement;
    const mine = screen.getByText('body b').closest('.bubble-shadow') as HTMLElement;
    expect(theirs.className).not.toContain('border');
    expect(theirs.className).toContain('bg-paper');
    expect(mine.className).toContain('bg-bubble-out');
    expect(mine.className).not.toContain('border-line');
    const name = screen.getByText(/· Operation/);
    expect(name.className).toContain('text-bubble-meta');
    expect(name.parentElement!.className).toContain('text-chat-name-ops');
  });

  it('shows a system note as one neutral line, with no coloured pill', async () => {
    await mount();
    const note = await screen.findByText(/raised an issue/);
    expect(note.closest('[data-system-line]')!.className).toContain('text-ink-2');
    expect(note.className).not.toMatch(/bg-chip/);
  });
});

describe('mute (ADR 0043)', () => {
  it('offers Mute notifications and sends PUT, then shows the muted icon and Unmute', async () => {
    const request = await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Mute notifications' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/notifications/mutes/p1', { method: 'PUT' }));
    expect(await screen.findByRole('img', { name: 'Notifications muted' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: 'Unmute notifications' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Notifications muted' })).toBeTruthy();
  });

  it('starts muted when the list says so and Unmute sends DELETE', async () => {
    const request = await mount(['p1']);
    expect(await screen.findByRole('img', { name: 'Notifications muted' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unmute notifications' }));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/notifications/mutes/p1', { method: 'DELETE' }));
    await waitFor(() => expect(screen.queryByRole('img', { name: 'Notifications muted' })).toBeNull());
  });
});

describe('header (T-215)', () => {
  it('has the Operation team, status and sync, no Sales team chip, and a one-letter avatar', async () => {
    await mount();
    await screen.findByRole('heading', { name: /Maria99/ }).catch((e) => { throw new Error(document.body.innerHTML.slice(0, 1500)); });
    fireEvent.click(screen.getByRole('button', { name: /Details/ }));
    expect(screen.getByText('Ops A')).toBeTruthy();
    expect(screen.queryByText('Sales A')).toBeNull();
    expect(screen.queryByTitle('Sales team')).toBeNull();
    const letters = Array.from(document.querySelectorAll('[aria-hidden="true"]')).map((e) => e.textContent);
    expect(letters).toContain('M');
    expect(letters.some((t) => t?.includes('|'))).toBe(false);
  });
});
