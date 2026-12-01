import { api } from '@/lib/api';

/** Profile and group photos (T-142): JPEG, PNG or WebP, at most 2 MB, cropped square here before upload. */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
const SIDE = 640;

type Ticket = { url: string; key: string; method: string; headers: Record<string, string> };

/** Why a picked file cannot be a photo, or null when it can. */
export const photoRefusal = (file: { type: string; size: number }): string | null => {
  if (!PHOTO_TYPES.includes(file.type)) return 'Choose a JPEG, PNG or WebP image.';
  if (file.size === 0) return 'This file is empty.';
  return null;
};

const loadImage = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This image could not be read.'));
    };
    img.src = url;
  });

/** The centre square of the image, at most 640 px a side, as a JPEG. */
export async function cropSquare(file: File): Promise<Blob> {
  const img = await loadImage(file);
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  const out = Math.min(SIDE, side);
  const canvas = document.createElement('canvas');
  canvas.width = out;
  canvas.height = out;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This image could not be read.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out, out);
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('This image could not be read.');
  return blob;
}

/** Crops the picked image, uploads it as an AVATAR file and resolves with its key. */
export async function uploadPhoto(file: File): Promise<string> {
  const refusal = photoRefusal(file);
  if (refusal) throw new Error(refusal);
  const blob = await cropSquare(file);
  if (blob.size > PHOTO_MAX_BYTES) throw new Error('Photos can be 2 MB at most.');
  const ticket = await api.request<Ticket>('/files/upload-url', {
    method: 'POST',
    body: { purpose: 'AVATAR', fileName: 'photo.jpg', contentType: 'image/jpeg', size: blob.size },
  });
  const res = await fetch(ticket.url, { method: ticket.method || 'PUT', headers: ticket.headers, body: blob });
  if (!res.ok) throw new Error('The upload did not finish. Try again.');
  return ticket.key;
}
