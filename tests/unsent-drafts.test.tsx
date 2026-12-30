import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Unsent text stays with its thread, text typed during a send survives it, and a Draft cannot go twice.

const { dc } = vi.hoisted(() => ({ dc: { send: vi.fn() } }));
vi.mock('../src/lib/update-sheet/files', () => ({ uploadAttachment: vi.fn(), openAttachment: vi.fn() }));
vi.mock('../src/lib/flow/api', () => ({ useRestrictedWords: () => ({ data: { words: [] } }) }));
vi.mock('../src/lib/auth/features', () => ({ useFeatures: () => ({ clientUpdates: true, ai: true, dailyLog: true }), featuresOf: () => ({ clientUpdates: true, ai: true, dailyLog: true }) }));
vi.mock('../src/lib/api', async () => {
  const { ApiError } = await vi.importActual<typeof import('../src/lib/api/client')>('../src/lib/api/client');
  return { ApiError, api: { request: vi.fn(async () => []), requestFull: vi.fn() } };
});
vi.mock('../src/lib/direct-clients/chat-api', () => ({
  useDcLimits: () => ({ data: { textMax: 4096, files: [] }, isError: false }),
  useDcMe: () => ({ data: undefined }),
  useDcTemplates: () => ({ data: [] }),
  refusalFor: () => null,
  uploadDcFile: vi.fn(),
  sendTemplate: vi.fn(),
  sendMessage: (...a: unknown[]) => dc.send(...a),
}));

import { OrderComposer } from '../src/components/flow/order/order-composer';
import { Composer } from '../src/components/direct-clients/chat/composer';
import type { DcChatHeader } from '../src/lib/direct-clients/types';

afterEach(cleanup);

const wrap = (ui: React.ReactNode) => <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>;
const later = () => {
  let done!: () => void;
  const p = new Promise<void>((r) => (done = r));
  return { p, done };
};

const order = (orderId: string, onSend: (i: unknown) => Promise<void>) =>
  wrap(
    <OrderComposer key={orderId} side="OPERATION" lead={false} orderId={orderId} client="Maria99" orderNumbers={[]} phrases={[]} busy={false} files={null} seed={null} onQuick={vi.fn()} onSend={onSend} onIssue={vi.fn()} loadPeople={async () => []} />,
  );
const box = () => screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;

describe('order box', () => {
  it('keeps half-written text per order and brings it back on return', () => {
    const onSend = vi.fn(async () => {});
    const view = render(order('ord-a', onSend));
    fireEvent.change(box(), { target: { value: 'Half a note for order A' } });
    view.rerender(order('ord-b', onSend));
    expect(box().value).toBe('');
    fireEvent.change(box(), { target: { value: 'Note for B' } });
    view.rerender(order('ord-a', onSend));
    expect(box().value).toBe('Half a note for order A');
    view.rerender(order('ord-b', onSend));
    expect(box().value).toBe('Note for B');
  });

  it('clears only what was sent: text typed during the send stays, and the kept copy is cleared too', async () => {
    const wait = later();
    const onSend = vi.fn(() => wait.p);
    const view = render(order('ord-c', onSend));
    fireEvent.change(box(), { target: { value: 'Logo is ready' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith(expect.objectContaining({ body: 'Logo is ready' })));
    fireEvent.change(box(), { target: { value: 'Logo is ready and one more thing' } });
    await act(async () => wait.done());
    await waitFor(() => expect(box().value).toBe('and one more thing'));
    view.rerender(order('ord-d', onSend));
    view.rerender(order('ord-c', onSend));
    expect(box().value).toBe('and one more thing');
  });

  it('a send that ends after the order was left does not bring the sent text back', async () => {
    const wait = later();
    const onSend = vi.fn(() => wait.p);
    const view = render(order('ord-e', onSend));
    fireEvent.change(box(), { target: { value: 'Colours fixed today' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    view.rerender(order('ord-f', onSend));
    view.rerender(order('ord-e', onSend));
    expect(screen.getByRole('button', { name: 'Sending…' })).toHaveProperty('disabled', true);
    await act(async () => wait.done());
    await waitFor(() => expect(box().value).toBe(''));
  });

  it('a Draft closed and opened again during a slow send cannot be posted twice', async () => {
    const wait = later();
    const onSend = vi.fn(() => wait.p);
    render(order('ord-g', onSend));
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }));
    const dialog = screen.getByRole('dialog', { name: 'Draft' });
    fireEvent.change(within(dialog).getByLabelText('Message for the client'), { target: { value: 'First draft of the logo' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send to Sales' }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }));
    const again = screen.getByRole('dialog', { name: 'Draft' });
    const sendBtn = within(again).getByRole('button', { name: 'Sending…' });
    expect(sendBtn).toHaveProperty('disabled', true);
    fireEvent.click(sendBtn);
    await act(async () => {});
    expect(onSend).toHaveBeenCalledTimes(1);
    await act(async () => wait.done());
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Draft' })).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Draft' }));
    expect((within(screen.getByRole('dialog', { name: 'Draft' })).getByLabelText('Message for the client') as HTMLTextAreaElement).value).toBe('');
  });
});

const header = (clientId: string) => ({ clientId, title: 'Maria', subline: 'Logo' }) as unknown as DcChatHeader;
const chat = (clientId: string) => wrap(<Composer key={clientId} header={header(clientId)} replyTo={null} onCancelReply={vi.fn()} onSent={vi.fn()} onRefused={vi.fn()} />);
const dcBox = () => screen.getByRole('textbox', { name: 'Message to the client' }) as HTMLTextAreaElement;

describe('Direct Clients box', () => {
  it('keeps half-written text per client and brings it back on return', () => {
    const view = render(chat('c1'));
    fireEvent.change(dcBox(), { target: { value: 'Hello Maria, about the' } });
    view.rerender(chat('c2'));
    expect(dcBox().value).toBe('');
    view.rerender(chat('c1'));
    expect(dcBox().value).toBe('Hello Maria, about the');
  });

  it('keeps text typed while a send is on its way', async () => {
    let done!: (m: unknown) => void;
    dc.send.mockImplementation(() => new Promise((r) => (done = r)));
    render(chat('c3'));
    fireEvent.change(dcBox(), { target: { value: 'Your files are ready' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.change(dcBox(), { target: { value: 'Your files are ready\nPlease check' } });
    await act(async () => done({ id: 'm1' }));
    await waitFor(() => expect(dcBox().value).toBe('Please check'));
  });
});
