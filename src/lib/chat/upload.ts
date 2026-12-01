import { api } from '@/lib/api';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 10;

// The same types the server accepts for chat files. The server checks again; this only saves a wasted upload.
export const ALLOWED_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

export type UploadedFile = { key: string; name: string; mimeType: string; size: number };

type Ticket = { url: string; key: string; method: string; headers: Record<string, string> };

export const formatSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/** Why a file cannot be sent, said before any upload starts. Null when it is fine. */
export const refusalFor = (file: { name: string; size: number; type: string }): string | null => {
  if (file.size === 0) return `${file.name} is empty.`;
  if (file.size > MAX_FILE_BYTES) return `${file.name} is ${formatSize(file.size)}. Files can be 25 MB at most.`;
  if (!ALLOWED_TYPES.includes(file.type)) return `${file.name}: this file type is not allowed. Send images, PDF, text, CSV, Word or Excel files.`;
  return null;
};

/** PUT the file to the presigned address, reporting progress. Aborting the signal cancels the upload. */
const put = (ticket: Ticket, file: File, onProgress: (percent: number) => void, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(ticket.method || 'PUT', ticket.url);
    for (const [k, v] of Object.entries(ticket.headers ?? {})) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('The upload did not finish. Try the file again.')));
    xhr.onerror = () => reject(new Error('The upload did not finish. Check your connection and try again.'));
    xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
    signal.addEventListener('abort', () => xhr.abort(), { once: true });
    if (signal.aborted) return xhr.abort();
    xhr.send(file);
  });

/** Gets a presigned address and uploads. Resolves with what the message needs to attach the file. */
export async function uploadChatFile(file: File, onProgress: (percent: number) => void, signal: AbortSignal): Promise<UploadedFile> {
  const mimeType = file.type;
  const ticket = await api.request<Ticket>('/files/upload-url', {
    method: 'POST',
    body: { purpose: 'CHAT_ATTACHMENT', fileName: file.name, contentType: mimeType, size: file.size },
  });
  await put(ticket, file, onProgress, signal);
  return { key: ticket.key, name: file.name, mimeType, size: file.size };
}
