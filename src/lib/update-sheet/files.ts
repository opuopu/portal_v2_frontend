import { api } from '@/lib/api';

type UploadTicket = { url: string; key: string; method: string; headers: Record<string, string> };

/** Uploads straight to S3 with a presigned URL and returns the key to store on the entry. */
export async function uploadAttachment(
  file: File,
  purpose: 'UPDATE_SHEET_ATTACHMENT' | 'COMPLAINT_DOC' | 'WORK_ATTACHMENT' | 'ISSUE_ATTACHMENT' | 'SENT_PROOF' | 'BDT_UPDATE_FILE' = 'UPDATE_SHEET_ATTACHMENT',
): Promise<string> {
  const ticket = await api.request<UploadTicket>('/files/upload-url', {
    method: 'POST',
    body: {
      purpose,
      fileName: file.name,
      contentType: file.type || 'application/octet-stream',
      size: file.size,
    },
  });
  const res = await fetch(ticket.url, { method: ticket.method || 'PUT', headers: ticket.headers, body: file });
  if (!res.ok) throw new Error('The upload did not finish. Try the file again.');
  return ticket.key;
}

export async function openAttachment(key: string): Promise<void> {
  const { url } = await api.request<{ url: string }>(`/files/download-url?key=${encodeURIComponent(key)}`);
  window.open(url, '_blank', 'noopener');
}

export const attachmentName = (key: string) =>
  key
    .split('/')
    .pop()
    ?.replace(/^[0-9a-f-]{36}-/, '') ?? key;
