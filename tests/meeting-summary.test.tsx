import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The past meeting row in the order panel and the Meeting summary popup.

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

import { ApiError } from '../src/lib/api';
import { MeetingSummaryPopup, PastMeeting, SUMMARY_POLL_MS, type MeetingSummary } from '../src/components/ai/meeting-summary';
import { safeDeepLink } from '../src/lib/notifications/deep-link';
import type { MeetingRow } from '../src/lib/work/v2';

const LINK = 'https://zoom.us/rec/share/abc';
const row = (over: Partial<MeetingRow> = {}): MeetingRow => ({
  id: 'm1',
  scheduledAt: '2026-12-28T15:00:00.000Z',
  note: null,
  scheduledBy: { id: 'u1', fullName: 'Arif Sisir' },
  project: null,
  canChange: false,
  recordingLink: LINK,
  canSetRecordingLink: true,
  ...over,
});
const result = (over: Partial<NonNullable<MeetingSummary['summary']>> = {}) => ({
  resultId: 'r1',
  createdAt: '2026-12-29T00:00:00.000Z',
  text: 'David approved the homepage design.',
  redFlags: [],
  notFlagged: [],
  ...over,
});
const flag = { type: 'OUTSIDE_CONTACT', time: '32:14', speaker: 'Arif (Sales)', quote: 'Message me on WhatsApp.', why: 'Contact outside the platform.' };
const view = (over: Partial<MeetingSummary> = {}): MeetingSummary => ({
  meetingId: 'm1',
  status: 'OK',
  reason: null,
  retrying: false,
  canSummarise: true,
  recordingLink: LINK,
  recordingLinkBy: { id: 'u1', fullName: 'Arif Mahmud Sisir' },
  meeting: { scheduledAt: '2026-12-28T15:00:00.000Z', durationMin: 52, client: 'beloose561' },
  summary: result(),
  ...over,
});

let current: MeetingSummary;
let old: { recording: unknown; result: unknown };
let put: () => unknown;
beforeEach(() => {
  request.mockReset();
  current = view();
  old = { recording: null, result: null };
  put = () => ({});
  request.mockImplementation(async (path: string, opts?: { method?: string }) => {
    if (path === '/work/meetings/m1/summary' && opts?.method === 'POST') {
      current = { ...current, status: 'PENDING', reason: null };
      return {};
    }
    if (path === '/work/meetings/m1/summary') return current;
    if (path === '/work/meetings/m1/recording-link') return put();
    if (path === '/work/meetings/m1/recording')
      return { meetingId: 'm1', recordingLink: null, canSetRecordingLink: true, writing: false, lastStatus: null, assignee: null, tasks: [], ...old };
    if (path === '/ai/status') return { available: false, reason: 'OFF', message: '' };
    return {};
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const posts = () => request.mock.calls.filter((c) => (c[1] as { method?: string } | undefined)?.method === 'POST');
const reads = () => request.mock.calls.filter((c) => c[0] === '/work/meetings/m1/summary' && !c[1]).length;

describe('past meeting row', () => {
  it('no link: adds one, saves it and queues the summary', async () => {
    current = view({ status: 'NONE', summary: null });
    wrap(<PastMeeting meeting={row({ recordingLink: null })} onSummary={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Recording link' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save and summarise' }));
    expect(screen.getByRole('alert').textContent).toContain('https://');
    expect(request.mock.calls.some((c) => c[1])).toBe(false);
    fireEvent.change(screen.getByLabelText('Zoom recording link'), { target: { value: ` ${LINK} ` } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and summarise' }));
    expect(await screen.findByText('Summarising · about 3 min')).toBeTruthy();
    expect(request).toHaveBeenCalledWith('/work/meetings/m1/recording-link', { method: 'PUT', body: { link: LINK } });
    expect(posts()).toHaveLength(1);
  });

  it("shows the server's error and keeps the form; Cancel closes it", async () => {
    put = () => {
      throw new ApiError(403, 'Only Sales can add the link.');
    };
    wrap(<PastMeeting meeting={row({ recordingLink: null })} onSummary={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Recording link' }));
    fireEvent.change(screen.getByLabelText('Zoom recording link'), { target: { value: LINK } });
    fireEvent.click(screen.getByRole('button', { name: 'Save and summarise' }));
    expect(await screen.findByText('Only Sales can add the link.')).toBeTruthy();
    expect(posts()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Zoom recording link')).toBeNull();
  });

  it('failed: shows the reason, Retry posts', async () => {
    current = view({ status: 'FAILED', reason: 'NO_TRANSCRIPT', summary: null });
    wrap(<PastMeeting meeting={row()} onSummary={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('turn on Audio transcript');
    expect(screen.getByRole('button', { name: 'Change link' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Summarising · about 3 min')).toBeTruthy();
    expect(posts()).toHaveLength(1);
  });

  it('AI busy and retrying: no Retry button', async () => {
    current = view({ status: 'PENDING', reason: 'AI_BUSY', retrying: true, summary: null });
    wrap(<PastMeeting meeting={row()} onSummary={vi.fn()} />);
    expect((await screen.findByRole('alert')).textContent).toContain('AI is busy');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('done: Summary opens, and the red flags are counted', async () => {
    current = view({ summary: result({ redFlags: [flag] }) });
    const onSummary = vi.fn();
    wrap(<PastMeeting meeting={row()} onSummary={onSummary} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Summary' }));
    expect(onSummary).toHaveBeenCalledWith('m1');
    expect(screen.getByText('1 red flag')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Recording' }).getAttribute('href')).toBe(LINK);
  });

  it('polls while it is being written and stops once it is ready', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    current = view({ status: 'PENDING', summary: null });
    wrap(<PastMeeting meeting={row()} onSummary={vi.fn()} />);
    await screen.findByText('Summarising · about 3 min');
    current = view();
    await vi.advanceTimersByTimeAsync(SUMMARY_POLL_MS + 100);
    await screen.findByRole('button', { name: 'Summary' });
    const n = reads();
    await vi.advanceTimersByTimeAsync(SUMMARY_POLL_MS * 3);
    expect(reads()).toBe(n);
  });

  it('an older upload keeps its own panel', async () => {
    old = { recording: { contentType: 'audio/mpeg', size: 1, url: 'https://s3.example/k.mp3' }, result: null };
    wrap(<PastMeeting meeting={row({ recordingLink: null })} onSummary={vi.fn()} />);
    expect(await screen.findByText('Open recording')).toBeTruthy();
  });
});

describe('summary popup', () => {
  it('shows the flags, what was not flagged and who added the link', async () => {
    current = view({ summary: result({ redFlags: [flag], notFlagged: [{ time: '18:40', what: 'the client shared his Stripe login' }] }) });
    const onClose = vi.fn();
    wrap(<MeetingSummaryPopup meetingId="m1" onClose={onClose} />);
    expect(await screen.findByText('Red flag · 1 found')).toBeTruthy();
    expect(screen.getByText('Outside contact · 32:14 · Arif (Sales)')).toBeTruthy();
    expect(screen.getByText(/Not flagged: 18:40/)).toBeTruthy();
    expect(screen.getByText('Written by AI from the transcript · link added by Arif')).toBeTruthy();
    expect(screen.getByText(/52 min · beloose561/)).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('no flags: the green line; copy and summarise again work', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    wrap(<MeetingSummaryPopup meetingId="m1" onClose={vi.fn()} />);
    expect(await screen.findByText('No red flags in this meeting')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy summary' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('David approved the homepage design.'));
    fireEvent.click(screen.getByRole('button', { name: 'Summarise again' }));
    expect(await screen.findByText('Summarising · about 3 min')).toBeTruthy();
    expect(posts()).toHaveLength(1);
  });

  it('without the right to summarise there is no Summarise again', async () => {
    current = view({ canSummarise: false });
    wrap(<MeetingSummaryPopup meetingId="m1" onClose={vi.fn()} />);
    await screen.findByText('No red flags in this meeting');
    expect(screen.queryByRole('button', { name: 'Summarise again' })).toBeNull();
  });
});

it('the notification link is allowed', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const url = `/my-work?project=${id}&meetingSummary=${id}`;
  expect(safeDeepLink(url)).toBe(url);
});
