import { SystemLog } from '@/components/notifications/system-log';
import { SyncTabs } from '@/components/sync/sync-tabs';

export default function SystemLogPage() {
  return (
    <>
      <SyncTabs current="alerts" />
      <SystemLog />
    </>
  );
}
