import { ProofLogView } from '@/components/flow/proof-log';

// ADR 0103: the Proof log, for the Super Admin and a Viewer.
export const metadata = { title: 'Proof log' };

export default function ProofLogPage() {
  return <ProofLogView />;
}
