import { redirect } from 'next/navigation';

// ADR 0102: My tasks is now the dashboard.
export default function Page() {
  redirect('/dashboard');
}
