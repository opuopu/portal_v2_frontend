import { redirect } from 'next/navigation';

// T-323: My tasks lives in My dashboard. A member lands on their orders; a Lead on the "My orders" list of the desk.
export default function MyTasksPage() {
  redirect('/ops-desk?tab=mine');
}
