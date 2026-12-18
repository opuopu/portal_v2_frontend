import { redirect } from 'next/navigation';

// ADR 0102: the project list is now Orders.
export default function Page() {
  redirect('/orders');
}
