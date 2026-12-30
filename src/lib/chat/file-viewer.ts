/** One file a chat viewer can show. The link is asked for when needed, through the same route and checks as before. */
export type ViewerFile = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  sender: string;
  sentAt: string;
  /** A fresh short-lived link; rejects when the person may not open the file or it is gone. */
  getUrl: () => Promise<string>;
  /** A link already loaded for the small preview in the strip (pictures only). */
  thumbUrl?: string | null;
};

/** The server's words once the nightly job removed a stored file (backend File/file.kept.ts). */
export const FILE_REMOVED = 'This file is no longer kept. Old screenshots and PDFs are removed after a while.';

/** A file that is gone for good: the viewer shows its message instead of the usual error. */
export class FileGone extends Error {}

/** True for a removed file: a FileGone, or the server's 410. */
export const isGone = (e: unknown): boolean => e instanceof FileGone || (typeof e === 'object' && e !== null && (e as { status?: unknown }).status === 410);

export type ViewerKind = 'image' | 'pdf' | 'other';

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;
const IMAGE_MIME = /^image\/(png|jpe?g|webp|gif)$/i;

export function kindOf(f: Pick<ViewerFile, 'mimeType' | 'name'>): ViewerKind {
  if (IMAGE_MIME.test(f.mimeType) || (!f.mimeType.startsWith('image/') && IMAGE_EXT.test(f.name))) return 'image';
  if (f.mimeType === 'application/pdf' || /\.pdf$/i.test(f.name)) return 'pdf';
  return 'other';
}

/** "PDF", "DOCX", "ZIP" for the strip; "FILE" when the name has no extension. */
export function extLabel(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1].toUpperCase() : 'FILE';
}

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
export const ZOOM_STEP = 0.25;

export const clampZoom = (z: number): number => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
/** One 25% step in or out, snapped to the step grid and kept between 50% and 300%. */
export const stepZoom = (z: number, dir: 1 | -1): number => clampZoom((Math.round(z / ZOOM_STEP) + dir) * ZOOM_STEP);

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** "Today 1:10 PM", "Yesterday 9:02 AM" or "12 Dec 2026, 4:41 PM". */
export function sentLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (d.toDateString() === now.toDateString()) return `Today ${time}`;
  if (d.toDateString() === yesterday.toDateString()) return `Yesterday ${time}`;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${time}`;
}

/** Most browsers only take PNG on the clipboard, so other pictures are redrawn as PNG first. */
async function asPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}

/**
 * A picture copies the image itself; anything else copies its link. When the browser refuses the image,
 * the link is copied instead. Returns the toast text.
 */
export async function copyFile(kind: ViewerKind, url: string): Promise<string> {
  if (kind === 'image') {
    try {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('no image clipboard');
      const res = await fetch(url);
      if (!res.ok) throw new Error('fetch');
      const png = await asPng(await res.blob());
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      return 'Image copied';
    } catch {
      // Fall through to the link.
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'Link copied';
  } catch {
    return "Couldn't copy. Use Open in new tab instead.";
  }
}

/**
 * Saves the file under its own name. A link to another site ignores the `download` name, so the file is
 * read first and saved from memory; if that is refused, the link opens with the name as a hint.
 */
export async function downloadFile(url: string, name: string): Promise<void> {
  const a = document.createElement('a');
  a.download = name;
  a.rel = 'noopener';
  let local: string | null = null;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('fetch');
    local = URL.createObjectURL(await res.blob());
    a.href = local;
  } catch {
    a.href = url;
    a.target = '_blank';
  }
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (local) setTimeout(() => URL.revokeObjectURL(local!), 10_000);
}
