import { SheetProblems } from '@/components/sync/sheet-problems';
import { SyncTabs } from '@/components/sync/sync-tabs';

export default function SheetProblemsPage() {
  return (
    <>
      <SyncTabs current="problems" />
      <SheetProblems />
    </>
  );
}
