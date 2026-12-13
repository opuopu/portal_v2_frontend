import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-317 (ADR 0063): AI screens other than the client update: handover note, order summary, Ask, delivery proof,
// meeting recording and tasks, and the Super Admin settings.

const request = vi.fn();
vi.mock('../src/lib/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
  api: { request: (...a: unknown[]) => request(...a) },
}));

import { HandoverNote } from '../src/components/ai/handover-note';
import { OrderSummary } from '../src/components/ai/order-summary';
import { AskThreadPanel, parseAnswer } from '../src/components/ai/ask-thread';
import { DeliveryProofPanel, proofWord } from '../src/components/ai/delivery-proof';
import { MeetingRecordingPanel, MeetingTasksList } from '../src/components/ai/meeting-recording';
import { AiSettings } from '../src/components/ai/ai-settings';

const on = { available: true, reason: null, message: null };
const off = { available: false, reason: 'OFF', message: 'AI is switched off.' };
const capped = { available: false, reason: 'CAPPED', message: 'AI is paused for today.' };
const U1 = '11111111-1111-4111-8111-111111111111';
const result = (over = {}) => ({ id: 'r1', feature: 'x', projectId: 'p1', status: 'OK', label: 'AI draft', message: null, text: 'Hello text', ...over });
const wrap = (ui: React.ReactElement, qc = new QueryClient()) => render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);

beforeEach(() => {
  request.mockReset();
});
afterEach(cleanup);

const routes = (map: Record<string, unknown>) =>
  request.mockImplementation(async (path: string, opts?: { method?: string }) => {
    // T-337: both feature switches on, so each AI part shows by the AI status alone.
    if (path === '/auth/me/access') return { systemRole: 'USER', menu: [], toolPermissions: [], features: { clientUpdates: true, ai: true } };
    const hit = map[`${opts?.method ?? 'GET'} ${path}`] ?? map[path];
    if (hit === undefined) throw new Error(`unrouted ${JSON.stringify(path)} ${JSON.stringify(opts)} ${opts?.method ?? 'GET'} ${path}`);
    return typeof hit === 'function' ? (hit as () => unknown)() : hit;
  });

describe('HandoverNote', () => {
  it('shows Writing with the plain count, then the AI draft', async () => {
    routes({ '/ai/status': on, '/ai/results/r1': result({ status: 'PENDING', text: null }) });
    wrap(<HandoverNote note={{ resultId: 'r1', status: 'PENDING', label: 'AI draft' }} fallback="3 open tickets" />);
    expect(await screen.findByText('Writing…')).toBeTruthy();
    expect(screen.getByText('3 open tickets')).toBeTruthy();
  });
  it('shows the note as an AI draft when ready', async () => {
    routes({ '/ai/status': on, '/ai/results/r1': result({ text: 'Profile A: 2 tickets.' }) });
    wrap(<HandoverNote note={{ resultId: 'r1', status: 'PENDING', label: 'AI draft' }} fallback="3 open tickets" />);
    expect(await screen.findByText('Profile A: 2 tickets.')).toBeTruthy();
    expect(screen.getByText('AI draft')).toBeTruthy();
  });
  it('falls back to the plain count when it failed, or when paused', async () => {
    routes({ '/ai/status': on, '/ai/results/r1': result({ status: 'FAILED', text: null }) });
    wrap(<HandoverNote note={{ resultId: 'r1', status: 'PENDING', label: 'AI draft' }} fallback="3 open tickets" />);
    expect(await screen.findByText('3 open tickets')).toBeTruthy();
    expect(screen.queryByText('Writing…')).toBeNull();
    cleanup();
    routes({ '/ai/status': capped, '/ai/results/r1': result({ status: 'CAPPED', text: null }) });
    wrap(<HandoverNote note={{ resultId: 'r1', status: 'CAPPED', label: 'AI draft' }} fallback="3 open tickets" />);
    expect(await screen.findByText('AI is paused for today')).toBeTruthy();
    expect(screen.getByText('3 open tickets')).toBeTruthy();
  });
});

describe('OrderSummary', () => {
  it('is hidden when the row has no aiSummary (not the Lead or backup) or AI is off', async () => {
    routes({ '/ai/status': on });
    const a = wrap(<OrderSummary orderId="o1" projectId="p1" summary={undefined} />);
    expect(a.container.innerHTML).toBe('');
    cleanup();
    routes({ '/ai/status': off });
    const b = wrap(<OrderSummary orderId="o1" projectId="p1" summary={null} />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ai/status'));
    expect(b.container.innerHTML).toBe('');
  });
  it('shows a stored summary as AI draft, Writing while pending, and a button when none', async () => {
    routes({ '/ai/status': on });
    wrap(<OrderSummary orderId="o1" projectId="p1" summary={{ resultId: 'r9', label: 'AI draft', text: 'Wants: a logo', writing: false }} />);
    expect(await screen.findByText('Wants: a logo')).toBeTruthy();
    expect(screen.getByText('AI draft')).toBeTruthy();
    cleanup();
    routes({ '/ai/status': on });
    wrap(<OrderSummary orderId="o1" projectId="p1" summary={{ resultId: 'r9', label: 'AI draft', text: null, writing: true }} />);
    expect(await screen.findByText('Writing…')).toBeTruthy();
    cleanup();
    routes({ '/ai/status': on, 'POST /ai/runs': { resultId: 'r2', status: 'PENDING', label: 'AI draft' }, '/ai/results/r2': result({ id: 'r2', text: 'Wants: a site' }) });
    wrap(<OrderSummary orderId="o1" projectId="p1" summary={null} />);
    fireEvent.click(await screen.findByText('Write summary'));
    expect(await screen.findByText('Wants: a site')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/ai/runs', { method: 'POST', body: { feature: 'orderSummary', projectId: 'p1', input: { orderId: 'o1' } } });
  });
  it('says paused when capped', async () => {
    routes({ '/ai/status': capped });
    wrap(<OrderSummary orderId="o1" projectId="p1" summary={null} />);
    expect(await screen.findByText('AI is paused for today')).toBeTruthy();
  });
});

describe('AskThreadPanel', () => {
  it('parses the sources line', () => {
    expect(parseAnswer(`It is blue.\nSources: ${U1}`)).toEqual({ answer: 'It is blue.', ids: [U1] });
  });
  it('is hidden for a Viewer and when AI is off', async () => {
    routes({ '/ai/status': on });
    expect(wrap(<AskThreadPanel projectId="p1" viewer projectKey={['k']} />).container.innerHTML).toBe('');
    cleanup();
    routes({ '/ai/status': off });
    const b = wrap(<AskThreadPanel projectId="p1" projectKey={['k']} />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ai/status'));
    expect(b.container.innerHTML).toBe('');
  });
  it('asks, shows Writing, then the answer with quoted messages that link to the item', async () => {
    const qc = new QueryClient();
    qc.setQueryData(['k'], { items: [{ id: U1, body: 'Use the blue logo please' }] });
    routes({ '/ai/status': on, 'POST /ai/runs': { resultId: 'r1', status: 'PENDING', label: 'AI draft' }, '/ai/results/r1': result({ text: `Blue.\nSources: ${U1}` }) });
    wrap(<AskThreadPanel projectId="p1" projectKey={['k']} />, qc);
    fireEvent.click(await screen.findByText('Ask about this thread'));
    fireEvent.change(screen.getByLabelText('Your question'), { target: { value: 'Which colour?' } });
    fireEvent.click(screen.getByText('Ask'));
    expect(await screen.findByText('Blue.')).toBeTruthy();
    const link = screen.getByText('“Use the blue logo please”').closest('a');
    expect(link?.getAttribute('href')).toBe(`/my-work?project=p1&item=${U1}`);
    expect(screen.getByText('AI draft')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/ai/runs', { method: 'POST', body: { feature: 'askThread', projectId: 'p1', input: { question: 'Which colour?' } } });
  });
  it('says paused when capped', async () => {
    routes({ '/ai/status': capped });
    wrap(<AskThreadPanel projectId="p1" projectKey={['k']} />);
    expect(await screen.findByText('AI is paused for today')).toBeTruthy();
  });
});

describe('DeliveryProofPanel', () => {
  const pickFile = (f: File) => fireEvent.change(screen.getByLabelText('Delivered screenshot'), { target: { files: [f] } });
  it('refuses a wrong type or a file over 5 MB before any request', async () => {
    routes({ '/ai/status': on });
    wrap(<DeliveryProofPanel projectId="p1" orderId="o1" />);
    await screen.findByText('Check delivery screenshot');
    pickFile(new File(['x'], 'a.gif', { type: 'image/gif' }));
    expect(await screen.findByText('Only PNG, JPEG or WebP images are allowed.')).toBeTruthy();
    pickFile(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'a.png', { type: 'image/png' }));
    expect(await screen.findByText('The screenshot must be 5 MB or smaller.')).toBeTruthy();
    expect(request.mock.calls.some((c) => String(c[0]).includes('upload-url'))).toBe(false);
  });
  it('uploads, then shows only the result and changes no status', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    routes({
      '/ai/status': on,
      'POST /ai/delivery-proof/upload-url': { url: 'https://s3/x', key: 'delivery-proof/p1/k.png', method: 'PUT', headers: { 'Content-Type': 'image/png' } },
      'POST /ai/runs': { resultId: 'r1', status: 'PENDING', label: 'AI draft' },
      '/ai/results/r1': result({ text: 'Looks delivered.', result: { delivered: 'yes', orderIdMatches: false, profileNameMatches: null, note: 'Looks delivered.' } }),
    });
    wrap(<DeliveryProofPanel projectId="p1" orderId="o1" />);
    await screen.findByText('Check delivery screenshot');
    pickFile(new File(['x'], 'a.png', { type: 'image/png' }));
    expect(await screen.findByText('Looks delivered.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('https://s3/x', expect.objectContaining({ method: 'PUT' }));
    expect(request).toHaveBeenCalledWith('/ai/runs', { method: 'POST', body: { feature: 'deliveryProof', projectId: 'p1', input: { orderId: 'o1', key: 'delivery-proof/p1/k.png' } } });
    expect(screen.getByText('Order ID matches').nextSibling?.textContent).toBe('No');
    expect(screen.getByText('Profile name matches').nextSibling?.textContent).toBe('Unclear');
    expect(request.mock.calls.some((c) => String(c[0]).includes('status'))).toBe(true); // only /ai/status
    expect(request.mock.calls.filter((c) => c[1]?.method === 'PATCH').length).toBe(0);
    vi.unstubAllGlobals();
  });
  it('T-318: reads the true/false/null matches the server sends', () => {
    expect([proofWord(true), proofWord(false), proofWord(null), proofWord('yes'), proofWord('unclear')]).toEqual(['Yes', 'No', 'Unclear', 'Yes', 'Unclear']);
  });
});

describe('Meeting recording', () => {
  const rec = (over = {}) => ({
    meetingId: 'm1', recording: { contentType: 'audio/mpeg', size: 10 }, writing: false, lastStatus: 'OK', assignee: { id: 'u1', fullName: 'Rana' }, tasks: [],
    result: { label: 'AI draft', transcript: 'Full words said.', summary: ['Line one'], actionItems: ['Send the file'] }, ...over,
  });
  it('shows the summary, action items and transcript', async () => {
    routes({ '/ai/status': on, '/work/meetings/m1/recording': rec() });
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    fireEvent.click(await screen.findByText('Recording'));
    expect(await screen.findByText('Line one')).toBeTruthy();
    expect(screen.getByText('Send the file')).toBeTruthy();
    expect(screen.getByText('Full words said.')).toBeTruthy();
    expect(screen.getByText('AI draft')).toBeTruthy();
  });
  it('shows Writing while the AI works, and refuses a wrong type or an oversized file', async () => {
    routes({ '/ai/status': on, '/work/meetings/m1/recording': rec({ writing: true, result: null }) });
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    fireEvent.click(await screen.findByText('Recording'));
    expect(await screen.findByText('Writing…')).toBeTruthy();
    const input = screen.getByLabelText('Meeting recording file');
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText('Only MP3, M4A, WAV, OGG or WebM audio is allowed.')).toBeTruthy();
    fireEvent.change(input, { target: { files: [new File([new Uint8Array(14 * 1024 * 1024 + 1)], 'a.mp3', { type: 'audio/mpeg' })] } });
    expect(await screen.findByText('The recording must be 14 MB or smaller.')).toBeTruthy();
  });
  it('uploads through the presigned address and attaches it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    routes({
      '/ai/status': on,
      '/work/meetings/m1/recording': rec({ recording: null, result: null }),
      'POST /work/meetings/m1/recording/upload-url': { url: 'https://s3/a', key: 'k.mp3', method: 'PUT', headers: { 'Content-Type': 'audio/mpeg' } },
      'POST /work/meetings/m1/recording': { resultId: 'r1', message: null },
    });
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    fireEvent.click(await screen.findByText('Recording'));
    await screen.findByText('Upload recording');
    fireEvent.change(screen.getByLabelText('Meeting recording file'), { target: { files: [new File(['x'], 'a.mp3', { type: 'audio/mpeg' })] } });
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/meetings/m1/recording', { method: 'POST', body: { key: 'k.mp3' } }));
    vi.unstubAllGlobals();
  });
  it('is hidden when AI is off', async () => {
    routes({ '/ai/status': off });
    const a = wrap(<MeetingRecordingPanel meetingId="m1" />);
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ai/status'));
    expect(a.container.innerHTML).toBe('');
  });
  it('Meeting tasks: lists open tasks and ticks one with PATCH', async () => {
    routes({
      '/work/meeting-tasks': [{ id: 't1', text: 'Send the file', done: false, project: { id: 'p1', name: 'Logo', client: 'c1' }, meeting: { id: 'm1', scheduledAt: '2026-12-01T10:00:00Z' } }],
      'PATCH /work/meeting-tasks/t1': { ok: true },
    });
    wrap(<MeetingTasksList />);
    fireEvent.click(await screen.findByLabelText('Send the file'));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/meeting-tasks/t1', { method: 'PATCH', body: { done: true } }));
  });
});

describe('AiSettings', () => {
  const view = { enabled: false, dailyCapUsd: 2, spentTodayUsd: 0.5, setUp: true, refusedHere: false };
  it('shows the switch, the cap and today spend, and saves each', async () => {
    routes({ '/ai/settings': view, 'PATCH /ai/settings': { ...view, enabled: true } });
    wrap(<AiSettings />);
    expect(await screen.findByText('Spent today: $0.50')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('AI is on'));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ai/settings', { method: 'PATCH', body: { enabled: true } }));
    fireEvent.change(screen.getByLabelText('Daily cap (USD)'), { target: { value: '5' } });
    fireEvent.click(screen.getByText('Save cap'));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/ai/settings', { method: 'PATCH', body: { dailyCapUsd: 5 } }));
  });
  it('refuses a bad cap without a request', async () => {
    routes({ '/ai/settings': view });
    wrap(<AiSettings />);
    await screen.findByText('Spent today: $0.50');
    fireEvent.change(screen.getByLabelText('Daily cap (USD)'), { target: { value: '-1' } });
    fireEvent.click(screen.getByText('Save cap'));
    expect(await screen.findByText('Enter an amount from 0 to 1000.')).toBeTruthy();
    expect(request.mock.calls.some((c) => c[1]?.method === 'PATCH')).toBe(false);
  });
});
