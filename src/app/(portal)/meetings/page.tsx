import { MarkSeen } from '@/components/notifications/mark-seen';
import { MeetingsView } from '@/components/work/meetings-page';

export default function MeetingsPage() {
  return (
    <>
      <MarkSeen area="meetings" />
      <MeetingsView />
    </>
  );
}
