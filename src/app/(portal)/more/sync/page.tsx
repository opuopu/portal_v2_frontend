import { SyncPage } from '@/components/sync/sync-page';
import { SyncTabs } from '@/components/sync/sync-tabs';

export default function SheetSyncPage() {
  return (
    <>
      <SyncTabs current="sheet" />
      <SyncPage />
    </>
  );
}
