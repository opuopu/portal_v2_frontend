import { afterEach, describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES, onRefusedFiles, prepareFiles, type Refused } from '../src/lib/files/prepare';

// ADR 0113: one helper for every picker. jsdom has no createImageBitmap, so pictures are kept as they are.

const make = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type });

const listen = () => {
  const seen: Refused[] = [];
  const off = onRefusedFiles((r) => seen.push(...r));
  return { seen, off };
};

let stop: (() => void) | null = null;
afterEach(() => stop?.());

describe('prepareFiles', () => {
  it('refuses a PDF over 3 MB and announces it', async () => {
    const { seen, off } = listen();
    stop = off;
    const kept = await prepareFiles([make('big.pdf', 'application/pdf', MAX_UPLOAD_BYTES + 1)]);
    expect(kept).toHaveLength(0);
    expect(seen).toEqual([{ name: 'big.pdf', size: MAX_UPLOAD_BYTES + 1, reason: 'too-large' }]);
  });

  it('refuses a .docx as the wrong type', async () => {
    const { seen, off } = listen();
    stop = off;
    const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const kept = await prepareFiles([make('notes.docx', docx, 100)]);
    expect(kept).toHaveLength(0);
    expect(seen).toEqual([expect.objectContaining({ name: 'notes.docx', reason: 'wrong-type' })]);
  });

  it('keeps a small PNG and announces nothing', async () => {
    const { seen, off } = listen();
    stop = off;
    const png = make('shot.png', 'image/png', 1000);
    const kept = await prepareFiles([png]);
    expect(kept).toEqual([png]);
    expect(seen).toHaveLength(0);
  });
});
