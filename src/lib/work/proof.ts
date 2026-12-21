import { uploadAttachment } from '@/lib/update-sheet/files';

// ADR 0103: proof that something reached the client. Sales adds a screenshot (or a PDF) when it marks a message or
// delivery as sent (SENT_PROOF). The file goes straight to S3 first.

export type ProofFile = { key: string; name: string; contentType: string; size: number; /** ADR 0104: the file itself was deleted after its days. */ removed?: boolean };

const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'];
export const PROOF_ACCEPT = TYPES.join(',');
export const PROOF_MAX_BYTES = 3 * 1024 * 1024;

export const acceptsProof = (f: File): boolean => TYPES.includes(f.type) && f.size > 0 && f.size <= PROOF_MAX_BYTES;

export const uploadProof = async (file: File, purpose: 'SENT_PROOF'): Promise<ProofFile> => ({
  key: await uploadAttachment(file, purpose),
  name: file.name,
  contentType: file.type,
  size: file.size,
});
