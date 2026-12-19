'use client';

import { useState } from 'react';
import { useRestrictedWords, useSaveRestrictedWords } from '@/lib/flow/api';
import { errorText } from '@/lib/org/org';
import { PageError, PageLoading } from '../admin/states';
import { listToLines, sameList, textToList } from '../admin/text';
import { useToast } from '../admin/toast';
import { Box } from '../parts';
import { SaveBar, useDirty } from './dirty';

/** Words no message may carry. One per line. */
export function WordsTab() {
  const q = useRestrictedWords();
  const save = useSaveRestrictedWords();
  const toast = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState('');
  const saved = q.data?.words ?? [];
  const text = draft ?? listToLines(saved);
  const dirty = draft !== null && !sameList(textToList(draft), saved);
  useDirty('words', dirty);
  if (q.isPending) return <PageLoading />;
  if (q.isError) return <PageError text="The words could not be loaded." onRetry={() => void q.refetch()} />;

  const onSave = () =>
    save.mutate(textToList(text), {
      onSuccess: () => {
        setDraft(null);
        setError('');
        toast.show('Restricted words saved');
      },
      onError: (e) => setError(errorText(e)),
    });
  return (
    <Box title="Restricted words" count={saved.length}>
      <label htmlFor="words" className="mb-1.5 block text-sm font-medium">
        One word or phrase per line
      </label>
      <textarea
        id="words"
        rows={12}
        className="w-full rounded-md border border-input bg-paper p-3 text-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-accent-bar/35"
        value={text}
        onChange={(e) => setDraft(e.target.value)}
      />
      {error && (
        <p role="alert" className="mt-2 text-sm text-late-text">
          {error}
        </p>
      )}
      <SaveBar dirty={dirty} busy={save.isPending} onSave={onSave} onDiscard={() => (setDraft(null), setError(''))} />
      {toast.node}
    </Box>
  );
}
