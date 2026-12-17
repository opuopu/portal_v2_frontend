'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch } from '@/components/ui/controls';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { AI_STATUS_KEY } from '@/lib/ai/ai';
import { AiStatusLine, aiErrorLine } from '@/components/ai/ai-bits';

// T-317 (ADR 0063 §3): the Super Admin's AI switch, the daily cap in USD and today's spend.

export type AiSettingsView = { enabled: boolean; dailyCapUsd: number; spentTodayUsd: number; setUp: boolean; refusedHere: boolean };
const KEY = ['ai', 'settings'] as const;
export const AI_CAP_MAX = 1000;

export function AiSettings() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => api.request<AiSettingsView>('/ai/settings'), retry: false });
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const cap = typed ?? (q.data ? String(q.data.dailyCapUsd) : '');
  const save = useMutation({
    mutationFn: (body: { enabled?: boolean; dailyCapUsd?: number }) => api.request<AiSettingsView>('/ai/settings', { method: 'PATCH', body }),
    onSuccess: (d) => {
      setError(null);
      setSaved(true);
      setTyped(null);
      qc.setQueryData(KEY, d);
      void qc.invalidateQueries({ queryKey: AI_STATUS_KEY });
    },
    onError: (e) => {
      setSaved(false);
      setError(aiErrorLine(e));
    },
  });
  if (q.isLoading) return null;
  const d = q.data;
  if (!d) return null;

  const submitCap = () => {
    const n = Number(cap);
    if (cap.trim() === '' || !Number.isFinite(n) || n < 0 || n > AI_CAP_MAX) {
      setSaved(false);
      setError(`Enter an amount from 0 to ${AI_CAP_MAX}.`);
      return;
    }
    setError(null);
    save.mutate({ dailyCapUsd: n });
  };

  return (
    <section aria-labelledby="ai-settings-heading" className="space-y-3">
      <h2 id="ai-settings-heading">AI</h2>
      <div className="space-y-4 rounded-xl bg-paper p-4 shadow-card">
      <label className="flex items-center justify-between gap-4 text-sm font-semibold text-ink">
        AI is on
        <Switch checked={d.enabled} disabled={save.isPending} onChange={(e) => save.mutate({ enabled: e.target.checked })} />
      </label>
      {!d.setUp && <p className="text-sm text-ink-2">No AI key is set up on the server yet.</p>}
      {d.refusedHere && <p className="text-sm text-ink-2">AI is not available here yet. It needs a paid key.</p>}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submitCap();
        }}
      >
        <label className="text-sm font-medium text-ink">
          <span className="block">Daily cap (USD)</span>
          <Input inputMode="decimal" value={cap} onChange={(e) => setTyped(e.target.value)} className="mt-1.5 w-32 font-normal" />
        </label>
        <Button type="submit" variant="outline" className="h-11" disabled={save.isPending}>
          Save cap
        </Button>
      </form>
      <p className="text-sm text-ink-2">Spent today: ${d.spentTodayUsd.toFixed(2)}</p>
      {error && <AiStatusLine alert>{error}</AiStatusLine>}
      {saved && !error && <AiStatusLine>Saved.</AiStatusLine>}
      </div>
    </section>
  );
}
