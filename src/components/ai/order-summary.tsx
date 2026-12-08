'use client';

import { Button } from '@/components/ui/button';
import { aiVisible, useAiRun, useAiStatus } from '@/lib/ai/ai';
import { AiDraftBox, AiStatusLine, FAILED_TEXT, PAUSED_TEXT, WRITING_TEXT, aiErrorLine } from '@/components/ai/ai-bits';

// T-317 (ADR 0063, T-313): the order summary on an Ops desk New orders row. `aiSummary` comes with the row only for
// the Lead and the backup; undefined means this person may not see one, so nothing shows.

export const ORDER_SUMMARY_FEATURE = 'orderSummary';
export type OrderAiSummary = { resultId: string; label: string; text: string | null; writing: boolean } | null;

export function OrderSummary({ orderId, projectId, summary }: { orderId: string; projectId: string; summary: OrderAiSummary | undefined }) {
  const status = useAiStatus(summary !== undefined);
  const ai = useAiRun<Record<string, never>>(ORDER_SUMMARY_FEATURE, projectId);
  if (summary === undefined || !aiVisible(status.data)) return null;

  const r = ai.result;
  const text = r?.status === 'OK' && typeof r.text === 'string' ? r.text : (summary?.text ?? null);
  const label = r?.status === 'OK' ? r.label : summary?.label;
  const capped = status.data?.reason === 'CAPPED' || r?.status === 'CAPPED';
  const failed = r?.status === 'FAILED' || r?.status === 'REFUSED' || !!ai.startError || !!ai.resultError;

  if (ai.waiting || (!text && summary?.writing)) return <AiStatusLine>{WRITING_TEXT}</AiStatusLine>;
  if (text) {
    return (
      <AiDraftBox label={label}>
        <p className="text-[13px] break-words whitespace-pre-wrap text-ink">{text}</p>
      </AiDraftBox>
    );
  }
  if (capped) return <AiStatusLine>{PAUSED_TEXT}</AiStatusLine>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="outline" size="sm" aria-label={`Write summary ${orderId}`} onClick={() => ai.run({ orderId })}>
        Write summary
      </Button>
      {failed && <AiStatusLine alert>{ai.startError ? aiErrorLine(ai.startError) : (r?.message ?? FAILED_TEXT)}</AiStatusLine>}
    </div>
  );
}
