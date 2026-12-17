import { PageHeader } from '@/components/ui/page';
import { ComplaintForm } from '@/components/complaints/complaint-form';

export default function NewComplaintPage() {
  return (
    <section className="space-y-6">
      <PageHeader back={{ href: '/more/complaints', label: 'Back to Complaints' }} title="Raise a complaint" subtitle="It goes to the people who handle complaints." />
      <ComplaintForm />
    </section>
  );
}
