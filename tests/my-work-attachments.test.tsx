import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ItemBubble } from '@/components/work/work-history';
import type { Item } from '@/lib/work/v2';

vi.mock('@/lib/api', () => ({ ApiError: class extends Error {}, api: { request: vi.fn(async () => ({ url: 'https://files.test/pic.png?sig=1' })) } }));
vi.mock('@/lib/update-sheet/files', () => ({ openAttachment: vi.fn() }));

const base: Item = {
  id: 'i1',
  kind: 'WORK_UPDATE',
  fromSide: 'OPERATION',
  body: 'Here you go',
  readyToShare: false,
  status: null,
  statusChangedAt: null,
  openedByReceiver: true,
  createdAt: '2026-11-29T05:00:00.000Z',
  createdBy: { id: 'u1', fullName: 'Rahim Uddin' },
  owner: null,
  attachments: [],
  mine: false,
  canSetStatus: false,
  canTakeOver: false,
  canCancel: false,
};

function show(attachments: Item['attachments']) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ItemBubble
        item={{ ...base, attachments }}
        events={[]}
        mySide="SALES"
        first
        actions={{ onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() }}
      />
    </QueryClientProvider>,
  );
}

describe('My Work attachments', () => {
  afterEach(cleanup);

  it('renders an img after the download URL loads', async () => {
    show([{ id: 'a1', key: 'work/pic.png', name: 'pic.png', contentType: 'image/png', size: 2048 }]);
    const img = await screen.findByRole('img', { name: 'pic.png' });
    expect(img.getAttribute('src')).toBe('https://files.test/pic.png?sig=1');
  });

  it('renders a file chip for a PDF', () => {
    show([{ id: 'a2', key: 'work/brief.pdf', name: 'brief.pdf', contentType: 'application/pdf', size: 204800 }]);
    expect(screen.getByText('brief.pdf')).toBeTruthy();
    expect(screen.getByText('200 KB')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
  });
});
