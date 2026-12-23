import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock('../src/lib/auth/session', () => ({ useSession: () => ({ user: { id: 'me', name: 'Me' } }) }));
vi.mock('../src/lib/api', () => ({ api: { request: vi.fn(), requestFull: vi.fn() } }));

import { ConversationPane } from '../src/components/chat/conversation-pane';
import { api } from '../src/lib/api';
import type { Message } from '../src/lib/chat/messages';
import { formatSize, refusalFor } from '../src/lib/chat/upload';
import { onRefusedFiles, type Refused } from '../src/lib/files/prepare';
import { createEventBus, RealtimeContext } from '../src/lib/realtime/chat-events';

const request = api.request as unknown as ReturnType<typeof vi.fn>;

class FakeXHR {
  static all: FakeXHR[] = [];
  upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null };
  status = 200;
  aborted = false;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  url = '';
  open(_m: string, url: string) {
    this.url = url;
  }
  setRequestHeader() {}
  send() {
    FakeXHR.all.push(this);
  }
  abort() {
    this.aborted = true;
    this.onabort?.();
  }
}

const file = (name = 'photo.png', type = 'image/png', size = 2048) => {
  const f = new File(['x'], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};

const ME = { id: 'me', fullName: 'Me Myself', employeeId: 'E0' };
const msg = (id: number, over: Partial<Message> = {}): Message => ({
  id: String(id),
  conversationId: 'c1',
  sender: { id: 'ann', fullName: 'Ann Lee', employeeId: 'E1' },
  type: 'TEXT',
  body: `message ${id}`,
  replyToId: null,
  replyTo: null,
  mentionIds: [],
  clientId: `server-${id}`,
  editedAt: null,
  deleted: false,
  deletedAt: null,
  deletedById: null,
  deletedByAdmin: false,
  reactions: [],
  pinned: false,
  attachments: [],
  createdAt: new Date(Date.UTC(2026, 10, 27, 8, id)).toISOString(),
  ...over,
});
const conversation = {
  id: 'c1',
  type: 'GROUP',
  name: 'Team chat',
  projectId: null,
  isArchived: false,
  lastMessageAt: null,
  createdAt: '2026-11-01T00:00:00Z',
  myRole: 'MEMBER',
  unreadCount: 0,
  mutedUntil: null,
  hidden: false,
  lastReadMessageId: null,
  members: [{ userId: 'me', role: 'MEMBER', fullName: 'Me Myself', employeeId: 'E0' }],
  lastMessage: null,
};

let messages: Message[];
let tickets = 0;
const bus = createEventBus();

beforeEach(() => {
  FakeXHR.all = [];
  tickets = 0;
  vi.stubGlobal('XMLHttpRequest', FakeXHR);
  window.localStorage.clear();
  messages = [msg(1)];
  request.mockReset();
  request.mockImplementation(async (path: string, opts?: { method?: string; body?: Record<string, unknown> }) => {
    if (path === '/conversations/c1') return conversation;
    if (path.endsWith('/pins')) return [];
    if (path === '/files/upload-url') {
      const n = ++tickets;
      return { url: `https://s3.test/put/${n}`, key: `CHAT_ATTACHMENT/me/uuid${n}-${opts?.body?.fileName}`, method: 'PUT', headers: { 'Content-Type': String(opts?.body?.contentType) } };
    }
    if (path.startsWith('/files/download-url')) return { url: `https://s3.test/get?k=${encodeURIComponent(path)}` };
    if (path === '/conversations/c1/messages' && opts?.method === 'POST')
      return msg(60, { sender: ME, clientId: String(opts.body?.clientId), body: (opts.body?.body as string) ?? null, type: 'FILE', attachments: ((opts.body?.attachments as { key: string; name: string; mimeType: string; size: number }[]) ?? []).map((a, i) => ({ id: `a${i}`, ...a })) });
    if (path.includes('/conversations/c1/messages')) return { messages, hasMoreBefore: false, hasMoreAfter: false };
    return {};
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const mount = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RealtimeContext.Provider value={{ bus, connection: 'connected', chatUnread: 0 }}>
        <ConversationPane id="c1" />
      </RealtimeContext.Provider>
    </QueryClientProvider>,
  );
const choose = (...files: File[]) => fireEvent.change(screen.getByLabelText('Choose files'), { target: { files } });
const sendButton = () => screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement;
const posts = () => request.mock.calls.filter((c) => c[0] === '/conversations/c1/messages' && c[1]?.method === 'POST');
const upload = async (n = 0) => {
  await waitFor(() => expect(FakeXHR.all.length).toBeGreaterThan(n));
  return FakeXHR.all[n];
};

describe('rules checked before uploading', () => {
  it('says why a file is refused', () => {
    expect(refusalFor({ name: 'big.pdf', size: 4 * 1024 * 1024, type: 'application/pdf' })).toContain('3 MB');
    expect(refusalFor({ name: 'run.exe', size: 10, type: 'application/x-msdownload' })).toContain('not allowed');
    expect(refusalFor({ name: 'empty.txt', size: 0, type: 'text/plain' })).toContain('empty');
    expect(refusalFor({ name: 'ok.png', size: 10, type: 'image/png' })).toBeNull();
    expect(formatSize(1536)).toBe('2 KB');
    expect(formatSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('refuses a file over 3 MB through the shared popup and starts no upload', async () => {
    const seen: Refused[] = [];
    const off = onRefusedFiles((r) => seen.push(...r));
    mount();
    await screen.findByText('message 1');
    choose(file('huge.pdf', 'application/pdf', 30 * 1024 * 1024));
    await waitFor(() => expect(seen).toEqual([expect.objectContaining({ name: 'huge.pdf', reason: 'too-large' })]));
    off();
    expect(request.mock.calls.some((c) => c[0] === '/files/upload-url')).toBe(false);
  });

  it('refuses a type the server would refuse, and more than 10 files', async () => {
    mount();
    await screen.findByText('message 1');
    const seen: Refused[] = [];
    const off = onRefusedFiles((r) => seen.push(...r));
    choose(file('virus.exe', 'application/x-msdownload'));
    await waitFor(() => expect(seen).toEqual([expect.objectContaining({ name: 'virus.exe', reason: 'wrong-type' })]));
    off();
    choose(...Array.from({ length: 11 }, (_, i) => file(`f${i}.png`)));
    expect(await screen.findByText(/up to 10 files/)).toBeTruthy();
    await waitFor(() => expect(tickets).toBe(10));
  });
});

describe('uploading', () => {
  it('shows progress, then sends the file as an attachment with no text needed', async () => {
    mount();
    await screen.findByText('message 1');
    expect(sendButton().disabled).toBe(true);
    choose(file('plan.pdf', 'application/pdf', 5000));
    const xhr = await upload();
    expect(request).toHaveBeenCalledWith('/files/upload-url', { method: 'POST', body: { purpose: 'CHAT_ATTACHMENT', fileName: 'plan.pdf', contentType: 'application/pdf', size: 5000 } });
    act(() => xhr.upload.onprogress?.({ lengthComputable: true, loaded: 40, total: 100 }));
    expect((screen.getByLabelText('Uploading plan.pdf') as HTMLProgressElement).value).toBe(40);
    expect(screen.getByText('40%')).toBeTruthy();
    expect(sendButton().disabled).toBe(true); // still uploading
    act(() => xhr.onload?.());
    expect(await screen.findByText('Ready')).toBeTruthy();
    expect(sendButton().disabled).toBe(false);

    fireEvent.click(sendButton());
    await waitFor(() => expect(posts()).toHaveLength(1));
    const body = posts()[0][1].body;
    expect(body.attachments).toEqual([{ key: expect.stringContaining('CHAT_ATTACHMENT/me/'), name: 'plan.pdf', mimeType: 'application/pdf', size: 5000 }]);
    expect(body).not.toHaveProperty('body');
    // The tray empties, and the sent file shows as a card.
    await waitFor(() => expect(screen.queryByText('Ready')).toBeNull());
    expect(await screen.findByRole('button', { name: 'Download plan.pdf, 5 KB' })).toBeTruthy();
  });

  it('sends text and a file together', async () => {
    mount();
    await screen.findByText('message 1');
    choose(file());
    act(() => FakeXHR.all[0]?.onload?.());
    (await upload()).onload?.();
    await screen.findByText('Ready');
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'see this' } });
    fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' });
    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][1].body).toMatchObject({ body: 'see this', attachments: [expect.objectContaining({ name: 'photo.png' })] });
  });

  it('cancels an upload that is running', async () => {
    mount();
    await screen.findByText('message 1');
    choose(file('slow.pdf', 'application/pdf'));
    const xhr = await upload();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(xhr.aborted).toBe(true);
    expect(screen.queryByText('slow.pdf')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull(); // a cancel is not an error
  });

  it('keeps a failed upload with a Retry that starts again', async () => {
    mount();
    await screen.findByText('message 1');
    choose(file('flaky.png'));
    const first = await upload();
    act(() => first.onerror?.());
    expect((await screen.findByRole('alert')).textContent).toContain('did not finish');
    expect(sendButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    const second = await upload(1);
    expect(tickets).toBe(2);
    act(() => second.onload?.());
    expect(await screen.findByText('Ready')).toBeTruthy();
    expect(sendButton().disabled).toBe(false);
  });

  it('removes a finished file before sending', async () => {
    mount();
    await screen.findByText('message 1');
    choose(file('oops.png'));
    (await upload()).onload?.();
    await screen.findByText('Ready');
    fireEvent.click(screen.getByRole('button', { name: 'Remove oops.png' }));
    expect(screen.queryByText('oops.png')).toBeNull();
    expect(sendButton().disabled).toBe(true);
  });
});

describe('drag and paste', () => {
  it('takes files dropped on the conversation', async () => {
    mount();
    await screen.findByText('message 1');
    const area = screen.getByLabelText('Messages').parentElement!.parentElement!;
    fireEvent.dragOver(area, { dataTransfer: { types: ['Files'], files: [] } });
    expect(screen.getByText('Drop files to attach them')).toBeTruthy();
    fireEvent.drop(area, { dataTransfer: { types: ['Files'], files: [file('dropped.png')] } });
    expect(screen.queryByText('Drop files to attach them')).toBeNull();
    await upload();
    expect(screen.getByText(/dropped\.png/)).toBeTruthy();
  });

  it('takes a pasted screenshot but lets pasted text paste normally', async () => {
    mount();
    await screen.findByText('message 1');
    const text = fireEvent.paste(screen.getByLabelText('Message'), { clipboardData: { files: [] } });
    expect(text).toBe(true); // not prevented
    const shot = fireEvent.paste(screen.getByLabelText('Message'), { clipboardData: { files: [file('screenshot.png')] } });
    expect(shot).toBe(false); // handled as an attachment
    await upload();
    expect(screen.getByText(/screenshot\.png/)).toBeTruthy();
  });
});

describe('showing files in messages', () => {
  it('shows an image as a thumbnail and opens it on click; other files as cards', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    messages = [
      msg(2, {
        type: 'FILE',
        body: 'two files',
        attachments: [
          { id: 'a1', key: 'CHAT_ATTACHMENT/ann/x-shot.png', name: 'shot.png', mimeType: 'image/png', size: 1000 },
          { id: 'a2', key: 'CHAT_ATTACHMENT/ann/x-sheet.xlsx', name: 'sheet.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 1_572_864 },
        ],
      }),
    ];
    mount();
    const img = (await screen.findByAltText('shot.png')) as HTMLImageElement;
    expect(img.src).toContain('https://s3.test/get');
    const card = screen.getByRole('button', { name: 'Download sheet.xlsx, 1.5 MB' });
    expect(within(card).getByText('Download')).toBeTruthy();
    fireEvent.click(card);
    await waitFor(() => expect(open).toHaveBeenCalledWith(expect.stringContaining('https://s3.test/get'), '_blank', 'noopener,noreferrer'));
    expect(screen.getByText('two files')).toBeTruthy();
    open.mockRestore();
  });

  it('hides the files of a deleted message', async () => {
    messages = [msg(3, { type: 'FILE', deleted: true, body: null, attachments: [] })];
    mount();
    expect(await screen.findByText('This message was deleted')).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Attachments' })).toBeNull();
  });
});
