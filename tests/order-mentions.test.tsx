import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Order-thread @mentions: the picker (filter, keys, tokens), the pill, a person who left, the mention card, and the
// Mentions chip and @ badge on the Messages list.

const { request, requestFull, s } = vi.hoisted(() => ({
  request: vi.fn(),
  requestFull: vi.fn(),
  s: { canAll: true, search: '' },
}));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/flow/role', async (real) => ({ ...(await real<object>()), useFlowRole: () => ({ role: 'SALES_MEMBER', loading: false }) }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(s.search), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('../src/components/flow/order-page', () => ({ OrderPage: () => null }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request, requestFull } };
});

import { OrderComposer } from '../src/components/flow/order/order-composer';
import { MentionText } from '../src/components/work/mentions';
import { MessagesPage } from '../src/components/flow/messages-page';
import { PopupStack, markOwnName } from '../src/components/notifications/popup-stack';
import { cardFromNotice } from '../src/lib/notifications/popup';
import { MentionOverlay } from '../src/components/work/mentions';
import { backspaceMention, fromEditText, toEditText, activeQuery, clearMentionCache, filterPeople, plainMentions, toTokens, type MentionPerson } from '../src/lib/work/mentions';

const PEOPLE: MentionPerson[] = [
  { id: 'u-tauhid', name: 'Md. Tauhidul Islam', role: 'MEMBER' },
  { id: 'u-adil', name: 'Md. Adil khan', role: 'MEMBER' },
  { id: 'u-nahida', name: 'Nahida Aktar', role: 'LEAD' },
  { id: 'u-suporna', name: 'Suporna Talukder', role: 'SALES_LEAD' },
];

beforeEach(() => {
  clearMentionCache();
  s.canAll = true;
  s.search = '';
  request.mockReset().mockImplementation(async (url: string) => {
    if (url.includes('/mention-people')) return { people: PEOPLE, canMentionAll: s.canAll };
    if (url === '/pins') return [];
    return [];
  });
  requestFull.mockReset();
});
afterEach(cleanup);

describe('mention text helpers', () => {
  it('finds the @query before the caret and filters by name', () => {
    expect(activeQuery('Hi @Md. Ta', 10)).toEqual({ start: 3, query: 'Md. Ta' });
    expect(activeQuery('mail@x', 6)).toBeNull();
    expect(filterPeople(PEOPLE, 'md.').map((p) => p.id)).toEqual(['u-tauhid', 'u-adil']);
    expect(filterPeople(PEOPLE, 'nah').map((p) => p.id)).toEqual(['u-nahida']);
  });

  it('turns "@Name" into id tokens and back into "@Name"', () => {
    const t = toTokens('@Md. Tauhidul Islam and @all please', PEOPLE, true);
    expect(t).toBe('<@u-tauhid> and <@all> please');
    expect(toTokens('@all please', PEOPLE, false)).toBe('@all please');
    expect(plainMentions(t, [{ id: 'u-tauhid', name: 'Md. Tauhidul Islam', onOrder: true }])).toBe('@Md. Tauhidul Islam and @all please');
  });
});

function box(onSend = vi.fn(async () => undefined)) {
  render(
    <OrderComposer side="SALES" lead={false} orderId="ord-1" projectId="p1" client="lexas1200" orderNumbers={[]} phrases={[]} busy={false} files={null} seed={null} onQuick={vi.fn()} onSend={onSend} onIssue={vi.fn()} loadPeople={async () => []} />,
  );
  return onSend;
}
const type = (area: HTMLTextAreaElement, value: string) => {
  fireEvent.change(area, { target: { value, selectionStart: value.length, selectionEnd: value.length } });
};

describe('the @ picker', () => {
  it('opens on @, filters, moves with arrows, picks with Enter and sends the id token', async () => {
    const onSend = box();
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/projects/p1/mention-people?orderId=ord-1'));
    const area = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
    type(area, 'Hi @');
    const list = await screen.findByRole('listbox', { name: 'People on this order' });
    expect(within(list).getAllByRole('option')).toHaveLength(5);
    expect(within(list).getByText('Sales Lead')).toBeTruthy();
    expect(within(list).getByText('Everyone on this order')).toBeTruthy();

    type(area, 'Hi @md');
    const opts = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(opts.map((o) => o.textContent)).toEqual(['MMd. Tauhidul IslamMember', 'MMd. Adil khanMember']);
    fireEvent.keyDown(area, { key: 'ArrowDown' });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')[1].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(area, { key: 'Enter' });
    expect(area.value).toBe('Hi @Md. Adil khan ');
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(document.querySelector('[data-mention-chip]')?.textContent).toBe('@Md. Adil khan');
    expect(screen.queryByLabelText('Mentioned')).toBeNull();
    // Backspace right after the mention takes the whole "@Name".
    area.setSelectionRange(17, 17);
    fireEvent.keyDown(area, { key: 'Backspace' });
    expect(area.value).toBe('Hi  ');
    type(area, 'Hi @Md. Adil khan ');

    type(area, 'Hi @Md. Adil khan can you check');
    fireEvent.keyDown(area, { key: 'Enter' });
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect((onSend.mock.calls[0] as unknown as [{ body: string }])[0].body).toBe('Hi <@u-adil> can you check');
  });

  it('Esc closes the list, a click picks, and @all shows only when allowed', async () => {
    s.canAll = false;
    box();
    const area = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
    await waitFor(() => expect(request).toHaveBeenCalled());
    type(area, '@');
    const list = await screen.findByRole('listbox');
    expect(within(list).queryByText('@all')).toBeNull();
    fireEvent.keyDown(area, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    type(area, '');
    type(area, '@n');
    fireEvent.click(within(await screen.findByRole('listbox')).getByText('Nahida Aktar'));
    expect(area.value).toBe('@Nahida Aktar ');
  });

  it('the @ button opens the list', async () => {
    box();
    await waitFor(() => expect(request).toHaveBeenCalled());
    fireEvent.click(await screen.findByRole('button', { name: 'Mention someone' }));
    expect(await screen.findByRole('listbox', { name: 'People on this order' })).toBeTruthy();
  });
});

describe('showing mentions', () => {
  it('a person on the order is a pill, one who left is plain text, an unknown id is plain text, @all is a pill', () => {
    const { container } = render(
      <p>
        <MentionText
          text="<@u-tauhid> and <@u-left> and <@u-ghost> and <@all>"
          mentions={[
            { id: 'u-tauhid', name: 'Md. Tauhidul Islam', onOrder: true },
            { id: 'u-left', name: 'Rakib Hasan', onOrder: false },
          ]}
        />
      </p>,
    );
    expect(container.querySelector('[data-mention="u-tauhid"]')?.textContent).toBe('@Md. Tauhidul Islam');
    expect(container.querySelector('[data-mention="all"]')?.textContent).toBe('@all');
    expect(container.querySelector('[data-mention="u-left"]')).toBeNull();
    expect(container.textContent).toBe('@Md. Tauhidul Islam and @Rakib Hasan and @someone and @all');
  });
});

describe('the mention card', () => {
  const n = {
    id: 'n1',
    type: 'ORDER_MENTION',
    readAt: null,
    createdAt: new Date().toISOString(),
    payload: { projectId: 'p1', orderId: 'o1', itemId: 'i9', senderName: 'T.M. Nadim Hasan', orderLine: 'lexas1200 · FO2E · Team Meta Ads', body: 'Client sent the new brief. @Md. Tauhidul Islam can you start today?' },
  };

  it('is dark with "mentioned you", the order line, one Open button to the message, and no timer', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const card = cardFromNotice(n, { key: 1, href: '/ignored', count: 1, showText: true });
    expect(card.kind).toBe('mention');
    expect(card.href).toBe('/messages?project=p1&order=o1&item=i9');
    render(<QueryClientProvider client={new QueryClient()}><PopupStack cards={[card]} onClose={onClose} onCloseAll={vi.fn()} /></QueryClientProvider>);
    const el = screen.getByRole('group', { name: 'T.M. Nadim Hasan mentioned you' });
    expect(el.textContent).toContain('lexas1200 · FO2E · Team Meta Ads');
    expect(within(el).getAllByRole('link').map((a) => a.textContent)).toEqual(['Open']);
    expect(within(el).queryByText('Reply')).toBeNull();
    act(() => vi.advanceTimersByTime(60_000));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(el).getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledWith(1);
    vi.useRealTimers();
  });

  it('marks my own name', () => {
    expect(markOwnName('Hi @Md. Tauhidul Islam go', 'Md. Tauhidul Islam')).toEqual([
      { text: 'Hi ', own: false },
      { text: '@Md. Tauhidul Islam', own: true },
      { text: ' go', own: false },
    ]);
  });
});

describe('Messages list', () => {
  const at = '2026-12-19T05:00:00.000Z';
  const row = (id: string, name: string, unreadMentions: number) => ({ projectId: id, clientName: name, name, orderNumber: `FO-${id}`, unread: 1, unreadMentions, last: { text: '<@all> client approved', byName: 'Lina', mine: false, side: 'SALES', at } });
  const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MessagesPage /></QueryClientProvider>);

  it('shows the Mentions chip with its count, the @ badge only on chats with an unread mention, and asks for mentions=1', async () => {
    requestFull.mockImplementation(async () => ({ data: [row('p1', 'lexas1200', 1), row('p2', 'geordie1020', 0)], meta: { page: 1, limit: 20, total: 2, totalPage: 1, unread: 2, archived: 0, archivedUnread: 0, unreadMentions: 2 } }));
    show();
    await screen.findByText('lexas1200');
    expect(screen.getByRole('button', { name: /Mentions/ }).textContent).toContain('· 2');
    expect(screen.getAllByLabelText('You were mentioned')).toHaveLength(1);
    expect(screen.getAllByText(/@all client approved/).length).toBeGreaterThan(0);

    cleanup();
    s.search = 'mentions=1';
    show();
    await waitFor(() => expect(requestFull.mock.calls.some(([u]) => String(u).includes('mentions=1'))).toBe(true));
    expect((await screen.findByRole('button', { name: /Mentions/ })).getAttribute('aria-pressed')).toBe('true');
  }, 20_000);
});

describe('editing a message with mentions', () => {
  const mentions = [
    { id: 'u-tauhid', name: 'Md. Tauhidul Islam', onOrder: true },
    { id: 'u-left', name: 'Rakib Hasan', onOrder: false },
  ];
  const body = '<@u-tauhid> and <@u-left> and <@all> check';

  it('shows "@Name" with green pills, and saving gives back the same tokens', () => {
    const text = toEditText(body, mentions);
    expect(text).toBe('@Md. Tauhidul Islam and @Rakib Hasan and @all check');
    const ref = { current: null };
    const { container } = render(<MentionOverlay text={text} names={[...mentions.map((m) => m.name), 'all']} area={ref} pad="p-3" />);
    expect([...container.querySelectorAll('[data-mention-chip]')].map((e) => e.textContent)).toEqual(['@Md. Tauhidul Islam', '@Rakib Hasan', '@all']);
    expect(backspaceMention(text, 11, ['Md. Tauhidul Islam'])).toEqual({ text: text.slice(19), caret: 0 });
    expect(fromEditText(`${text} today`, mentions, true)).toBe(`${body} today`);
    expect(fromEditText(toEditText('<@u-ghost> hi', []), [])).toBe('<@u-ghost> hi');
  });
});
