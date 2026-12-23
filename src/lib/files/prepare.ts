/**
 * ADR 0113: every upload is an image or a PDF of 3 MB at most. Pictures are made smaller in the browser before they
 * upload, but never below a size where their text is hard to read. Files that still do not fit, and other file types,
 * get one popup that says to share a Google Drive link instead.
 */

export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024;
export const MAX_UPLOAD_TEXT = '3 MB';
/** What every file picker accepts. */
export const UPLOAD_ACCEPT = 'image/*,application/pdf';

/** The types the server stores. Other pictures are turned into one of these first. */
const STORED_IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

/** Widths tried in order, with the quality for each. Never narrower than 1600 px or below 70 %, so text stays readable. */
const STEPS: { width: number; quality: number }[] = [
  { width: 2000, quality: 0.8 },
  { width: 2000, quality: 0.7 },
  { width: 1600, quality: 0.7 },
];
/** iPhone Safari draws a canvas of at most about 16.7 million pixels. */
const MAX_PIXELS = 16_000_000;

const isPdf = (f: File) => f.type === 'application/pdf' || (!f.type && /\.pdf$/i.test(f.name));
const isPicture = (f: File) => f.type.startsWith('image/') && f.type !== 'image/svg+xml';

const encode = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

const renamed = (name: string, ext: string) => `${name.replace(/\.[^.]+$/, '') || 'image'}.${ext}`;

/**
 * Makes a picture smaller: at most 2000 px wide (the height follows, so a long page screenshot keeps its text), WebP
 * at 80 %, or JPEG where the browser cannot write WebP. Returns the original when it cannot be read or is already smaller.
 * GIFs are left alone so they keep moving.
 */
export async function shrinkImage(file: File): Promise<File> {
  if (!isPicture(file) || file.type === 'image/gif' || typeof createImageBitmap !== 'function') return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file;
  }
  try {
    const keepOriginal = STORED_IMAGES.includes(file.type) && file.size <= MAX_UPLOAD_BYTES;
    let best: File | null = null;
    for (const step of STEPS) {
      const scale = Math.min(1, step.width / bitmap.width, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      // A see-through PNG would turn black as a JPEG.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let blob = await encode(canvas, 'image/webp', step.quality);
      if (!blob || blob.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', step.quality);
      if (!blob) break;
      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      best = new File([blob], renamed(file.name, ext), { type: blob.type, lastModified: file.lastModified });
      if (best.size <= MAX_UPLOAD_BYTES) break;
    }
    if (!best) return file;
    return keepOriginal && file.size <= best.size ? file : best;
  } finally {
    bitmap.close();
  }
}

export type Refused = { name: string; size: number; reason: 'too-large' | 'wrong-type' };

type Listener = (refused: Refused[]) => void;
const listeners = new Set<Listener>();

/** The popup in the portal layout listens here. */
export const onRefusedFiles = (fn: Listener): (() => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const announceRefused = (refused: Refused[]) => {
  if (refused.length > 0) listeners.forEach((l) => l(refused));
};

/**
 * Every picker calls this with the files the person chose: pictures are made smaller, PDFs and pictures that fit are
 * kept, and the rest opens the popup. Returns the files to upload, in the same order.
 */
export async function prepareFiles(files: Iterable<File>): Promise<File[]> {
  const kept: File[] = [];
  const refused: Refused[] = [];
  for (const f of files) {
    if (!isPdf(f) && !isPicture(f)) {
      refused.push({ name: f.name, size: f.size, reason: 'wrong-type' });
      continue;
    }
    const ready = isPicture(f) ? await shrinkImage(f) : f;
    if (isPicture(ready) && !STORED_IMAGES.includes(ready.type)) {
      // A picture the browser cannot open (HEIC on Chrome, for example).
      refused.push({ name: f.name, size: f.size, reason: 'wrong-type' });
    } else if (ready.size > MAX_UPLOAD_BYTES) {
      refused.push({ name: f.name, size: ready.size, reason: 'too-large' });
    } else {
      kept.push(ready);
    }
  }
  announceRefused(refused);
  return kept;
}

export const sizeText = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
