'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { aiVisible, useAiRun, useAiStatus } from '@/lib/ai/ai';
import { AiDraftBox, AiStatusLine, FAILED_TEXT, PAUSED_TEXT, WRITING_TEXT, aiErrorLine } from '@/components/ai/ai-bits';
import { PROOF_TYPES, PROOF_TYPE_TEXT, UPLOAD_FAILED_TEXT, checkFile, putFile, type UploadTicket } from '@/lib/ai/upload';
import { prepareFiles } from '@/lib/files/prepare';

// T-317 (ADR 0063, T-315): Sales uploads the Fiverr Delivered screenshot and sees what the AI read. The order status
// is never changed here; the KAM sheet still sets Delivered.

export const DELIVERY_PROOF_FEATURE = 'deliveryProof';
// The server sends `delivered` as yes/no/unclear and the two matches as true/false/null.
export type ProofView = { delivered: 'yes' | 'no' | 'unclear'; orderIdMatches: boolean | null; profileNameMatches: boolean | null; note: string };

export const proofWord = (v: string | boolean | null | undefined) => (v === 'yes' || v === true ? 'Yes' : v === 'no' || v === false ? 'No' : 'Unclear');
const word = proofWord;

export function DeliveryProofPanel({ projectId, orderId }: { projectId: string; orderId: string }) {
  const status = useAiStatus();
  const ai = useAiRun<{ result: ProofView }>(DELIVERY_PROOF_FEATURE, projectId);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!aiVisible(status.data)) return null;

  const paused = status.data?.reason === 'CAPPED';
  const r = ai.result;
  const proof = r?.status === 'OK' ? r.result : undefined;

  const pick = async (chosen: File | undefined) => {
    if (!chosen) return;
    setError(null);
    const [f] = await prepareFiles([chosen]);
    if (file.current) file.current.value = '';
    if (!f) return;
    const bad = checkFile(f, PROOF_TYPES, PROOF_TYPE_TEXT);
    if (bad) {
      setError(bad);
      return;
    }
    setBusy(true);
    try {
      const t = await api.request<UploadTicket>('/ai/delivery-proof/upload-url', { method: 'POST', body: { projectId, contentType: f.type, size: f.size } });
      await putFile(t, f);
      ai.run({ orderId, key: t.key });
    } catch (e) {
      setError(e instanceof Error && e.message === 'upload failed' ? UPLOAD_FAILED_TEXT : aiErrorLine(e));
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  return (
    <section aria-label="Delivery proof" className={proof || error || ai.waiting || r?.status === 'FAILED' || r?.status === 'REFUSED' || r?.status === 'CAPPED' || !!ai.startError ? 'w-full basis-full' : 'min-w-0 max-w-full'}>
      {paused && !proof ? (
        <AiStatusLine>{PAUSED_TEXT}</AiStatusLine>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <input ref={file} type="file" accept="image/*" className="sr-only" aria-label="Delivered screenshot" onChange={(e) => void pick(e.target.files?.[0])} />
          <Button type="button" variant="outline" size="sm" disabled={busy || ai.waiting} onClick={() => file.current?.click()}>
            {busy ? 'Uploading…' : 'Check delivery screenshot'}
          </Button>
        </div>
      )}
      {error && <AiStatusLine alert>{error}</AiStatusLine>}
      {ai.waiting && <AiStatusLine>{WRITING_TEXT}</AiStatusLine>}
      {!ai.waiting && !error && (r?.status === 'FAILED' || r?.status === 'REFUSED' || !!ai.startError) && (
        <AiStatusLine alert>{ai.startError ? aiErrorLine(ai.startError) : (r?.message ?? FAILED_TEXT)}</AiStatusLine>
      )}
      {!ai.waiting && r?.status === 'CAPPED' && <AiStatusLine>{PAUSED_TEXT}</AiStatusLine>}
      {!ai.waiting && proof && (
        <AiDraftBox label={r?.label} className="mt-2">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm text-ink">
            <dt className="text-ink-2">Delivered</dt>
            <dd>{word(proof.delivered)}</dd>
            <dt className="text-ink-2">Order ID matches</dt>
            <dd>{word(proof.orderIdMatches)}</dd>
            <dt className="text-ink-2">Profile name matches</dt>
            <dd>{word(proof.profileNameMatches)}</dd>
          </dl>
          {proof.note && <p className="mt-2 text-sm break-words text-ink">{proof.note}</p>}
          <p className="mt-2 text-xs text-ink-2">The order status is not changed. Your KAM sets Delivered.</p>
        </AiDraftBox>
      )}
    </section>
  );
}
