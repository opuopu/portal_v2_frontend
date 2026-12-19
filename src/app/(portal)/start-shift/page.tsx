import { redirect } from 'next/navigation';

// ADR 0102: Start shift is now My shift.
export default function Page() {
  redirect('/my-shift');
}
