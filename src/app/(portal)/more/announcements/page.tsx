import { redirect } from 'next/navigation';
import { SHOW_ANNOUNCEMENTS } from '@/lib/ops/types';
import { AnnouncementList } from '@/components/announcements/announcement-list';

export default function AnnouncementsPage() {
  if (!SHOW_ANNOUNCEMENTS) redirect('/more');
  return <AnnouncementList />;
}
