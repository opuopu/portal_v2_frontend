import { FileGone, FILE_REMOVED, type ViewerFile } from '@/lib/chat/file-viewer';
import type { DcMessage } from './types';

/** The files of one Direct Clients chat for the viewer, in the order they were sent. Files still downloading or failed are left out. */
export function dcViewerFiles(messages: DcMessage[], linkOf: (attachmentId: string) => Promise<string>): ViewerFile[] {
  return messages
    .filter((m) => !m.clientDeleted && m.kind !== 'SYSTEM')
    .flatMap((m) =>
      m.attachments
        .filter((a) => a.state === 'READY' && a.url)
        .map((a) => ({
          id: a.id,
          name: a.fileName,
          mimeType: a.mimeType,
          size: a.size,
          sender: m.author,
          sentAt: m.createdAt,
          thumbUrl: a.mimeType.startsWith('image/') ? a.url : null,
          getUrl: () => linkOf(a.id),
        })),
    );
}

type Page = { items: DcMessage[] };

/** A file's link lives a short time: when the messages are over a minute old they are read again first. */
export async function freshDcLink(attachmentId: string, pages: Page[] | undefined, updatedAt: number, refetch: () => Promise<{ data?: { pages: Page[] } }>): Promise<string> {
  let list = pages;
  if (Date.now() - updatedAt > 60_000) list = (await refetch()).data?.pages ?? list;
  const file = list?.flatMap((p) => p.items).flatMap((m) => m.attachments).find((a) => a.id === attachmentId);
  // Removed by the nightly job while the chat was open.
  if (file?.removed) throw new FileGone(FILE_REMOVED);
  if (!file?.url) throw new Error('This file is not available.');
  return file.url;
}
