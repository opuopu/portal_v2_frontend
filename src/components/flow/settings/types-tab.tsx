'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAddProjectType, useEditProjectType, useProjectTypes, useRemoveProjectType } from '@/lib/flow/api';
import type { ProjectType } from '@/lib/flow/types';
import { errorText } from '@/lib/org/org';
import { PageError, PageLoading } from '../admin/states';
import { listToCommas, listToLines, tasksToText, textToList, textToTasks } from '../admin/text';
import { useToast } from '../admin/toast';
import { Box, EmptyState } from '../parts';
import { SaveBar, useDirty } from './dirty';

const BLANK: ProjectType = { id: '', name: '', matchWords: [], tasks: [], requiredFiles: [], isCommon: false };

/** The form of one project type. Its start values are the saved ones; `key` makes a new form for each type. */
function TypeEditor({ type, onSaved, onGone }: { type: ProjectType; onSaved: (id: string) => void; onGone: () => void }) {
  const isNew = !type.id;
  const add = useAddProjectType();
  const edit = useEditProjectType();
  const remove = useRemoveProjectType();
  const toast = useToast();
  const start = { name: type.name, words: listToCommas(type.matchWords), tasks: tasksToText(type.tasks), files: listToLines(type.requiredFiles) };
  const [v, setV] = useState(start);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const dirty = isNew || v.name !== start.name || v.words !== start.words || v.tasks !== start.tasks || v.files !== start.files;
  useDirty(`type-${type.id || 'new'}`, dirty && (!isNew || v.name !== '' || v.tasks !== '' || v.words !== '' || v.files !== ''));
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((p) => ({ ...p, [k]: e.target.value }));

  const onSave = () => {
    const { tasks, bad } = textToTasks(v.tasks);
    if (!v.name.trim()) return setError('Give the project type a name.');
    if (bad.length > 0) return setError(`Line ${bad.join(', ')} of the checklist needs the form "Part: Task".`);
    setError('');
    const body = { name: v.name.trim(), matchWords: textToList(v.words, true), tasks, requiredFiles: textToList(v.files) };
    const fail = (e: unknown) => setError(errorText(e));
    if (isNew) add.mutate(body, { onSuccess: () => (toast.show('Project type added'), onSaved('')), onError: fail });
    else edit.mutate({ id: type.id, ...body }, { onSuccess: () => toast.show('Project type saved'), onError: fail });
  };
  const busy = add.isPending || edit.isPending;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="pt-name" className="text-sm font-medium">
            Name
          </label>
          <Input id="pt-name" placeholder="e.g. Logo design" value={v.name} onChange={set('name')} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="pt-words" className="text-sm font-medium">
            Words that match
          </label>
          <Input id="pt-words" placeholder="Words in the KAM service name, with commas" value={v.words} onChange={set('words')} disabled={type.isCommon} />
          {type.isCommon && <p className="text-xs text-ink-3">This is the common list, used when nothing matches.</p>}
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="pt-tasks" className="text-sm font-medium">
          Checklist, one task per line as &ldquo;Part: Task&rdquo;
        </label>
        <textarea
          id="pt-tasks"
          rows={9}
          placeholder={'Design: First sketches\nDesign: Colour options'}
          className="w-full rounded-md border border-input bg-paper p-3 text-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
          value={v.tasks}
          onChange={set('tasks')}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="pt-files" className="text-sm font-medium">
          Required files, one per line
        </label>
        <textarea
          id="pt-files"
          rows={4}
          className="w-full rounded-md border border-input bg-paper p-3 text-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
          value={v.files}
          onChange={set('files')}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-late-text">
          {error}
        </p>
      )}
      {!isNew && !type.isCommon && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {confirming ? (
            <>
              <span>Switch off {type.name}? Orders that use it keep their checklist.</span>
              <Button type="button" size="sm" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate(type.id, { onSuccess: onGone, onError: (e) => setError(errorText(e)) })}>
                Switch off
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                Keep
              </Button>
            </>
          ) : (
            <Button type="button" size="sm" variant="destructive" onClick={() => setConfirming(true)}>
              Switch off this type
            </Button>
          )}
        </div>
      )}
      <SaveBar dirty={dirty} busy={busy} onSave={onSave} onDiscard={() => (setV(start), setError(''))} />
      {toast.node}
    </div>
  );
}

/** Project types: what each kind of order is called, which service names it matches, its checklist and its required files. */
export function TypesTab() {
  const q = useProjectTypes();
  const [picked, setPicked] = useState<string | null>(null);
  if (q.isPending) return <PageLoading />;
  if (q.isError) return <PageError text="The project types could not be loaded." onRetry={() => void q.refetch()} />;
  const types = q.data ?? [];
  const current = picked === 'new' ? BLANK : (types.find((t) => t.id === picked) ?? types[0]);
  return (
    <Box
      title="Project types"
      count={types.length}
      action={
        <Button type="button" size="sm" variant="outline" onClick={() => setPicked('new')}>
          Add project type
        </Button>
      }
    >
      {types.length === 0 && picked !== 'new' ? (
        <EmptyState title="No project types yet" text="Add one to give orders a suggested checklist." />
      ) : (
        <div className="grid gap-6 md:grid-cols-[220px_1fr]">
          <ul aria-label="Project types" className="flex gap-2 overflow-x-auto md:flex-col">
            {types.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  aria-pressed={current?.id === t.id}
                  onClick={() => setPicked(t.id)}
                  className="w-full whitespace-nowrap rounded-md px-3 py-2 text-left font-medium text-ink-2 hover:bg-wash aria-pressed:bg-mint aria-pressed:text-pine"
                >
                  {t.name}
                </button>
              </li>
            ))}
          </ul>
          {current && <TypeEditor key={current.id || 'new'} type={current} onSaved={() => setPicked(null)} onGone={() => setPicked(null)} />}
        </div>
      )}
    </Box>
  );
}
