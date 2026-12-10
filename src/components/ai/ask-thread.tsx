'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { aiVisible, useAiRun, useAiStatus } from '@/lib/ai/ai';
import { AiDraftBox, AiStatusLine, FAILED_TEXT, PAUSED_TEXT, WRITING_TEXT, aiErrorLine } from '@/components/ai/ai-bits';
import type { ProjectView } from '@/lib/work/v2';

// T-317 (ADR 0063, T-314): "Ask about this thread". The answer ends with "Sources: <item ids>"; each id is shown as a
// quoted message that links to the item. Not shown to a Viewer (the server also refuses).

export const ASK_FEATURE = 'askThread';
export const ASK_MAX = 500;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Splits the stored answer into its text and the item ids it quotes. */
export function parseAnswer(text: string): { answer: string; ids: string[] } {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.trim().toLowerCase().startsWith('sources:'));
  const answer = (at >= 0 ? lines.slice(0, at) : lines).join('\n').trim();
  const ids = at >= 0 ? [...new Set((lines.slice(at).join(' ').match(UUID) ?? []).map((s) => s.toLowerCase()))] : [];
  return { answer, ids };
}

const cut = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n)}…` : s);

export function AskThreadPanel({ projectId, viewer = false, projectKey }: { projectId: string; viewer?: boolean; projectKey: readonly unknown[] }) {
  const qc = useQueryClient();
  const status = useAiStatus(!viewer);
  const ai = useAiRun(ASK_FEATURE, projectId);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  if (viewer || !aiVisible(status.data)) return null;

  const paused = status.data?.reason === 'CAPPED';
  const r = ai.result;
  const capped = paused || r?.status === 'CAPPED';
  const ok = r?.status === 'OK' && typeof r.text === 'string';
  const failed = r?.status === 'FAILED' || r?.status === 'REFUSED' || !!ai.startError || !!ai.resultError;
  const parsed = ok ? parseAnswer(r.text as string) : null;
  const items = qc.getQueryData<ProjectView>(projectKey as never)?.items ?? [];

  return (
    <section aria-label="Ask about this thread" className={open || ai.waiting || ok || failed || capped ? 'w-full basis-full' : 'min-w-0 max-w-full'}>
      {capped && !ok ? (
        <AiStatusLine>{PAUSED_TEXT}</AiStatusLine>
      ) : !open ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          Ask about this thread
        </Button>
      ) : (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (question.trim() && !ai.waiting) ai.run({ question: question.trim() });
          }}
        >
          <input
            aria-label="Your question"
            value={question}
            maxLength={ASK_MAX}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question about this project"
            className="h-8 min-w-0 flex-1 rounded-lg bg-paper shadow-card px-3 text-[13px] text-ink"
          />
          <Button type="submit" size="sm" disabled={!question.trim() || ai.waiting}>
            Ask
          </Button>
        </form>
      )}
      {ai.waiting && <AiStatusLine>{WRITING_TEXT}</AiStatusLine>}
      {!ai.waiting && failed && <AiStatusLine alert>{ai.startError ? aiErrorLine(ai.startError) : (r?.message ?? FAILED_TEXT)}</AiStatusLine>}
      {!ai.waiting && parsed && (
        <AiDraftBox label={r?.label} className="mt-2">
          <p className="text-[14px] break-words whitespace-pre-wrap text-ink">{parsed.answer}</p>
          {parsed.ids.length > 0 && (
            <div className="mt-2">
              <p className="text-[12px] text-ink-2">Quoted messages</p>
              <ul className="mt-1 space-y-1">
                {parsed.ids.map((id) => {
                  const item = items.find((i) => i.id.toLowerCase() === id);
                  return (
                    <li key={id} className="rounded-lg bg-subtle px-2 py-1 text-[13px] text-ink">
                      <Link href={`/my-work?project=${projectId}&item=${id}`} className="text-brand underline underline-offset-2">
                        {item ? `“${cut(item.body)}”` : 'Open message'}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </AiDraftBox>
      )}
    </section>
  );
}
