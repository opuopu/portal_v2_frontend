import { redirect } from 'next/navigation';

// ADR 0102: the Operation desk is now the dashboard.
export default function Page() {
  redirect('/dashboard');
}
