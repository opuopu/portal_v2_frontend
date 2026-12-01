import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Composer } from '../src/components/chat/composer';
import { EmojiPicker } from '../src/components/chat/emoji-picker';
import { findEmoji } from '../src/lib/chat/emoji';

afterEach(cleanup);

describe('emoji search', () => {
  it('finds by a word at the start of the keywords and by group', () => {
    expect(findEmoji('thumb', null).map((x) => x.e)).toContain('👍');
    expect(findEmoji('', 'Hearts').every((x) => x.c === 'Hearts')).toBe(true);
    expect(findEmoji('zzzz', null)).toHaveLength(0);
  });
});

describe('emoji picker', () => {
  it('shows groups, switches between them and searches', () => {
    const pick = vi.fn();
    render(<EmojiPicker onPick={pick} />);
    expect(screen.getByRole('button', { name: '😀' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hearts' }));
    expect(screen.queryByRole('button', { name: '😀' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '❤️' }));
    expect(pick).toHaveBeenCalledWith('❤️');
    fireEvent.change(screen.getByLabelText('Search emoji'), { target: { value: 'coffee' } });
    expect(screen.getByRole('button', { name: '☕' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '❤️' })).toBeNull();
  });

  it('says so when nothing matches, and moves with the arrow keys', () => {
    render(<EmojiPicker onPick={vi.fn()} />);
    const first = screen.getByRole('button', { name: '😀' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '😃' }));
    fireEvent.change(screen.getByLabelText('Search emoji'), { target: { value: 'qqqq' } });
    expect(screen.getByText('No emoji found')).toBeTruthy();
  });

  it('puts the chosen emoji into the message box', () => {
    render(<Composer conversationId="c1" onSend={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Emoji' }));
    fireEvent.click(screen.getByRole('button', { name: '😀' }));
    expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toContain('😀');
  });
});

describe('thumbnails for images waiting to be sent', () => {
  const create = vi.fn(() => 'blob:one');
  const revoke = vi.fn();
  beforeEach(() => {
    create.mockClear();
    revoke.mockClear();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
  });

  const uploads = (files: File[]) =>
    ({
      items: files.map((file, i) => ({ localId: String(i), file, status: 'done', progress: 100 })),
      refusals: [],
      ready: [],
      busy: false,
      failed: false,
      add: vi.fn(),
      cancel: vi.fn(),
      retry: vi.fn(),
      clear: vi.fn(),
    }) as never;

  it('shows a picture for an image, none for a document, and releases it when removed', () => {
    const img = new File(['x'], 'shot.png', { type: 'image/png' });
    const doc = new File(['x'], 'sheet.xlsx', { type: 'application/vnd.ms-excel' });
    const { container, rerender } = render(<Composer conversationId="c1" uploads={uploads([img, doc])} onSend={vi.fn()} />);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(create).toHaveBeenCalledTimes(1);
    rerender(<Composer conversationId="c1" uploads={uploads([])} onSend={vi.fn()} />);
    expect(revoke).toHaveBeenCalledWith('blob:one');
  });

  it('releases the picture when the composer goes away', () => {
    const img = new File(['x'], 'shot.png', { type: 'image/png' });
    const { unmount } = render(<Composer conversationId="c1" uploads={uploads([img])} onSend={vi.fn()} />);
    unmount();
    expect(revoke).toHaveBeenCalledWith('blob:one');
  });
});
