import { redirect } from 'next/navigation';

// ADR 0124: the Updates list at /bdt replaces Send update and My updates.
export default function Page() {
  redirect('/bdt');
}
