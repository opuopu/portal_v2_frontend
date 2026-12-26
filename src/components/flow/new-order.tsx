'use client';

import { useState } from 'react';
import { KamImportDialog } from '@/components/work/kam-import';
import { MaintenanceForm } from '@/components/work/maintenance-form';
import { isSales } from '@/lib/flow/role';
import type { FlowRole } from '@/lib/flow/types';

/** Sales and the Super Admin start an order by hand, from the KAM sheet. */
export const mayStartOrder = (role: FlowRole): boolean => isSales(role) || role === 'SUPER_ADMIN';

/**
 * The New order flow of Sales (T-270, ADR 0040), shared so the Super Admin gets exactly the same one (ADR 0126):
 * search the KAM sheet, add an order to a thread, or add a maintenance project when nothing is found.
 */
export function StartOrderDialogs({ role, onClose, onOpen, onToast }: { role: FlowRole; onClose: () => void; onOpen: (id: string) => void; onToast: (text: string) => void }) {
  const [maintenance, setMaintenance] = useState(false);
  if (maintenance) {
    return (
      <MaintenanceForm
        onClose={() => {
          setMaintenance(false);
          onClose();
        }}
        onOpen={(id) => onOpen(id)}
        onCreated={(id) => onOpen(id)}
      />
    );
  }
  return (
    <KamImportDialog
      onClose={onClose}
      onOpen={(id) => {
        onClose();
        onOpen(id);
      }}
      onCreated={(text, project, visible) => {
        onClose();
        onToast(text);
        if (visible) onOpen(project.id);
      }}
      canAddOrder
      onOrderAdded={(text, project) => {
        onClose();
        onToast(text);
        onOpen(project.id);
      }}
      onMaintenance={mayStartOrder(role) ? () => setMaintenance(true) : undefined}
    />
  );
}
