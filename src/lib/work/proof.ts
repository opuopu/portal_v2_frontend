import { uploadAttachment } from '@/lib/update-sheet/files';
import { UPLOAD_ACCEPT } from '@/lib/files/prepare';

// ADR 0103: proof that something reached the client. Sales adds a screenshot (or a PDF) when it marks a message or
// delivery as sent (SENT_PROOF). The file goes straight to S3 first.

export type ProofFile = { key: string; name: string; contentType: string; size: number; /** ADR 0104: the file itself was deleted after its days. */ removed?: boolean };

const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
export const PROOF_ACCEPT = UPLOAD_ACCEPT;

/** The type part only; size is handled by prepareFiles (ADR 0113). */
export const acceptsProof = (f: File): boolean => TYPES.includes(f.type) && f.size > 0;

export const uploadProof = async (file: File, purpose: 'SENT_PROOF' | 'BDT_UPDATE_FILE'): Promise<ProofFile> => ({
  key: await uploadAttachment(file, purpose),
  name: file.name,
  contentType: file.type,
  size: file.size,
});
