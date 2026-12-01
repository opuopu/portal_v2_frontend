import { ComplaintForm } from '@/components/complaints/complaint-form';

export default function NewComplaintPage() {
  return (
    <section className="space-y-6">
      <h1>Raise a complaint</h1>
      <ComplaintForm />
    </section>
  );
}
