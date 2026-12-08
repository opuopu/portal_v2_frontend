'use client';

import { ApiError } from '@/lib/api';

// T-317: small parts every AI screen shares. One wording for waiting, paused and failed.

export const PAUSED_TEXT = 'AI is paused for today';
export const WRITING_TEXT = 'Writing…';
export const FAILED_TEXT = 'AI could not write this. Try again.';

export const aiErrorLine = (e: unknown): string => (e instanceof ApiError && e.status !== 429 && e.status < 500 && e.message ? e.message : FAILED_TEXT);

export function AiStatusLine({ children, alert = false }: { children: React.ReactNode; alert?: boolean }) {
  return (
    <p role={alert ? 'alert' : 'status'} className={alert ? 'text-[13px] text-chip-danger-ink' : 'text-[13px] text-ink-2'}>
      {children}
    </p>
  );
}

/** The frame of any AI output, with its "AI draft" label. */
export function AiDraftBox({ label, children, className = '' }: { label?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-paper p-3 ${className}`} data-ai-draft>
      <p className="mb-1 text-[12px] font-medium text-ink-2">{label || 'AI draft'}</p>
      {children}
    </div>
  );
}
