'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { ApiError, api } from '@/lib/api';
import { aiVisible, useAiRun, useAiStatus } from '@/lib/ai/ai';
import { useFeatures } from '@/lib/auth/features';
import { invalidateSalesDesk } from '@/lib/work/sales-desk';

// T-311 (ADR 0063, spec Part 8 item 1): "Write client update" for Sales. The draft is shown as "AI draft" with its
// sources. Nothing is sent: Sales copies the text and sends it themselves, then presses Mark client updated.

export const CLIENT_UPDATE_FEATURE = 'clientUpdate';
export const PAUSED_TEXT = 'AI is paused for today';
const FAILED_TEXT = 'AI could not write this. Try again.';

export type ClientUpdateView = {
  text: string;
  sources: { kind: string; id: string; label: string }[];
  flagged: { dates: number; prices: number };
  safeLine: boolean;
};

const errorLine = (e: unknown) => (e instanceof ApiError && e.status !== 429 && e.status < 500 && e.message ? e.message : FAILED_TEXT);

export function ClientUpdatePanel({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  // T-337: part of both features: the AI draft (FEATURE_AI) and Mark client updated (FEATURE_CLIENT_UPDATES).
  const { clientUpdates } = useFeatures();
  const status = useAiStatus(clientUpdates);
  const ai = useAiRun<ClientUpdateView>(CLIENT_UPDATE_FEATURE, projectId);
  const [copied, setCopied] = useState(false);
  const [marked, setMarked] = useState<'idle' | 'busy' | 'done' | string>('idle');
  if (!clientUpdates || !aiVisible(status.data)) return null;

  const paused = status.data?.reason === 'CAPPED';
  const r = ai.result;
  const capped = paused || r?.status === 'CAPPED';
  const ok = r?.status === 'OK' && typeof r.text === 'string';
  const failed = r?.status === 'FAILED' || r?.status === 'REFUSED' || !!ai.startError || !!ai.resultError;

  const write = () => {
    setCopied(false);
    setMarked('idle');
    ai.run();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(r?.text ?? '');
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const markUpdated = async () => {
    setMarked('busy');
    try {
      await api.request(`/work/projects/${projectId}/client-updated`, { method: 'POST' });
      invalidateSalesDesk(qc);
      setMarked('done');
    } catch (e) {
      setMarked(e instanceof ApiError && e.message && e.status < 500 ? e.message : "Couldn't save. Try again.");
    }
  };

  return (
    <section aria-label="Client update" className={(capped && !ok) || ai.waiting || ok ? 'w-full basis-full' : 'min-w-0 max-w-full'}>
      {capped && !ok ? (
        <p role="status" className="text-[13px] text-ink-2">
          {PAUSED_TEXT}
        </p>
      ) : ai.waiting ? (
        <p role="status" className="text-[13px] text-ink-2">
          Writing…
        </p>
      ) : ok ? (
        <div className="rounded-xl bg-paper shadow-card p-3" data-ai-draft>
          <p className="mb-1 text-[12px] font-medium text-ink-2">{r.label || 'AI draft'}</p>
          <p className="text-[14px] break-words whitespace-pre-wrap text-ink">{r.text}</p>
          {(r.flagged?.dates || r.flagged?.prices) ? (
            <p className="mt-1 text-[12px] text-ink-2">Some dates or prices were removed because the work log does not show them. Check before you send.</p>
          ) : null}
          {r.sources && r.sources.length > 0 && (
            <div className="mt-2">
              <p className="text-[12px] text-ink-2">Sources</p>
              <ul className="flex flex-wrap gap-1.5">
                {r.sources.map((s) => (
                  <li key={`${s.kind}:${s.id}`} className="rounded-full bg-subtle px-2 py-0.5 text-[12px] text-ink">
                    {s.label}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={r.safeLine} onClick={() => ai.run({ shorterOf: r.id })}>
              Shorter
            </Button>
            <Button type="button" size="sm" disabled={marked === 'busy' || marked === 'done'} onClick={() => void markUpdated()}>
              Mark client updated
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={write}>
              Write again
            </Button>
          </div>
          {marked === 'done' && (
            <p role="status" className="mt-2 text-[13px] text-ink-2">
              Marked as client updated.
            </p>
          )}
          {marked !== 'idle' && marked !== 'busy' && marked !== 'done' && (
            <p role="alert" className="mt-2 text-[13px] text-chip-danger-ink">
              {marked}
            </p>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={write}>
            Write client update
          </Button>
          {failed && (
            <p role="alert" className="text-[13px] text-chip-danger-ink">
              {ai.startError ? errorLine(ai.startError) : (r?.message ?? FAILED_TEXT)}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
