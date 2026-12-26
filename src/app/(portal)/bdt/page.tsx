import { Suspense } from 'react';
import { UpdatesPage } from '@/components/bdt-updates/updates-list';

export const metadata = { title: 'BDT updates' };

export default function Page() {
  // The page reads ?update= (from a notification), which needs a Suspense boundary.
  return (
    <Suspense>
      <UpdatesPage />
    </Suspense>
  );
}
