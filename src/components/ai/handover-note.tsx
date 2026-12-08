'use client';

import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { aiVisible, useAiResult, useAiStatus, type AiRunStart } from '@/lib/ai/ai';
import { AiDraftBox, AiStatusLine, PAUSED_TEXT, WRITING_TEXT } from '@/components/ai/ai-bits';

// T-317 (ADR 0063, T-312): the handover note after Start shift or Take over. The server sends `handoverNote` with the
// reply (null when AI is off or capped). While it is written, and if it fails, the plain count stays on screen.

export type HandoverNoteRef = AiRunStart | null | undefined;

export function HandoverNote({ note, fallback }: { note: AiRunStart; fallback: string }) {
  const status = useAiStatus();
  const result = useAiResult(note.resultId);
  if (!aiVisible(status.data) && !result.data) return <p className="text-sm text-ink-2">{fallback}</p>;
  const r = result.data;
  if (r?.status === 'OK' && typeof r.text === 'string') {
    return (
      <AiDraftBox label={r.label}>
        <p className="text-[14px] break-words whitespace-pre-wrap text-ink">{r.text}</p>
      </AiDraftBox>
    );
  }
  if (r?.status === 'CAPPED') {
    return (
      <div className="space-y-1">
        <AiStatusLine>{PAUSED_TEXT}</AiStatusLine>
        <p className="text-sm text-ink-2">{fallback}</p>
      </div>
    );
  }
  if (r && r.status !== 'PENDING') return <p className="text-sm text-ink-2">{fallback}</p>;
  return (
    <div className="space-y-1">
      <AiStatusLine>{WRITING_TEXT}</AiStatusLine>
      <p className="text-sm text-ink-2">{fallback}</p>
    </div>
  );
}

export function HandoverNoteDialog({ note, fallback, onClose }: { note: AiRunStart; fallback: string; onClose: () => void }) {
  return (
    <Dialog title="Handover note" onClose={onClose}>
      <HandoverNote note={note} fallback={fallback} />
      <div className="mt-5 flex justify-end">
        <Button type="button" onClick={onClose}>
          Continue
        </Button>
      </div>
    </Dialog>
  );
}
