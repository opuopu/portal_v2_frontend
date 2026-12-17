import { SyncLog } from '@/components/work/sync-log';
import { SyncTabs } from '@/components/sync/sync-tabs';

export default function SyncLogPage() {
  return (
    <>
      <SyncTabs current="runs" />
      <SyncLog />
    </>
  );
}
