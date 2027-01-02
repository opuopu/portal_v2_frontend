import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';

// ADR 0153: Share on the order page and the thread, the /o/<order> link, and Reply in threads.

const nav = vi.hoisted(() => ({ replaced: [] as string[], link: null as null | { projectId: string; orderId: string } | { status: number } }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: (to: string) => nav.replaced.push(to), push: vi.fn() }) }));
vi.mock('@/lib/update-sheet/files', () => ({ openAttachment: vi.fn() }));
vi.mock('@/lib/api', () => {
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
      request: vi.fn(async () => {
        const l = nav.link;
        if (l && 'status' in l) throw new ApiError(l.status, 'Not found');
        return l;
      }),
    },
  };
});

import { shareLink, shareTargets, shareText } from '@/lib/flow/share';
import { ShareOrder } from '@/components/flow/order/share-order';
import { SharedOrderLink } from '@/components/flow/order/shared-link';
import { ReplyContext, ReplyingBar, jumpToItem } from '@/components/work/reply';
import { ItemBubble } from '@/components/work/work-history';
import manifest from '@/app/manifest';
import type { StatusKey } from '@/lib/flow/types';
import type { Item } from '@/lib/work/v2';

const ORIGIN = 'https://portal.sparktech.agency';
const NOW = new Date('2027-01-01T06:00:00Z');
const order = (status: StatusKey, over: Partial<Parameters<typeof shareText>[0]> = {}) => ({
  projectId: 'p1',
  orderId: 'o1',
  orderNumber: 'FO2153988D044',
  client: 'lulussnacks',
  service: 'Website redesign',
  dueAt: '2027-01-05T10:00:00Z',
  status,
  team: { id: 't1', name: 'Game Rangers' },
  assignee: { id: 'u1', name: 'Rakib Hasan' },
  ...over,
});

describe('share text', () => {
  const first = (status: StatusKey, over = {}) => shareText(order(status, over), ORIGIN, NOW).split('\n')[0];

  it('line 1 follows the status and leaves out what is not set', () => {
    expect(first('needsTeam', { team: null, assignee: null })).toBe('New order · needs a team');
    expect(first('needsMember', { assignee: null })).toBe('Order · needs a member · Game Rangers');
    expect(first('readyToStart')).toBe('Order · ready to start · Game Rangers · Rakib Hasan');
    expect(first('inProgress')).toBe('Order · in progress · Game Rangers · Rakib Hasan');
    expect(first('inProgress', { assignee: null })).toBe('Order · in progress · Game Rangers');
    expect(first('inQc')).toBe('Order · in QC · Game Rangers');
    expect(first('readyToSend')).toBe('Order · ready to send · Game Rangers');
    expect(first('delivered')).toBe('Order · delivered · Game Rangers');
    expect(first('delivered', { team: null })).toBe('Order · delivered');
    expect(first('cancelled')).toBe('Order · cancelled');
  });

  it('lines 2 to 4: client · service · due date, the order number, the /o link', () => {
    expect(shareText(order('inQc'), ORIGIN, NOW).split('\n')).toEqual([
      'Order · in QC · Game Rangers',
      'lulussnacks · Website redesign · due Tue 5 Jan',
      'FO2153988D044',
      `${ORIGIN}/o/o1`,
    ]);
    // No order number and no due date: those parts are left out.
    expect(shareText(order('inQc', { orderNumber: null, dueAt: null }), ORIGIN, NOW).split('\n')).toEqual(['Order · in QC · Game Rangers', 'lulussnacks · Website redesign', `${ORIGIN}/o/o1`]);
  });

  it('the link is a plain https /o/<order> link; targets carry the text', () => {
    expect(shareLink({ orderId: 'o1' }, ORIGIN)).toBe(`${ORIGIN}/o/o1`);
    const t = shareTargets('Line one\nhttps://x.test/o/o1', 'lulussnacks');
    expect(t.whatsapp).toBe(`https://wa.me/?text=${encodeURIComponent('Line one\nhttps://x.test/o/o1')}`);
    expect(t.telegram).toBe(`https://t.me/share/url?url=${encodeURIComponent('https://x.test/o/o1')}&text=${encodeURIComponent('Line one')}`);
    expect(t.email.startsWith('mailto:?subject=lulussnacks&body=')).toBe(true);
  });
});

describe('Share button', () => {
  const notify = vi.fn();
  const setPointer = (coarse: boolean) => (window.matchMedia = vi.fn().mockReturnValue({ matches: coarse }) as unknown as typeof window.matchMedia);
  beforeEach(() => notify.mockReset());
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(navigator, 'share');
  });

  it('on a computer opens the popover with WhatsApp, Telegram, Email, Copy link and the text', async () => {
    setPointer(false);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(<ShareOrder order={order('inProgress')} notify={notify} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    const dialog = screen.getByRole('dialog', { name: 'Share this order' });
    expect(screen.getByTestId('share-text').textContent).toContain('Order · in progress · Game Rangers · Rakib Hasan');
    expect(screen.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(screen.getByRole('link', { name: 'Telegram' }).getAttribute('href')).toMatch(/^https:\/\/t\.me\/share\/url\?url=/);
    expect(screen.getByRole('link', { name: 'Email' }).getAttribute('href')).toMatch(/^mailto:/);
    expect(dialog).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith({ text: 'Link copied' }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/o/o1`);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Esc closes the popover', () => {
    setPointer(false);
    render(<ShareOrder order={order('inQc')} notify={notify} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('on a phone opens the phone share sheet, no popover', () => {
    setPointer(true);
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    render(<ShareOrder order={order('delivered')} notify={notify} />);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(share).toHaveBeenCalledWith({ title: 'lulussnacks', text: expect.stringContaining('Order · delivered · Game Rangers') });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('shared link /o/<order>', () => {
  const show = (id: string) =>
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SharedOrderLink orderId={id} />
      </QueryClientProvider>,
    );
  afterEach(() => {
    cleanup();
    nav.replaced.length = 0;
  });

  it('opens the order page for someone who may open it', async () => {
    nav.link = { projectId: 'p1', orderId: 'o1' };
    show('o1');
    await waitFor(() => expect(nav.replaced).toEqual(['/orders/p1?order=o1']));
  });

  it('no access: the normal not-found text, no redirect', async () => {
    nav.link = { status: 404 };
    show('o2');
    expect(await screen.findByText(/Project not found/)).toBeTruthy();
    expect(nav.replaced).toEqual([]);
  });

  it('the manifest lets the installed app take the link and reuse an open window', () => {
    const m = manifest() as ReturnType<typeof manifest> & { handle_links: string; launch_handler: { client_mode: string[] } };
    expect(m.scope).toBe('/');
    expect(m.handle_links).toBe('preferred');
    expect(m.launch_handler).toEqual({ client_mode: ['navigate-existing', 'auto'] });
  });
});

const msg = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  kind: 'WORK_UPDATE',
  fromSide: 'OPERATION',
  body: 'Homepage layout is ready for a look',
  readyToShare: false,
  status: null,
  statusChangedAt: null,
  openedByReceiver: true,
  createdAt: '2026-12-31T05:00:00.000Z',
  createdBy: { id: 'u1', fullName: 'Rakib Hasan' },
  owner: null,
  attachments: [],
  mine: false,
  canSetStatus: false,
  canTakeOver: false,
  canCancel: false,
  ...over,
});

function Thread({ items, canWrite = true }: { items: Item[]; canWrite?: boolean }) {
  const [replyTo, setReplyTo] = useState<Item | null>(null);
  return (
    <QueryClientProvider client={new QueryClient()}>
      <ReplyContext.Provider value={{ start: canWrite ? setReplyTo : null }}>
        {items.map((i) => (
          <div key={i.id} id={`item-${i.id}`}>
            <ItemBubble item={i} events={[]} mySide="SALES" first actions={{ onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() }} />
          </div>
        ))}
      </ReplyContext.Provider>
      {replyTo && <ReplyingBar item={replyTo} onCancel={() => setReplyTo(null)} />}
    </QueryClientProvider>
  );
}

describe('Reply', () => {
  afterEach(cleanup);

  it('⋯ → Reply on anyone’s message shows "Replying to" above the box; × cancels', () => {
    render(<Thread items={[msg()]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Message actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reply' }));
    expect(screen.getByText('Replying to Rakib Hasan')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel reply' }));
    expect(screen.queryByText('Replying to Rakib Hasan')).toBeNull();
  });

  it('Esc cancels the reply', () => {
    render(<Thread items={[msg()]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Message actions' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reply' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Replying to Rakib Hasan')).toBeNull();
  });

  it('own messages keep Edit/Delete next to Reply', () => {
    render(<Thread items={[msg({ mine: true, canCancel: true })]} />);
    fireEvent.click(screen.getAllByRole('button', { name: /actions/i })[0]);
    expect(screen.getByRole('menuitem', { name: 'Reply' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeTruthy();
  });

  it('someone who cannot write in the thread gets no Reply', () => {
    render(<Thread items={[msg()]} canWrite={false} />);
    expect(screen.queryByRole('button', { name: 'Message actions' })).toBeNull();
  });

  it('a sent reply shows the quote; clicking it scrolls to the original and lights it up briefly', () => {
    vi.useFakeTimers();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<Thread items={[msg(), msg({ id: 'i2', body: 'Thanks, looks good', createdBy: { id: 'u2', fullName: 'Nadia Akter' }, replyTo: { id: 'i1', author: 'Rakib Hasan', body: 'Homepage layout is ready for a look' } })]} />);
    const quote = screen.getByRole('button', { name: 'Replying to Rakib Hasan. Show the message' });
    fireEvent.click(quote);
    const original = document.getElementById('item-i1')!;
    expect(scroll).toHaveBeenCalled();
    expect(original.getAttribute('data-reply-flash')).toBe('true');
    act(() => void vi.advanceTimersByTime(2000));
    expect(original.hasAttribute('data-reply-flash')).toBe(false);
    vi.useRealTimers();
  });

  it('a quote of a deleted message says so; jumping to a message not on the page does nothing', () => {
    render(<Thread items={[msg({ id: 'i3', replyTo: { id: 'gone', author: 'Rakib Hasan', body: null } })]} />);
    expect(screen.getByText('This message is no longer available')).toBeTruthy();
    expect(() => jumpToItem('gone')).not.toThrow();
  });
});

describe('no empty band on a plain message', () => {
  afterEach(cleanup);
  const bubble = (id: string) => document.getElementById(`item-${id}`)!;

  it('my own plain message (Edit/Delete/Reply in ⋯): no header row and no quote element; the ⋯ sits beside the bubble', () => {
    render(<Thread items={[msg({ id: 'p1', mine: true, canCancel: true, canEdit: true, body: 'Sent the revised logo files' })]} />);
    expect(bubble('p1').querySelector('[data-bubble-head]')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Replying to/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Message actions' })).toBeTruthy();
    expect(bubble('p1').querySelector('[data-kind]')?.firstElementChild?.textContent).not.toBe('');
  });

  it("someone else's plain message and a message with files: no header row either", () => {
    render(<Thread items={[msg({ id: 'p2' }), msg({ id: 'p3', attachments: [{ id: 'a1', key: 'k', name: 'brief.pdf', contentType: 'application/pdf', size: 2000 }] })]} />);
    expect(bubble('p2').querySelector('[data-bubble-head]')).toBeNull();
    expect(bubble('p3').querySelector('[data-bubble-head]')).toBeNull();
  });

  it('a real reply shows its quote, with no empty row above it', () => {
    render(<Thread items={[msg({ id: 'r1', mine: true, canCancel: true, replyTo: { id: 'x', author: 'Rakib Hasan', body: 'Homepage layout is ready' } })]} />);
    expect(bubble('r1').querySelector('[data-bubble-head]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Replying to Rakib Hasan. Show the message' })).toBeTruthy();
  });
});
