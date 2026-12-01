import { notFound } from 'next/navigation';
import { UiKit } from '@/components/dev/ui-kit';

// Development reference for the design system. Not available in production.
export default function UiKitPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <UiKit />;
}
