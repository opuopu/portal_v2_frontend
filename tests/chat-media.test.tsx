import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api', () => ({ api: { request: vi.fn() } }));

import { Attachments } from '../src/components/chat/attachment-view';
import { api } from '../src/lib/api';

const request = api.request as unknown as ReturnType<typeof vi.fn>;
const file = (id: string, name: string, mimeType: string) => ({ id, key: `K/${name}`, name, mimeType, size: 2048 });

const show = (items: ReturnType<typeof file>[]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <button type="button">before</button>
      <Attachments items={items} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  request.mockReset().mockImplementation(async (path: string) => ({ url: `https://s3.test/get?k=${encodeURIComponent(path)}` }));
});
afterEach(cleanup);

describe('image viewer', () => {
  const two = [file('1', 'a.png', 'image/png'), file('2', 'b.png', 'image/png')];

  it('opens on click, shows the picture and a download link, and closes with Escape', async () => {
    show(two);
    fireEvent.click(await screen.findByRole('button', { name: 'Open a.png' }));
    const dialog = await screen.findByRole('dialog', { name: 'Image a.png' });
    expect(dialog).toBeTruthy();
    expect((await screen.findAllByAltText('a.png')).length).toBeGreaterThan(1);
    expect((screen.getByRole('link', { name: 'Download a.png' }) as HTMLAnchorElement).href).toContain('https://s3.test/get');
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('moves between images with the buttons and the arrow keys', async () => {
    show(two);
    fireEvent.click(await screen.findByRole('button', { name: 'Open a.png' }));
    await screen.findByRole('dialog', { name: 'Image a.png' });
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(screen.getByRole('dialog', { name: 'Image b.png' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(screen.getByRole('dialog', { name: 'Image a.png' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(screen.getByRole('dialog', { name: 'Image b.png' })).toBeTruthy();
  });

  it('shows no previous or next for a single image and closes with the button', async () => {
    show([file('1', 'a.png', 'image/png')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Open a.png' }));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: 'Next image' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('video and audio', () => {
  it('plays video and audio in place', async () => {
    show([file('1', 'clip.mp4', 'video/mp4'), file('2', 'note.mp3', 'audio/mpeg')]);
    const video = (await screen.findByLabelText('clip.mp4')) as HTMLVideoElement;
    const audio = (await screen.findByLabelText('note.mp3')) as HTMLAudioElement;
    expect(video.tagName).toBe('VIDEO');
    expect(video.src).toContain('https://s3.test/get');
    expect(audio.tagName).toBe('AUDIO');
  });

  it('asks for a fresh link once when playback fails, then falls back to the file card', async () => {
    show([file('1', 'clip.mp4', 'video/mp4')]);
    const video = await screen.findByLabelText('clip.mp4');
    const calls = request.mock.calls.length;
    fireEvent.error(video);
    await waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(calls));
    fireEvent.error(await screen.findByLabelText('clip.mp4'));
    expect(await screen.findByRole('button', { name: /Download clip.mp4/ })).toBeTruthy();
  });

  it('falls back to the file card when the link cannot be had', async () => {
    request.mockRejectedValue(new Error('gone'));
    show([file('1', 'clip.mp4', 'video/mp4')]);
    expect(await screen.findByRole('button', { name: /Download clip.mp4/ })).toBeTruthy();
  });
});
