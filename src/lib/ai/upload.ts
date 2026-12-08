// T-317 (ADR 0063): checks a file before upload and sends it to a presigned PUT address.

export const PROOF_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const PROOF_MAX_BYTES = 5 * 1024 * 1024;
export const RECORDING_TYPES = ['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg', 'audio/webm'];
export const RECORDING_MAX_BYTES = 14 * 1024 * 1024;
export const PROOF_TYPE_TEXT = 'Only PNG, JPEG or WebP images are allowed.';
export const PROOF_SIZE_TEXT = 'The screenshot must be 5 MB or smaller.';
export const RECORDING_TYPE_TEXT = 'Only MP3, M4A, WAV, OGG or WebM audio is allowed.';
export const RECORDING_SIZE_TEXT = 'The recording must be 14 MB or smaller.';
export const UPLOAD_FAILED_TEXT = "Couldn't upload the file. Try again.";

export type UploadTicket = { url: string; key: string; method: string; headers: Record<string, string> };

/** The plain sentence when the file is not allowed, or null when it is fine. */
export function checkFile(file: { type: string; size: number }, types: string[], max: number, typeText: string, sizeText: string): string | null {
  if (!types.includes(file.type)) return typeText;
  if (file.size > max) return sizeText;
  return null;
}

export async function putFile(ticket: UploadTicket, file: Blob): Promise<void> {
  const res = await fetch(ticket.url, { method: ticket.method || 'PUT', headers: ticket.headers, body: file });
  if (!res.ok) throw new Error('upload failed');
}
