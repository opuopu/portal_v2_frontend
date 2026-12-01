'use client';

import { useParams } from 'next/navigation';
import { EntryDetail } from '@/components/update-sheet/entry-detail';

export default function EntryPage() {
  const { id } = useParams<{ id: string }>();
  return <EntryDetail id={id} />;
}
