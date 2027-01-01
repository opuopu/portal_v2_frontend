import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// On-screen notification: card per kind, bottom-right stack, 7 s timer, grouping, reply, mark read, sound gap, text hiding.

const state = vi.hoisted(() => ({
  posted: [] as { path: string; body: unknown }[],
  pushed: [] as string[],
  header: { canSend: true, windowOpen: true, windowClosesAt: null as string | null },
  fail: null as null | { status: number; message: string },
}));

vi.mock('../src/lib/api', () => {
  class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  }
  return {
    ApiError,
    api: {
      request: async (path: string, init?: { method?: string; body?: unknown }) => {
        if (path.endsWith('/chat') && !init) return state.header;
        if (init?.method === 'POST') {
          if (state.fail) throw new ApiError(state.fail.status, state.fail.message);
          state.posted.push({ path, body: init.body });
        }
        return {};
      },
    },
  };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: (h: string) => state.pushed.push(h) }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, onClick, className }: { href: string; children: React.ReactNode; onClick?: (e: React.MouseEvent) => void; className?: string }) => (
    <a href={href} className={className} onClick={onClick}>
      {children}
    </a>
  ),
}));

import { PopupStack, liftFor } from '../src/components/notifications/popup-stack';
import { addCard, cardFromNotice, createSoundGate, HIDDEN_TEXT, kindOf, POP_MS, visibleCards, type PopCard } from '../src/lib/notifications/popup';
import type { AppNotification } from '../src/lib/realtime/notifications';

const notice = (type: string, payload: Record<string, unknown>, id = 'n1'): AppNotification => ({ id, type, payload, readAt: null, createdAt: new Date().toISOString() });
const card = (n: AppNotification, key = 1, opts: Partial<{ count: number; showText: boolean; group: string }> = {}): PopCard =>
  cardFromNotice(n, { key, href: '/my-work?project=p1', count: opts.count ?? 1, showText: opts.showText ?? true, group: opts.group });

const msg = notice('WORK_ITEM_NEW', { projectId: 'p1', actorName: 'Suporna Talukder', fromSide: 'SALES', clientName: 'l_masoli', orderNumber: 'FO1E1C327043', teamName: 'Team Astra', preview: 'Client asked if the iOS build can go out today.', text: 'New client message · Harbor' });
const wa = notice('dc.reply_reminder', { clientId: 'c9', clientName: 'Opu', projectName: 'Test project', text: 'Opu is waiting for a reply' });
const ticket = notice('TICKET_ESCALATED', { projectId: 'p1', ticketId: 't1', clientName: 'harbor', text: 'Ticket waiting 2 h' });
const issue = notice('ISSUE_RAISED', { projectId: 'p1', issueId: 'i1', actorName: 'Nadia Rahman', fromSide: 'SALES', text: 'Client may cancel' });
const qc = notice('QC_WAITING', { projectId: 'p1', orderNumber: 'FO99', actorName: 'Rakib Hasan', text: 'Delivery ready for QC' });
const team = notice('ORDER_ADDED', { projectId: 'p1', orderNumber: 'FO101', needsTeam: true, text: 'New order #FO101 on harbor' });
const other = notice('MEETING_SCHEDULED', { projectId: 'p1', meetingId: 'm1', text: 'Meeting tomorrow 10:00' });

const mount = (cards: PopCard[], onClose = vi.fn(), onCloseAll = vi.fn()) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <PopupStack cards={cards} onClose={onClose} onCloseAll={onCloseAll} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  state.posted = [];
  state.pushed = [];
  state.header = { canSend: true, windowOpen: true, windowClosesAt: null };
  state.fail = null;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('card content', () => {
  it('picks the kind by notification type', () => {
    expect([msg, wa, ticket, issue, qc, team, other].map(kindOf)).toEqual(['message', 'whatsapp', 'ticket', 'issue', 'qc', 'team', 'other']);
  });

  it('a message shows the sender, role, time, client · order · team and the text, with Reply, Open chat and Mark read', async () => {
    mount([card(msg)]);
    const g = screen.getByRole('group', { name: 'Message from Suporna Talukder' });
    expect(g.getAttribute('data-kind')).toBe('message');
    expect(g.className).toContain('--pop-message');
    expect(screen.getByText('· Sales')).toBeTruthy();
    expect(screen.getByText('now')).toBeTruthy();
    expect(screen.getByText('l_masoli · FO1E1C327043 · Team Astra')).toBeTruthy();
    expect(screen.getByTestId('pop-text').textContent).toBe('Client asked if the iOS build can go out today.');
    expect(screen.getByTestId('pop-text').className).toContain('line-clamp-2');
    expect(screen.getByRole('button', { name: 'Reply' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open chat' }).getAttribute('href')).toBe('/my-work?project=p1');
    expect(screen.getByRole('button', { name: 'Mark read' })).toBeTruthy();
    expect(screen.getByText('ST')).toBeTruthy();
  });

  it('a WhatsApp client shows WhatsApp green, "Direct Clients · project", and Reply only while the window is open', async () => {
    mount([card(wa)]);
    const g = screen.getByRole('group', { name: 'WhatsApp client from Opu' });
    expect(g.className).toContain('--pop-wa');
    expect(screen.getByText('· WhatsApp')).toBeTruthy();
    expect(screen.getByText('Direct Clients · Test project')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Reply' })).toBeTruthy();
    cleanup();
    state.header = { canSend: true, windowOpen: false, windowClosesAt: null };
    mount([card(wa)]);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
    cleanup();
    state.header = { canSend: false, windowOpen: true, windowClosesAt: null };
    mount([card(wa)]);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
  });

  it('events get their colour, a letter circle when there is no sender, a named Open button and no Reply', () => {
    mount([card(ticket, 1), card(issue, 2), card(qc, 3)]);
    expect(screen.getByRole('group', { name: 'Ticket' }).className).toContain('--pop-ticket');
    expect(screen.getByText('T')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open ticket' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Issue from Nadia Rahman' }).className).toContain('--pop-issue');
    expect(screen.getByRole('link', { name: 'Open issue' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Ready for QC from Rakib Hasan' }).className).toContain('--pop-qc');
    expect(screen.getByRole('link', { name: 'Open QC' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reply' })).toBeNull();
    cleanup();
    mount([card(team, 1), card(other, 2)]);
    expect(screen.getByRole('group', { name: 'Needs a team' }).className).toContain('--pop-team');
    expect(screen.getByRole('link', { name: 'Open order' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Notification' }).className).toContain('--pop-other');
  });

  it('"Show message text" off shows "New message" for messages', () => {
    expect(card(msg, 1, { showText: false }).text).toBe(HIDDEN_TEXT);
    expect(card(wa, 1, { showText: false }).text).toBe(HIDDEN_TEXT);
    expect(card(ticket, 1, { showText: false }).text).toBe('Ticket waiting 2 h');
  });
});

describe('stack', () => {
  it('sits bottom right at 380 px, full width on a phone, is announced politely', () => {
    mount([card(msg)]);
    const s = screen.getByTestId('popup-stack');
    expect(s.className).toContain('right-4');
    expect(s.className).toContain('w-[380px]');
    expect(s.className).toContain('max-[599px]:left-3');
    expect(s.className).toContain('max-[599px]:right-3');
    expect(s.getAttribute('aria-live')).toBe('polite');
  });

  it('keeps the newest at the bottom, shows at most 3 and a "+N more" line whose Open all opens Activity', () => {
    const cards = [1, 2, 3, 4, 5].reduce<PopCard[]>((all, i) => addCard(all, card(notice('WORK_ITEM_NEW', { actorName: `Person ${i}`, preview: `Text ${i}` }, `n${i}`), i)), []);
    expect(visibleCards(cards).more).toBe(2);
    const onCloseAll = vi.fn();
    mount(cards, vi.fn(), onCloseAll);
    const groups = screen.getAllByRole('group');
    expect(groups).toHaveLength(3);
    expect(groups.at(-1)?.getAttribute('aria-label')).toBe('Message from Person 5');
    expect(screen.getByText('+2 more notifications')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open all' }));
    expect(onCloseAll).toHaveBeenCalled();
    expect(state.pushed).toEqual(['/activity']);
  });

  it('groups the same chat into one card with the count and the latest text', () => {
    let cards = addCard([], card(msg, 1, { group: 'p:p1' }));
    cards = addCard(cards, card(msg, 2, { group: 'p:p1', count: 3 }));
    expect(cards).toHaveLength(1);
    expect(cards[0].text).toBe('3 new messages · Client asked if the iOS build can go out today.');
  });

  it('lifts above a composer at the bottom right, not for one on the left', () => {
    expect(liftFor([{ top: 700, bottom: 780, right: 1440, height: 80 }], 1440, 800, 396)).toBe(100);
    expect(liftFor([{ top: 700, bottom: 780, right: 600, height: 80 }], 1440, 800, 396)).toBe(0);
    expect(liftFor([{ top: 0, bottom: 0, right: 1440, height: 0 }], 1440, 800, 396)).toBe(0);
  });
});

describe('timer', () => {
  it('closes after 7 seconds, pauses on hover, and × closes it', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    mount([card(msg)], onClose);
    const g = screen.getByRole('group');
    act(() => vi.advanceTimersByTime(3000));
    fireEvent.mouseEnter(g);
    act(() => vi.advanceTimersByTime(10_000));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseLeave(g);
    act(() => vi.advanceTimersByTime(POP_MS - 3000 - 50));
    expect(onClose).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(100));
    expect(onClose).toHaveBeenCalledWith(1);
    onClose.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledWith(1);
  });

  it('Esc closes the focused card; clicking the card opens the same place as before', () => {
    const onClose = vi.fn();
    mount([card(msg)], onClose);
    fireEvent.keyDown(screen.getByRole('group'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByTestId('pop-text'));
    expect(state.pushed).toEqual(['/my-work?project=p1']);
  });
});

describe('actions', () => {
  it('Reply posts a plain message to the project through the thread route and closes the card', async () => {
    const onClose = vi.fn();
    mount([card(msg)], onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    const box = screen.getByRole('textbox', { name: 'Reply to Suporna Talukder' });
    expect(box.getAttribute('placeholder')).toBe('Reply to Suporna…');
    fireEvent.change(box, { target: { value: 'Yes, the fix is in' } });
    fireEvent.submit(box.closest('form') as HTMLFormElement);
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(1));
    expect(state.posted).toEqual([{ path: '/work/projects/p1/items', body: { kind: 'WORK_UPDATE', updateType: 'UPDATE', body: 'Yes, the fix is in', readyToShare: false, attachments: [] } }]);
  });

  it('keeps the card open while replying and Esc closes only the box', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    mount([card(msg)], onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    act(() => vi.advanceTimersByTime(POP_MS * 3));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows the server refusal and keeps the card when a reply is not allowed', async () => {
    state.fail = { status: 403, message: 'Only Operation can send this' };
    const onClose = vi.fn();
    mount([card(msg)], onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Reply' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Hello' } });
    fireEvent.submit(screen.getByRole('textbox').closest('form') as HTMLFormElement);
    expect((await screen.findByRole('alert')).textContent).toBe('Only Operation can send this');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('a WhatsApp reply goes through the Direct Clients send route', async () => {
    mount([card(wa)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Reply' }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Got them, thanks' } });
    fireEvent.submit(screen.getByRole('textbox').closest('form') as HTMLFormElement);
    await waitFor(() => expect(state.posted).toHaveLength(1));
    expect(state.posted[0].path).toBe('/direct-clients/c9/messages');
    expect(state.posted[0].body).toMatchObject({ body: 'Got them, thanks', clientKey: expect.any(String) });
  });

  it('Mark read uses the existing read route', async () => {
    const onClose = vi.fn();
    mount([card(msg)], onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Mark read' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledWith(1));
    expect(state.posted[0].path).toBe('/notifications/n1/read');
  });
});

describe('sound gap', () => {
  it('plays at most once every two seconds', () => {
    const gate = createSoundGate();
    expect(gate(0)).toBe(true);
    expect(gate(1500)).toBe(false);
    expect(gate(2000)).toBe(true);
  });
});
