import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() } }));

import { SharedItemsDialog } from '../src/components/chat/chat-info';
import { api } from '../src/lib/api';

const request = api.request as unknown as ReturnType<typeof vi.fn>;

const pages: Record<string, unknown[]> = {};
beforeEach(() => {
  pages.media = [
    { items: [{ messageId: '9', createdAt: '2026-11-20T10:00:00Z', sender: { id: 'ann', fullName: 'Ann Lee' }, attachment: { id: 'a1', key: 'K/a.png', name: 'a.png', mimeType: 'image/png', size: 2048 } }], nextBefore: '9' },
    { items: [{ messageId: '5', createdAt: '2026-11-10T10:00:00Z', sender: { id: 'ann', fullName: 'Ann Lee' }, attachment: { id: 'a2', key: 'K/b.png', name: 'b.png', mimeType: 'image/png', size: 2048 } }], nextBefore: null },
  ];
  pages.files = [{ items: [{ messageId: '7', createdAt: '2026-11-15T10:00:00Z', sender: { id: 'me', fullName: 'Me Myself' }, attachment: { id: 'f1', key: 'K/plan.pdf', name: 'plan.pdf', mimeType: 'application/pdf', size: 1_572_864 } }], nextBefore: null }];
  pages.links = [{ items: [{ messageId: '8', createdAt: '2026-11-16T10:00:00Z', sender: { id: 'ann', fullName: 'Ann Lee' }, url: 'https://docs.test/page' }], nextBefore: null }];
  request.mockReset().mockImplementation(async (path: string) => {
    if (path.startsWith('/files/download-url')) return { url: 'https://s3.test/get' };
    const kind = /kind=(\w+)/.exec(path)?.[1] ?? 'media';
    const list = pages[kind];
    const first = list[0] as { nextBefore: string | null };
    return path.includes('before=') ? list[1] ?? { items: [], nextBefore: null } : first;
  });
});
afterEach(cleanup);

const show = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('media, files and links', () => {
  it('shows photos first, then loads more with the cursor', async () => {
    show(<SharedItemsDialog conversationId="d1" onClose={vi.fn()} />);
    const grid = await screen.findByRole('list', { name: 'Photos and videos' });
    expect(within(grid).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await waitFor(() => expect(within(screen.getByRole('list', { name: 'Photos and videos' })).getAllByRole('listitem')).toHaveLength(2));
    expect(request).toHaveBeenCalledWith('/conversations/d1/shared?kind=media&before=9');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('switches to Files and Links, with sender, date and a link back to the message', async () => {
    const onClose = vi.fn();
    show(<SharedItemsDialog conversationId="d1" onClose={onClose} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Files' }));
    const file = await screen.findByText('plan.pdf');
    expect(file.closest('li')!.textContent).toContain('Me Myself');
    expect(file.closest('li')!.textContent).toContain('1.5 MB');
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }));
    const link = (await screen.findByText('https://docs.test/page')) as HTMLAnchorElement;
    expect(link.getAttribute('rel')).toContain('noopener');
    const jump = within(link.closest('li')!).getByRole('link', { name: 'Show' });
    expect(jump.getAttribute('href')).toBe('/chat/d1?m=8');
    fireEvent.click(jump);
    expect(onClose).toHaveBeenCalled();
  });

  it('says what is missing when a tab is empty, and when loading fails', async () => {
    pages.files = [{ items: [], nextBefore: null }];
    show(<SharedItemsDialog conversationId="d1" onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Files' }));
    expect(await screen.findByText('No files have been shared yet.')).toBeTruthy();
    request.mockRejectedValue(new Error('no'));
    fireEvent.click(screen.getByRole('tab', { name: 'Links' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});

// The one-to-one chat's contact dialog (who the chat is with, mute shortcut, shared items) went with
// ADR 0030. The group member contact card is tested in chat-last-seen.test.tsx; muting a group is in
// chat-list.test.tsx; shared items are tested above.
