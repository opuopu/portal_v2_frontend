import { redirect } from 'next/navigation';

// ADR 0102: the board is now in Profiles.
export default function Page() {
  redirect('/profiles');
}
