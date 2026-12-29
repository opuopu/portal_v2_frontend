import { Suspense } from 'react';
import { AccessPage } from '@/components/direct-clients/access-page';

export const metadata = { title: 'Access' };

export default function Page() {
  // The page keeps its filters in the URL, which needs a Suspense boundary.
  return (
    <Suspense>
      <AccessPage />
    </Suspense>
  );
}
