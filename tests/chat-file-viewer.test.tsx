import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileViewer } from '@/components/chat/file-viewer';
import { ChatFilesProvider } from '@/components/chat/chat-files';
import { ItemBubble } from '@/components/work/work-history';
import { MessageBubble } from '@/components/direct-clients/chat/message-bubble';
import { dcViewerFiles, freshDcLink } from '@/lib/direct-clients/viewer-files';
import { stepZoom, type ViewerFile } from '@/lib/chat/file-viewer';
import type { Item } from '@/lib/work/v2';
import type { DcMessage } from '@/lib/direct-clients/types';
import { api } from '@/lib/api';
import { openAttachment } from '@/lib/update-sheet/files';

vi.mock('@/lib/api', () => ({
  ApiError: class extends Error {},
  api: { request: vi.fn(async (path: string) => ({ url: `https://files.example/${decodeURIComponent(path.split('key=')[1] ?? '')}?sig=1` })) },
}));
vi.mock('@/lib/update-sheet/files', () => ({ openAttachment: vi.fn() }));

const file = (id: string, name: string, mimeType: string, over: Partial<ViewerFile> = {}): ViewerFile => ({
  id,
  name,
  mimeType,
  size: 188_416,
  sender: 'Suporna Talukder',
  sentAt: '2026-12-30T07:10:00.000Z',
  getUrl: vi.fn(async () => `https://files.example/${name}?sig=1`),
  ...over,
});

const picture = file('f1', 'image.webp', 'image/webp');
const pdf = file('f2', 'Project-brief.pdf', 'application/pdf');
const doc = file('f3', 'Contract.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
const chat = [picture, pdf, doc];

function Harness({ files = chat, start = 'f1' }: { files?: ViewerFile[]; start?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open file
      </button>
      {open && <FileViewer files={files} startId={start} onClose={() => setOpen(false)} returnFocus={document.querySelector<HTMLElement>('button')} />}
    </>
  );
}

const openViewer = async (files?: ViewerFile[], start?: string) => {
  render(<Harness files={files} start={start} />);
  const trigger = screen.getByRole('button', { name: 'Open file' });
  trigger.focus();
  fireEvent.click(trigger);
  await screen.findByRole('dialog');
  return trigger;
};

const loadedImage = async (name: string) => {
  const img = await screen.findByRole('img', { name });
  fireEvent.load(img);
  return img;
};

const clipboard = { write: vi.fn(async () => undefined), writeText: vi.fn(async () => undefined) };

beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  vi.stubGlobal('ClipboardItem', class {
    constructor(public items: Record<string, Blob>) {}
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['x'], { type: 'image/png' }) })));
  clipboard.write.mockClear();
  clipboard.writeText.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('File viewer: content by type', () => {
  it('shows a picture large, with name and "size · sender · when"', async () => {
    await openViewer();
    const img = await loadedImage('image.webp');
    expect(img.getAttribute('src')).toBe('https://files.example/image.webp?sig=1');
    expect(screen.getByText('image.webp', { selector: 'p' })).toBeTruthy();
    expect(screen.getByText(/184 KB · Suporna Talukder · /)).toBeTruthy();
    expect(screen.getByText(/1 of 3 in this chat/)).toBeTruthy();
  });

  it('shows a PDF inside the viewer with the browser renderer', async () => {
    await openViewer(chat, 'f2');
    await waitFor(() => expect(document.querySelector('object[type="application/pdf"]')?.getAttribute('data')).toBe('https://files.example/Project-brief.pdf?sig=1'));
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy();
  });

  it('shows "No preview" with Download and Open in new tab for other files', async () => {
    await openViewer(chat, 'f3');
    expect(screen.getByText('No preview for this file type.')).toBeTruthy();
    // The top bar's icons plus the two buttons under the message.
    expect(screen.getAllByRole('button', { name: 'Download' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Open in new tab' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });

  it('a file the person may not open shows the error state, not the file', async () => {
    const denied = file('f9', 'secret.png', 'image/png', { getUrl: vi.fn(async () => Promise.reject(new Error('403'))) });
    await openViewer([denied], 'f9');
    expect((await screen.findByRole('alert')).textContent).toContain("This file can't be opened here.");
    expect(screen.queryByRole('img', { name: 'secret.png' })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Download' })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: 'Open in new tab' })).toHaveLength(2);
  });

  it('a picture whose link fails to load shows the error state', async () => {
    await openViewer();
    fireEvent.error(await screen.findByRole('img', { name: 'image.webp' }));
    expect((await screen.findByRole('alert')).textContent).toContain("can't be opened here");
  });
});

describe('File viewer: closing and focus', () => {
  it('closes with × and gives focus back to the clicked file', async () => {
    const trigger = await openViewer();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes with Esc', async () => {
    await openViewer();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes on a click on the dark area, not on the file', async () => {
    await openViewer();
    fireEvent.click(await loadedImage('image.webp'));
    expect(screen.queryByRole('dialog')).toBeTruthy();
    fireEvent.click(screen.getByTestId('file-viewer-stage'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps Tab inside the viewer, and icons have labels', async () => {
    await openViewer();
    for (const label of ['Zoom out', 'Fit to screen', 'Zoom in', 'Copy image', 'Download', 'Open in new tab', 'Close']) {
      const b = screen.getByRole('button', { name: label });
      expect(b.getAttribute('title')).toBe(label);
    }
    const dialog = screen.getByRole('dialog');
    const items = Array.from(dialog.querySelectorAll<HTMLElement>('button:not([disabled])'));
    items[items.length - 1].focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(items[items.length - 1]);
  });
});

describe('File viewer: zoom', () => {
  it('steps by 25% between 50% and 300%', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(0.5, -1)).toBe(0.5);
    expect(stepZoom(3, 1)).toBe(3);
    expect(stepZoom(1.1, 1)).toBe(1.25);
  });

  it('buttons, + / − keys, Ctrl + wheel and Fit', async () => {
    await openViewer();
    await loadedImage('image.webp');
    const zoomText = () => screen.getByText(/in this chat/).textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(zoomText()).toContain('125%');
    fireEvent.keyDown(document, { key: '+' });
    expect(zoomText()).toContain('150%');
    fireEvent.keyDown(document, { key: '-' });
    expect(zoomText()).toContain('125%');
    fireEvent.wheel(screen.getByTestId('file-viewer-stage'), { deltaY: -100, ctrlKey: true });
    expect(zoomText()).toContain('150%');
    fireEvent.wheel(screen.getByTestId('file-viewer-stage'), { deltaY: 100 });
    expect(zoomText()).toContain('150%');
    for (let i = 0; i < 10; i++) fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(zoomText()).toContain('300%');
    expect((screen.getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Fit to screen' }));
    expect(zoomText()).toContain('100%');
    for (let i = 0; i < 10; i++) fireEvent.keyDown(document, { key: '-' });
    expect(zoomText()).toContain('50%');
    expect((screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('File viewer: next and previous', () => {
  it('moves through this chat in sent order and stops at the ends', async () => {
    await openViewer();
    const prev = screen.getByRole('button', { name: 'Previous file' }) as HTMLButtonElement;
    const next = screen.getByRole('button', { name: 'Next file' }) as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    fireEvent.click(next);
    expect(screen.getByText(/2 of 3 in this chat/)).toBeTruthy();
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText(/3 of 3 in this chat/)).toBeTruthy();
    expect(next.disabled).toBe(true);
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText(/3 of 3 in this chat/)).toBeTruthy();
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(screen.getByText(/2 of 3 in this chat/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show image.webp' }));
    expect(screen.getByText(/1 of 3 in this chat/)).toBeTruthy();
  });

  it('phone: swipe left and right; zoom and ‹ › buttons hidden on small screens', async () => {
    await openViewer();
    const stage = screen.getByTestId('file-viewer-stage');
    fireEvent.touchStart(stage, { touches: [{ clientX: 300, clientY: 400 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 120, clientY: 410 }] });
    expect(screen.getByText(/2 of 3 in this chat/)).toBeTruthy();
    fireEvent.touchStart(stage, { touches: [{ clientX: 100, clientY: 400 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 300, clientY: 400 }] });
    expect(screen.getByText(/1 of 3 in this chat/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Zoom in' }).parentElement?.className).toContain('max-sm:hidden');
    expect(screen.getByRole('button', { name: 'Next file' }).className).toContain('max-sm:hidden');
    expect(screen.getByRole('dialog').className).toContain('fixed inset-0');
  });

  it('phone: pinch zooms the picture', async () => {
    await openViewer();
    await loadedImage('image.webp');
    const stage = screen.getByTestId('file-viewer-stage');
    fireEvent.touchStart(stage, { touches: [{ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 100 }] });
    fireEvent.touchMove(stage, { touches: [{ clientX: 50, clientY: 100 }, { clientX: 250, clientY: 100 }] });
    expect(screen.getByText(/in this chat/).textContent).toContain('200%');
  });
});

describe('File viewer: copy and download', () => {
  it('copies the picture itself', async () => {
    await openViewer();
    await loadedImage('image.webp');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy image' })));
    expect(clipboard.write).toHaveBeenCalledTimes(1);
    expect(clipboard.writeText).not.toHaveBeenCalled();
    expect(await screen.findByText('Image copied')).toBeTruthy();
  });

  it('copies the link for a PDF', async () => {
    await openViewer(chat, 'f2');
    await waitFor(() => expect(document.querySelector('object')).toBeTruthy());
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy link' })));
    expect(clipboard.writeText).toHaveBeenCalledWith('https://files.example/Project-brief.pdf?sig=1');
    expect(await screen.findByText('Link copied')).toBeTruthy();
  });

  it('falls back to the link when the browser blocks copying the image', async () => {
    clipboard.write.mockRejectedValueOnce(new Error('NotAllowed'));
    await openViewer();
    await loadedImage('image.webp');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Copy image' })));
    expect(clipboard.writeText).toHaveBeenCalledWith('https://files.example/image.webp?sig=1');
    expect(await screen.findByText('Link copied')).toBeTruthy();
  });

  it('downloads under the original file name', async () => {
    const saved: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    URL.createObjectURL = vi.fn(() => 'blob:local/1');
    URL.revokeObjectURL = vi.fn();
    await openViewer(chat, 'f3');
    await act(async () => fireEvent.click(screen.getAllByRole('button', { name: 'Download' })[0]));
    await waitFor(() => expect(saved).toEqual(['Contract.docx']));
    click.mockRestore();
  });
});

const item = (id: string, at: string, attachments: Item['attachments']): Item => ({
  id,
  kind: 'WORK_UPDATE',
  fromSide: 'OPERATION',
  body: 'Files attached',
  readyToShare: false,
  status: null,
  statusChangedAt: null,
  openedByReceiver: true,
  createdAt: at,
  createdBy: { id: 'u1', fullName: 'Nur Mohammad' },
  owner: null,
  attachments,
  mine: false,
  canSetStatus: false,
  canTakeOver: false,
  canCancel: false,
});

const bubble = (i: Item) => <ItemBubble key={i.id} item={i} events={[]} mySide="SALES" first actions={{ onStatus: vi.fn(), onTakeOver: vi.fn(), onCancel: vi.fn() }} />;
const withQuery = (node: React.ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>;

describe('Order chats', () => {
  const first = item('i1', '2026-12-30T05:00:00.000Z', [
    { id: 'a1', key: 'work/brief.pdf', name: 'brief.pdf', contentType: 'application/pdf', size: 1_200_000 },
    { id: 'a2', key: 'work/shot.png', name: 'shot.png', contentType: 'image/png', size: 40_000 },
  ]);
  const second = item('i2', '2026-12-30T06:00:00.000Z', [{ id: 'a3', key: 'work/budget.xlsx', name: 'budget.xlsx', contentType: 'application/vnd.ms-excel', size: 9_000 }]);

  it('a click opens the viewer on this chat\'s files; the tile in the chat looks the same', async () => {
    render(withQuery(<ChatFilesProvider>{[first, second].map(bubble)}</ChatFilesProvider>));
    const tile = screen.getByRole('button', { name: /brief\.pdf/ });
    expect(tile.textContent).toContain('1.1 MB');
    tile.focus();
    fireEvent.click(tile);
    await screen.findByRole('dialog');
    expect(screen.getByText(/1 of 3 in this chat/)).toBeTruthy();
    expect(document.getElementById('file-viewer-meta')?.textContent).toContain('Nur Mohammad');
    await waitFor(() => expect(document.querySelector('object')?.getAttribute('data')).toBe('https://files.example/work/brief.pdf?sig=1'));
    expect(api.request).toHaveBeenCalledWith('/files/download-url?key=work%2Fbrief.pdf');
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(screen.getByText(/3 of 3 in this chat/)).toBeTruthy();
    expect(screen.getByText('No preview for this file type.')).toBeTruthy();
    expect(openAttachment).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(tile);
  });

  it('next / previous stays inside the same chat', async () => {
    const other = item('i3', '2026-12-30T05:30:00.000Z', [{ id: 'a9', key: 'work/other.pdf', name: 'other.pdf', contentType: 'application/pdf', size: 9_000 }]);
    render(
      withQuery(
        <>
          <ChatFilesProvider>{bubble(first)}</ChatFilesProvider>
          <ChatFilesProvider>{bubble(other)}</ChatFilesProvider>
        </>,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: /brief\.pdf/ }));
    await screen.findByRole('dialog');
    expect(screen.getByText(/1 of 2 in this chat/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show other.pdf' })).toBeNull();
  });

  it('outside a chat a file still opens in a new tab as before', () => {
    render(withQuery(bubble(second)));
    fireEvent.click(screen.getByRole('button', { name: /budget\.xlsx/ }));
    expect(openAttachment).toHaveBeenCalledWith('work/budget.xlsx');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

const dc = (id: string, at: string, attachments: DcMessage['attachments'], over: Partial<DcMessage> = {}): DcMessage => ({
  id,
  direction: 'IN',
  kind: 'FILE',
  body: null,
  author: 'David Clarke',
  mine: false,
  replyTo: null,
  attachments,
  sendStatus: null,
  failReason: null,
  templateName: null,
  edited: false,
  clientDeleted: false,
  createdAt: at,
  ...over,
});

describe('Direct Clients chats', () => {
  const m1 = dc('m1', '2026-12-30T05:00:00.000Z', [{ id: 'd1', fileName: 'logo.png', mimeType: 'image/png', size: 30_000, state: 'READY', url: 'https://wa.example/logo.png' }]);
  const m2 = dc('m2', '2026-12-30T05:05:00.000Z', [
    { id: 'd2', fileName: 'quote.pdf', mimeType: 'application/pdf', size: 90_000, state: 'READY', url: 'https://wa.example/quote.pdf' },
    { id: 'd3', fileName: 'video.mp4', mimeType: 'video/mp4', size: 900_000, state: 'PENDING', url: null },
  ]);

  it('a click on a file asks for the viewer instead of opening a tab; the bubble looks the same', () => {
    const onOpenFile = vi.fn();
    render(<MessageBubble message={m2} canReply={false} retrying={false} onReply={vi.fn()} onRetry={vi.fn()} onOpenFile={onOpenFile} onJump={vi.fn()} />);
    const link = screen.getByRole('link', { name: /quote\.pdf/ });
    expect(link.getAttribute('href')).toBe('https://wa.example/quote.pdf');
    fireEvent.click(link);
    expect(onOpenFile).toHaveBeenCalledWith('d2', link);
    expect(screen.getByText(/video\.mp4 · downloading/)).toBeTruthy();
  });

  it('a file the nightly job removed keeps its name and size and says it is no longer kept, with no link', () => {
    const old = dc('m0', '2026-09-01T05:00:00.000Z', [{ id: 'd0', fileName: 'invoice.pdf', mimeType: 'application/pdf', size: 48_000, state: 'READY', url: null, removed: true }]);
    render(<MessageBubble message={old} canReply={false} retrying={false} onReply={vi.fn()} onRetry={vi.fn()} onOpenFile={vi.fn()} onJump={vi.fn()} />);
    expect(screen.getByText(/invoice\.pdf · \d+ KB · This file is no longer kept\./)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
    expect(dcViewerFiles([old], vi.fn())).toEqual([]);
  });

  it('a failed message whose file was removed shows no Retry', () => {
    const failed = dc('mf', '2026-09-01T05:00:00.000Z', [{ id: 'df', fileName: 'quote.pdf', mimeType: 'application/pdf', size: 48_000, state: 'READY', url: null, removed: true }], {
      direction: 'OUT',
      mine: true,
      sendStatus: 'FAILED',
      failReason: 'Timed out',
    });
    render(<MessageBubble message={failed} canReply retrying={false} onReply={vi.fn()} onRetry={vi.fn()} onOpenFile={vi.fn()} onJump={vi.fn()} />);
    expect(screen.getByText('Timed out')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('a file removed while the chat was open says it is no longer kept in the viewer, with no download', async () => {
    const before = dc('mo', '2026-09-01T05:00:00.000Z', [{ id: 'do', fileName: 'quote.pdf', mimeType: 'application/pdf', size: 48_000, state: 'READY', url: 'https://wa.example/quote.pdf' }]);
    const after = { ...before, attachments: [{ ...before.attachments[0], url: null, removed: true }] };
    const refetch = vi.fn(async () => ({ data: { pages: [{ items: [after] }] } }));
    const files = dcViewerFiles([before], (id) => freshDcLink(id, [{ items: [before] }], Date.now() - 120_000, refetch));
    render(<FileViewer files={files} startId="do" onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/This file is no longer kept\./));
    expect(screen.queryByRole('button', { name: /download/i })).toBeNull();
  });

  it('the viewer gets this chat\'s ready files in sent order and fresh links', async () => {
    const linkOf = vi.fn(async (id: string) => `https://wa.example/fresh/${id}`);
    const files = dcViewerFiles([m1, m2], linkOf);
    expect(files.map((f) => f.name)).toEqual(['logo.png', 'quote.pdf']);
    expect(files[0].sender).toBe('David Clarke');
    render(<FileViewer files={files} startId="d2" onClose={vi.fn()} />);
    await waitFor(() => expect(document.querySelector('object')?.getAttribute('data')).toBe('https://wa.example/fresh/d2'));
    expect(screen.getByText(/2 of 2 in this chat/)).toBeTruthy();
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(await screen.findByRole('img', { name: 'logo.png' })).toBeTruthy();
  });

  it('reads the messages again for a fresh link when they are over a minute old', async () => {
    const fresh = dc('m2', m2.createdAt, [{ ...m2.attachments[0], url: 'https://wa.example/quote.pdf?new' }]);
    const refetch = vi.fn(async () => ({ data: { pages: [{ items: [fresh] }] } }));
    expect(await freshDcLink('d2', [{ items: [m2] }], Date.now(), refetch)).toBe('https://wa.example/quote.pdf');
    expect(refetch).not.toHaveBeenCalled();
    expect(await freshDcLink('d2', [{ items: [m2] }], Date.now() - 120_000, refetch)).toBe('https://wa.example/quote.pdf?new');
    await expect(freshDcLink('nope', [{ items: [m2] }], Date.now(), refetch)).rejects.toThrow();
  });

  it('a link that cannot be read again shows the error state', async () => {
    const files = dcViewerFiles([m1], async () => Promise.reject(new Error('gone')));
    render(<FileViewer files={files} startId="d1" onClose={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain("This file can't be opened here.");
  });
});
