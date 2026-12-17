import { PageHeader } from '@/components/ui/page';
import { EntryForm } from '@/components/update-sheet/entry-form';

export default function NewEntryPage() {
  return (
    <section className="space-y-6">
      <PageHeader back={{ href: '/more/update-sheet', label: 'Back to Update Sheet' }} title="Add entry" />
      <EntryForm />
    </section>
  );
}
