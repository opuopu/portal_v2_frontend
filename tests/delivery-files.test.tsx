import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeliveryFiles } from '@/components/flow/order/delivery-files';
import type { Item } from '@/lib/work/v2';

vi.mock('@/lib/api', () => ({ ApiError: class extends Error {}, api: { request: vi.fn(async () => ({ url: 'https://files.test/file?sig=1' })) } }));
vi.mock('@/lib/update-sheet/files', () => ({ openAttachment: vi.fn() }));

const delivery: Item = {
  id: 'd1',
  kind: 'WORK_UPDATE',
  updateType: 'DELIVERY',
  fromSide: 'OPERATION',
  body: 'The final site is live. Handover notes attached.',
  readyToShare: false,
  status: 'NEW',
  statusChangedAt: null,
  openedByReceiver: false,
  createdAt: '2027-01-02T05:00:00.000Z',
  createdBy: { id: 'u1', fullName: 'Rakib Hasan' },
  owner: null,
  attachments: [
    { id: 'a1', key: 'work/homepage.png', name: 'homepage.png', contentType: 'image/png', size: 2048 },
    { id: 'a2', key: 'work/handover.pdf', name: 'handover.pdf', contentType: 'application/pdf', size: 4096 },
  ],
  mine: false,
  canSetStatus: true,
  canTakeOver: false,
  canCancel: false,
};

function show(item: Item) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <DeliveryFiles item={item} />
    </QueryClientProvider>,
  );
}

describe('Delivery card files', () => {
  afterEach(cleanup);

  it('shows both files of the Delivery and opens them in the file viewer', async () => {
    show(delivery);
    expect(await screen.findByRole('img', { name: 'homepage.png' })).toBeTruthy();
    fireEvent.click(screen.getByText('handover.pdf'));
    const viewer = await screen.findByRole('dialog');
    expect(viewer).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Download' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Show homepage.png' })).toBeTruthy();
  });

  it('shows nothing for a Delivery without files', () => {
    const { container } = show({ ...delivery, attachments: [] });
    expect(container.querySelector('[data-delivery-files]')).toBeNull();
  });
});
