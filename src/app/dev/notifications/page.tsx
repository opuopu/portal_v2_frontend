import { notFound } from 'next/navigation';
import { PopupPreview } from '@/components/dev/popup-preview';

/** Dev only: the on-screen notification cards with sample data, for screenshots. */
export default function NotificationsPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <PopupPreview />;
}
