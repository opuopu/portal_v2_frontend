import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// T-355 (ADR 0092): a meeting's recording is a link. Everyone who sees the meeting opens it; Sales adds or changes it.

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
import { MeetingRecordingPanel, RECORDING_LINK_ERROR, recordingLinkError } from '../src/components/ai/meeting-recording';

const off = { available: false, reason: 'OFF', message: 'AI is switched off.' };
const view = (over = {}) => ({ meetingId: 'm1', recordingLink: null, canSetRecordingLink: false, recording: null, writing: false, lastStatus: null, result: null, assignee: null, tasks: [], ...over });
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

let current: ReturnType<typeof view>;
let putReply: (body: { link: string }) => unknown;
beforeEach(() => {
  request.mockReset();
  current = view();
  putReply = () => ({ ok: true });
  request.mockImplementation(async (path: string, opts?: { method?: string; body?: { link: string } }) => {
    if (path === '/auth/me/access') return { systemRole: 'USER', menu: [], toolPermissions: [], features: { clientUpdates: true, ai: true } };
    if (path === '/ai/status') return off;
    if (path === '/work/meetings/m1/recording') return current;
    if (opts?.method === 'PUT' && path === '/work/meetings/m1/recording-link') return putReply(opts.body!);
    throw new Error(`unrouted ${path}`);
  });
});
afterEach(cleanup);

const putCalls = () => request.mock.calls.filter((c) => (c[1] as { method?: string } | undefined)?.method === 'PUT');

describe('recording link', () => {
  it('opens the link in a new tab for anyone who sees the meeting, with no edit control', async () => {
    current = view({ recordingLink: 'https://zoom.example/rec/1' });
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    const a = (await screen.findByText('Open recording')).closest('a')!;
    expect(a.getAttribute('href')).toBe('https://zoom.example/rec/1');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(screen.queryByText('Change link')).toBeNull();
    expect(screen.queryByText('Add recording link')).toBeNull();
  });

  it('an older upload still opens', async () => {
    current = view({ recording: { contentType: 'audio/mpeg', size: 10, url: 'https://s3.example/get/k.mp3' } });
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    expect((await screen.findByText('Open recording')).closest('a')!.getAttribute('href')).toBe('https://s3.example/get/k.mp3');
  });

  it('says no recording yet when there is nothing and the person cannot add one', async () => {
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    expect(await screen.findByText('No recording yet')).toBeTruthy();
    expect(screen.queryByText('Open recording')).toBeNull();
  });

  it('Sales adds a link: inline input, Save sends PUT', async () => {
    current = view({ canSetRecordingLink: true });
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    fireEvent.click(await screen.findByText('Add recording link'));
    fireEvent.change(screen.getByLabelText('Recording link'), { target: { value: ' https://drive.example/rec ' } });
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(request).toHaveBeenCalledWith('/work/meetings/m1/recording-link', { method: 'PUT', body: { link: 'https://drive.example/rec' } }));
    await waitFor(() => expect(screen.queryByLabelText('Recording link')).toBeNull());
  });

  it('a bad link is refused inline before any request; Cancel closes the input', async () => {
    current = view({ canSetRecordingLink: true, recordingLink: 'https://zoom.example/rec/1' });
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    fireEvent.click(await screen.findByText('Change link'));
    const input = screen.getByLabelText('Recording link') as HTMLInputElement;
    expect(input.value).toBe('https://zoom.example/rec/1');
    fireEvent.change(input, { target: { value: 'http://zoom.example/x' } });
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByText(RECORDING_LINK_ERROR)).toBeTruthy();
    expect(putCalls()).toHaveLength(0);
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.queryByLabelText('Recording link')).toBeNull();
    expect(screen.getByText('Change link')).toBeTruthy();
  });

  it('an empty link clears it; a server refusal shows inline', async () => {
    current = view({ canSetRecordingLink: true, recordingLink: 'https://zoom.example/rec/1' });
    putReply = () => {
      throw new ApiError(403, 'Only the Sales team can add the recording link');
    };
    wrap(<MeetingRecordingPanel meetingId="m1" />);
    fireEvent.click(await screen.findByText('Change link'));
    fireEvent.change(screen.getByLabelText('Recording link'), { target: { value: '' } });
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByText('Only the Sales team can add the recording link')).toBeTruthy();
    expect(putCalls()[0][1]).toEqual({ method: 'PUT', body: { link: '' } });
  });

  it('uses the list row values before the view loads', async () => {
    request.mockImplementation(() => new Promise(() => undefined));
    wrap(<MeetingRecordingPanel meetingId="m1" recordingLink="https://zoom.example/row" canSetRecordingLink />);
    expect((await screen.findByText('Open recording')).closest('a')!.getAttribute('href')).toBe('https://zoom.example/row');
    expect(screen.getByText('Change link')).toBeTruthy();
  });

  it('the link rule matches the server', () => {
    expect(recordingLinkError('')).toBeNull();
    expect(recordingLinkError('https://drive.example/x')).toBeNull();
    for (const bad of ['http://a.example', 'drive.example/x', 'https://nodot', 'javascript:alert(1)', `https://a.example/${'x'.repeat(490)}`]) {
      expect(recordingLinkError(bad)).toBe(RECORDING_LINK_ERROR);
    }
  });
});
