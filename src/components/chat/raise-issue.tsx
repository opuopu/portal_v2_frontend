'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { RISKS } from '@/lib/issues/grid';
import { QUICK_REMARKS, SUMMARY_MAX, buildSummary, suggestedRisk, type Risk } from '@/lib/issues/remarks';
import { formatMoney, type Project } from '@/lib/projects/types';
import { cn } from '@/lib/utils';

const chip = 'rounded-full border px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-ring';

/**
 * Raise an issue from a project group. The order comes from the group's project, so the person never
 * types it: tap a remark, check the risk, press Raise. Nothing is created until they confirm.
 */
export function RaiseIssueDialog({ projectId, initialNote = '', onClose }: { projectId: string; initialNote?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const project = useQuery({ queryKey: ['project', projectId], queryFn: () => api.request<Project>(`/projects/${projectId}`) });
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState(initialNote.slice(0, 300));
  const [risk, setRisk] = useState<Risk>('LOW');
  const [riskTouched, setRiskTouched] = useState(false);
  const [link, setLink] = useState('');
  const [done, setDone] = useState(false);

  const summary = buildSummary(picked, note);
  const toggle = (key: string) => {
    const next = picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key];
    setPicked(next);
    // The risk follows the remarks until the person picks one themselves.
    const suggested = suggestedRisk(next);
    if (!riskTouched && suggested) setRisk(suggested);
  };

  const raise = useMutation({
    mutationFn: () =>
      api.request('/issues', {
        method: 'POST',
        body: { orderNumber: project.data!.orderNumber, summary, riskLevel: risk, ...(link.trim() ? { screenshotUrl: link.trim() } : {}) },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['issues'] });
      void qc.invalidateQueries({ queryKey: ['projects'] });
      setDone(true);
    },
  });
  const error = raise.error instanceof ApiError ? raise.error.message : raise.error ? 'The issue was not raised. Try again.' : '';
  const ready = Boolean(project.data) && summary.trim() !== '' && !raise.isPending;
  const submit = () => ready && raise.mutate();

  if (done) {
    return (
      <Dialog title="Issue raised" onClose={onClose}>
        <p className="text-sm">The team has been told and the issue is in the Issues sheet.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Back to chat
          </Button>
          <Button asChild>
            <Link href={`/issues?projectId=${projectId}`}>View issues</Link>
          </Button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title="Raise an issue" onClose={onClose}>
      {project.isLoading && <p className="text-sm text-ink-2">Loading the order…</p>}
      {project.isError && (
        <p role="alert" className="text-sm text-late-text">
          This order could not be loaded.
        </p>
      )}
      {project.data && (
        <p className="mb-3 rounded-md bg-surface px-3 py-2 text-sm text-ink-2">
          <span className="font-medium text-foreground">{project.data.clientUserId}</span> · {project.data.profileName}
          {project.data.valueCents ? ` · ${formatMoney(project.data.valueCents)}` : ''}
        </p>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">What is the problem?</legend>
        <div className="flex flex-wrap gap-2">
          {QUICK_REMARKS.map((r) => {
            const on = picked.includes(r.key);
            return (
              <button key={r.key} type="button" aria-pressed={on} className={cn(chip, on ? 'border-brand bg-accent-soft text-foreground' : 'border-line bg-background text-ink-2 hover:bg-surface-2')} onClick={() => toggle(r.key)}>
                {r.text}
              </button>
            );
          })}
        </div>
      </fieldset>
      <label className="mt-3 block text-sm font-medium" htmlFor="raise-note">
        Add a note (optional)
      </label>
      <textarea
        id="raise-note"
        rows={2}
        maxLength={SUMMARY_MAX}
        value={note}
        placeholder="Anything else the team should know"
        className="mt-1 w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-ring"
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit();
        }}
      />
      <fieldset className="mt-3">
        <legend className="mb-2 text-sm font-medium">Risk</legend>
        <div className="flex gap-2">
          {RISKS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={risk === value}
              className={cn(chip, 'flex-1', risk === value ? 'border-brand bg-accent-soft text-foreground' : 'border-line bg-background text-ink-2 hover:bg-surface-2')}
              onClick={() => (setRisk(value), setRiskTouched(true))}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="mt-3 block text-sm font-medium" htmlFor="raise-link">
        Screenshot or order page link (optional)
      </label>
      <input id="raise-link" type="url" inputMode="url" value={link} maxLength={500} placeholder="Paste a link" className="mt-1 h-10 w-full rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring" onChange={(e) => setLink(e.target.value)} />
      {error && (
        <p role="alert" className="mt-3 text-sm text-late-text">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" disabled={!ready} onClick={submit}>
          {raise.isPending ? 'Raising…' : 'Raise issue'}
        </Button>
      </div>
    </Dialog>
  );
}
