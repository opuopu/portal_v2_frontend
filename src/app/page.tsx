import { Landing } from '@/components/dashboard/landing';

// ADR 0102: everyone lands on their dashboard, BDT on Orders.
export default function Home() {
  return <Landing />;
}
