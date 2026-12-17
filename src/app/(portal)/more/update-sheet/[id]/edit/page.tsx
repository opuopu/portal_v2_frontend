'use client';

import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { PageHeader } from '@/components/ui/page';
import { EntryForm } from '@/components/update-sheet/entry-form';
import type { Entry } from '@/lib/update-sheet/types';

export default function EditEntryPage() {
  const { id } = useParams<{ id: string }>();
  const entry = useQuery({ queryKey: ['update-sheet', 'entry', id], queryFn: () => api.request<Entry>(`/update-sheet/${id}`) });
  return (
    <section className="space-y-6">
      <PageHeader back={{ href: `/more/update-sheet/${id}`, label: 'Back to the entry' }} title="Edit entry" />
      {entry.isLoading && <p className="text-muted-foreground">Loading…</p>}
      {entry.isError && <p role="alert" className="text-late-text">{entry.error.message}</p>}
      {entry.data && <EntryForm entry={entry.data} />}
    </section>
  );
}
